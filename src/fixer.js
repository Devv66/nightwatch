import { execFileSync, execSync } from 'node:child_process';
import { join } from 'node:path';

function resolveTirionBinary() {
  const fromEnv = process.env.TIRION_BIN;
  if (fromEnv) return fromEnv;
  const home = process.env.HOME || process.env.USERPROFILE;
  if (home) {
    const candidate = join(home, '.local', 'bin', 'tirion');
    try {
      execSync(`[ -x "${candidate}" ]`, { stdio: 'ignore' });
      return candidate;
    } catch {
      // not executable here; fall through to PATH
    }
  }
  return 'tirion';
}

export function isTirionAvailable() {
  const binary = resolveTirionBinary();
  try {
    execSync(binary + ' --help', { stdio: 'pipe', encoding: 'utf8' });
    return true;
  } catch {
    return false;
  }
}

export function runTirionFix(finding, target) {
  const binary = resolveTirionBinary();
  const prompt =
    `Fix the following finding in the target repository: ${JSON.stringify(finding, null, 2)}. ` +
    `File to edit: ${finding.file}. ` +
    'Use shell commands such as cat, sed, or python to read and edit the file directly (do not use read_slice). ' +
    'Apply only the safe fix described by fixClassification=safe. Make the minimal change needed and do not modify anything else. ' +
    'After editing, say done and stop.';
  try {
    const output = execFileSync(
      binary,
      ['--access', 'workspace', '--allow-network', '--prompt', prompt],
      {
        cwd: target,
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
        timeout: 120 * 1000,
        env: { ...process.env },
      },
    );
    return { ok: true, output };
  } catch (error) {
    return { ok: false, error: error.message, output: error.stdout || error.stderr || '' };
  }
}

export function runTargetTests(target) {
  try {
    const output = execFileSync('npm', ['test'], {
      cwd: target,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env },
    });
    return { ok: true, output };
  } catch (error) {
    return { ok: false, error: error.message, output: error.stdout || error.stderr || '' };
  }
}

export async function findingStillDetected(target, findingId) {
  const { scan } = await import('./scanner.js');
  const findings = await scan(target);
  return findings.some((f) => f.id === findingId);
}

export async function fixFinding(finding, target, logger) {
  logger.step('fix-start', { findingId: finding.id, file: finding.file });
  if (finding.fixClassification !== 'safe') {
    logger.step('fix-unsafe-skipped', { findingId: finding.id });
    return { fixed: false, reason: 'unsafe finding, not auto-fixed', tirionAvailable: true };
  }

  const tirionAvailable = isTirionAvailable();
  if (!tirionAvailable) {
    logger.step('fix-tirion-unavailable', { findingId: finding.id });
    return { fixed: false, reason: 'tirion not available', tirionAvailable: false };
  }

  const result = runTirionFix(finding, target);
  if (!result.ok) {
    logger.step('fix-tirion-failed', { findingId: finding.id, error: result.error });
    const testResult = runTargetTests(target);
    const stillDetected = await findingStillDetected(target, finding.id);
    return {
      fixed: false,
      reason: `tirion fix failed: ${result.error}`,
      tirionAvailable: true,
      testsPassed: testResult.ok,
      stillDetected,
    };
  }

  logger.step('fix-tirion-applied', { findingId: finding.id });

  const testResult = runTargetTests(target);
  const stillDetected = await findingStillDetected(target, finding.id);
  const fixed = testResult.ok && !stillDetected;

  logger.step('fix-verified-by-rescan', {
    findingId: finding.id,
    testsPassed: testResult.ok,
    stillDetected,
    fixed,
  });

  if (!testResult.ok) {
    return {
      fixed: false,
      reason: `target tests failed after fix: ${testResult.error}`,
      tirionAvailable: true,
      testsPassed: false,
      stillDetected,
    };
  }
  if (stillDetected) {
    return {
      fixed: false,
      reason: 'fix applied but finding still detected after rescan',
      tirionAvailable: true,
      testsPassed: true,
      stillDetected: true,
    };
  }

  logger.step('fix-complete', { findingId: finding.id });
  return { fixed: true, tirionAvailable: true, testsPassed: true, stillDetected: false };
}
