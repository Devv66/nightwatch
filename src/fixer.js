import { execFileSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { childEnv, npmCommand } from './exec-utils.js';

function isExecutable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Only absolute, executable paths are accepted. The previous implementation
// interpolated the candidate into a shell string and fell back to a bare
// 'tirion' PATH lookup, both of which let a crafted environment or PATH
// substitute an arbitrary binary.
function resolveTirionBinary() {
  const fromEnv = process.env.TIRION_BIN;
  if (fromEnv && isAbsolute(fromEnv) && isExecutable(fromEnv)) return fromEnv;
  const home = process.env.HOME || process.env.USERPROFILE;
  if (home && isAbsolute(home)) {
    const candidate = join(home, '.local', 'bin', 'tirion');
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

export function isTirionAvailable() {
  const binary = resolveTirionBinary();
  if (!binary) return false;
  try {
    execFileSync(binary, ['--help'], {
      stdio: 'pipe',
      encoding: 'utf8',
      timeout: 30 * 1000,
      env: childEnv(),
    });
    return true;
  } catch {
    return false;
  }
}

// A finding comes from scanning an untrusted target, so its file path must
// stay inside that target before it is handed to Tirion as an edit target.
export function findingFileInsideTarget(finding, target) {
  if (!finding || typeof finding.file !== 'string' || finding.file.length === 0) return false;
  if (isAbsolute(finding.file)) return false;
  const rel = relative(resolve(target), resolve(target, finding.file));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`);
}

export function runTirionFix(finding, target) {
  const binary = resolveTirionBinary();
  if (!binary) return { ok: false, error: 'tirion binary not found at an absolute path', output: '' };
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
        env: childEnv(['FREEAI_TOKEN', 'FREEAITOKENS_TOKEN', 'TIRION_BIN']),
      },
    );
    return { ok: true, output };
  } catch (error) {
    return { ok: false, error: error.message, output: error.stdout || error.stderr || '' };
  }
}

export function runTargetTests(target) {
  try {
    const npm = npmCommand(['test']);
    if (!npm) throw new Error('npm binary not found at an absolute path');
    const output = execFileSync(npm.command, npm.args, {
      cwd: target,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      timeout: 180 * 1000,
      env: childEnv(['CI', 'NODE_ENV']),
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

  if (!findingFileInsideTarget(finding, target)) {
    logger.step('fix-unsafe-path-skipped', { findingId: finding.id });
    return { fixed: false, reason: 'finding file path escapes the target, not auto-fixed', tirionAvailable: true };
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
