import { accessSync, constants } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

const BASE_ENV_KEYS = [
  'PATH',
  'HOME',
  'USERPROFILE',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TERM',
  'TMPDIR',
  'TEMP',
  'TMP',
  'SystemRoot',
  'WINDIR',
];

// Child processes (target test scripts, Tirion) must not inherit the whole
// parent environment: a target repository is untrusted code, and secrets that
// happen to live in the operator's shell would otherwise leak into it.
export function childEnv(extraKeys = []) {
  const env = {};
  for (const key of [...BASE_ENV_KEYS, ...extraKeys]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

function isExecutable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function isReadable(path) {
  try {
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

// Resolve npm to an absolute path instead of trusting PATH lookup, so a
// writable directory early in PATH cannot substitute a fake npm binary.
export function npmCommand(args) {
  const override = process.env.NIGHTWATCH_NPM_BIN;
  if (override && isAbsolute(override) && isExecutable(override)) {
    return { command: override, args };
  }

  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && isAbsolute(npmExecPath) && isReadable(npmExecPath)) {
    if (npmExecPath.endsWith('.js') || npmExecPath.endsWith('.cjs')) {
      return { command: process.execPath, args: [npmExecPath, ...args] };
    }
    if (isExecutable(npmExecPath)) return { command: npmExecPath, args };
  }

  const nodeDir = dirname(process.execPath);
  const npmCli = join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (isReadable(npmCli)) {
    return { command: process.execPath, args: [npmCli, ...args] };
  }

  const candidates = [
    join(nodeDir, 'npm'),
    '/usr/local/bin/npm',
    '/usr/bin/npm',
    '/opt/homebrew/bin/npm',
  ];
  for (const candidate of candidates) {
    if (isExecutable(candidate)) return { command: candidate, args };
  }
  return null;
}
