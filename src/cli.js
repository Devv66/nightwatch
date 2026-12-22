import { loadConfig } from './config.js';
import { Logger } from './logger.js';
import { Checkpoint } from './checkpoint.js';
import { runNightWatch } from './agents.js';
import { writeReports } from './reporter.js';
import { join } from 'node:path';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runScanOnce(argv) {
  const config = loadConfig(argv);
  const logger = new Logger(config.target === './sample-target' ? 'runs' : join(config.target, 'runs'));
  const checkpoint = new Checkpoint('state/checkpoint.json');
  const state = await runNightWatch({
    logger,
    checkpoint,
    target: config.target,
    runsDir: 'runs',
    useOmegaMemory: config.useOmegaMemory,
  });
  return state;
}

export async function runNightMode(argv) {
  const config = loadConfig(argv);
  const logger = new Logger('runs');
  const checkpoint = new Checkpoint('state/checkpoint.json');

  const endMs = config.minutes
    ? Date.now() + config.minutes * 60 * 1000
    : Date.now() + config.hours * 60 * 60 * 1000;
  const intervalMs = config.intervalMinutes * 60 * 1000;

  let cycle = 0;
  while (Date.now() < endMs) {
    cycle += 1;
    logger.step('night-cycle', { cycle, target: config.target });
    const state = checkpoint.read() || checkpoint.initialState(config.target);
    state.tirionAvailable = (await import('./fixer.js')).isTirionAvailable();
    checkpoint.write(state);

    const current = await runNightWatch({
      logger,
      checkpoint,
      target: config.target,
      runsDir: 'runs',
      useOmegaMemory: config.useOmegaMemory,
    });
    logger.step('night-cycle-complete', { cycle });

    if (Date.now() >= endMs) break;
    await sleep(intervalMs);
  }

  const finalState = checkpoint.read() || checkpoint.initialState(config.target);
  writeReports(finalState, 'runs');
  logger.step('night-mode-complete', { cycles: cycle });
  return finalState;
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'scan';
  const argv = {};
  for (let i = 1; i < args.length; i += 1) {
    const key = args[i];
    const value = args[i + 1];
    if (key === '--target' && value) {
      argv.target = value;
      i += 1;
    } else if (key === '--hours' && value) {
      argv.hours = Number(value);
      i += 1;
    } else if (key === '--interval-minutes' && value) {
      argv.intervalMinutes = Number(value);
      i += 1;
    } else if (key === '--minutes' && value) {
      argv.minutes = Number(value);
      i += 1;
    } else if (key === '--help' || key === '-h') {
      console.log('Usage: npm run night -- [scan|night] [--target <path>] [--hours <n>] [--interval-minutes <n>] [--minutes <n>]');
      return;
    }
  }

  if (command === 'night') {
    await runNightMode(argv);
  } else if (command === 'scan') {
    await runScanOnce(argv);
  } else {
    console.error(`Unknown command: ${command}`);
    console.error('Usage: npm run night -- [scan|night] [--target <path>] [--hours <n>] [--interval-minutes <n>] [--minutes <n>]');
    process.exitCode = 2;
  }
}

if (process.argv[1] && process.argv[1].endsWith('src/cli.js')) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
