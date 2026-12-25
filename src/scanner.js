import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, dirname, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { childEnv, npmCommand } from './exec-utils.js';

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_MARKDOWN_FILES = 500;
const MAX_WALK_DEPTH = 12;
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git']);

function readTextFileCapped(path) {
  const { size } = statSync(path);
  if (size > MAX_FILE_BYTES) {
    throw new Error(`file too large to scan safely: ${path}`);
  }
  return readFileSync(path, 'utf8');
}

function isInsideDirectory(directory, path) {
  const rel = relative(resolve(directory), resolve(path));
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..');
}

export function readPackage(target) {
  const packagePath = join(target, 'package.json');
  return JSON.parse(readTextFileCapped(packagePath));
}

function readLockfile(target) {
  const candidates = [
    join(target, 'package-lock.json'),
    join(target, 'pnpm-lock.yaml'),
    join(target, 'yarn.lock'),
  ];
  for (const candidate of candidates) {
    try {
      return { path: candidate, text: readTextFileCapped(candidate) };
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
  }
  return null;
}

function installedVersionFromLock(lock, dependencyName) {
  if (!lock) return null;
  const { path, text } = lock;
  if (path.endsWith('package-lock.json')) {
    try {
      const lockJson = JSON.parse(text);
      const packages = lockJson.packages || {};
      const nodeModulesKey = `node_modules/${dependencyName}`;
      if (packages[nodeModulesKey] && packages[nodeModulesKey].version) {
        return packages[nodeModulesKey].version;
      }
      const rootDeps = lockJson.dependencies || {};
      if (rootDeps[dependencyName] && rootDeps[dependencyName].version) {
        return rootDeps[dependencyName].version;
      }
    } catch {
      return null;
    }
  }
  if (path.endsWith('yarn.lock')) {
    return yarnLockVersion(text, dependencyName);
  }
  return null;
}

// Line-based yarn.lock parsing. The previous regular expressions could take
// super-linear time on a crafted lockfile (SonarQube flagged both), and the
// version lookup also returned the first version in the file rather than the
// version belonging to the matched entry.
export function yarnLockVersion(text, dependencyName) {
  const headerPrefix = `"${dependencyName}@`;
  let inEntry = false;
  for (const line of text.split('\n')) {
    if (line.startsWith(headerPrefix)) {
      inEntry = true;
      continue;
    }
    if (!inEntry) continue;
    if (line.trim() === '') return null;
    const trimmed = line.trim();
    if (trimmed.startsWith('version ')) {
      const value = trimmed.slice('version '.length).trim();
      return value.replace(/^"|"$/g, '') || null;
    }
    if (!line.startsWith(' ') && !line.startsWith('\t')) return null;
  }
  return null;
}

async function satisfies(range, version) {
  try {
    const semver = await import('semver');
    return semver.satisfies(version, range, { includePrerelease: true });
  } catch {
    return true;
  }
}

export async function checkOutdatedDependencies(target) {
  const findings = [];
  const packageDoc = readPackage(target);
  const deps = { ...(packageDoc.dependencies || {}), ...(packageDoc.devDependencies || {}) };
  const lock = readLockfile(target);

  let npmOutdatedResults = null;
  // Tests and offline runs set NIGHTWATCH_OFFLINE=1 to skip the network call;
  // lockfile/range detection below still runs deterministically.
  if (process.env.NIGHTWATCH_OFFLINE === '1') {
    npmOutdatedResults = null;
  } else try {
    const npm = npmCommand(['outdated', '--json', '--ignore-scripts']);
    if (!npm) throw new Error('npm binary not found at an absolute path');
    const output = execFileSync(npm.command, npm.args, {
      cwd: target,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      timeout: 20 * 1000,
      env: childEnv(),
    });
    npmOutdatedResults = JSON.parse(output || '{}');
  } catch {
    npmOutdatedResults = null;
  }

  for (const [dependencyName, range] of Object.entries(deps)) {
    const installed = installedVersionFromLock(lock, dependencyName);
    let outdated = false;
    let evidence = `package.json declares ${dependencyName}@${range}`;
    if (installed) {
      evidence += `; lockfile shows installed ${installed}`;
      if (!(await satisfies(range, installed))) {
        outdated = true;
        evidence += `; installed ${installed} does not satisfy ${range}`;
      }
    } else {
      evidence += '; no lockfile entry found';
    }
    if (npmOutdatedResults && npmOutdatedResults[dependencyName]) {
      const remote = npmOutdatedResults[dependencyName];
      const wanted = remote.wanted || remote.current;
      evidence += `; npm outdated reports wanted ${wanted}`;
      if (wanted && installed && wanted !== installed) {
        outdated = true;
      }
    }
    if (outdated) {
      findings.push({
        id: `dep-outdated-${dependencyName}`,
        severity: 'medium',
        file: 'package.json',
        evidence,
        fixClassification: 'safe',
      });
    }
  }
  return findings;
}

export function listMarkdownFiles(target) {
  const results = [];
  function walk(directory, depth) {
    if (depth > MAX_WALK_DEPTH || results.length >= MAX_MARKDOWN_FILES) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= MAX_MARKDOWN_FILES) return;
      // Never follow symlinks: a crafted target could point the scanner at
      // files outside the repository.
      if (entry.isSymbolicLink()) continue;
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) walk(full, depth + 1);
      } else if (entry.isFile() && MARKDOWN_EXTENSIONS.has(extensionOf(entry.name).toLowerCase())) {
        results.push(full);
      }
    }
  }
  walk(target, 0);
  return results;
}

function extensionOf(fileName) {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? '' : fileName.slice(dot);
}

// Linear-time markdown link extraction. The previous global regular
// expression could take super-linear time on crafted markdown with many
// unmatched brackets (flagged by SonarQube).
export function extractMarkdownLinks(text) {
  const links = [];
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf('[', cursor);
    if (open === -1) break;
    const labelEnd = text.indexOf('](', open + 1);
    if (labelEnd === -1) break;
    const targetEnd = text.indexOf(')', labelEnd + 2);
    if (targetEnd === -1) break;
    const label = text.slice(open + 1, labelEnd);
    const linkTarget = text.slice(labelEnd + 2, targetEnd).trim();
    if (label.length <= 500 && linkTarget.length > 0 && linkTarget.length <= 2000) {
      links.push({ label, target: linkTarget });
    }
    cursor = targetEnd + 1;
  }
  return links;
}

export function checkBrokenLinks(target) {
  const findings = [];
  const markdownFiles = listMarkdownFiles(target);
  for (const filePath of markdownFiles) {
    let text;
    try {
      text = readTextFileCapped(filePath);
    } catch {
      continue;
    }
    for (const { label, target: linkTarget } of extractMarkdownLinks(text)) {
      if (linkTarget.startsWith('http://') || linkTarget.startsWith('https://')) continue;
      if (linkTarget.startsWith('mailto:') || linkTarget.startsWith('#')) continue;
      const linkPath = resolve(dirname(filePath), linkTarget.split('#')[0].split('?')[0]);
      // Relative links must stay inside the target; never stat outside paths.
      if (!isInsideDirectory(target, linkPath)) continue;
      let exists = false;
      try {
        exists = statSync(linkPath).isFile() || statSync(linkPath).isDirectory();
      } catch {
        exists = false;
      }
      if (!exists) {
        findings.push({
          id: `link-broken-${relative(target, filePath)}-${linkTarget}`,
          severity: 'low',
          file: relative(target, filePath),
          evidence: `broken relative link [${label}](${linkTarget})`,
          fixClassification: 'safe',
        });
      }
    }
  }
  return findings;
}

export function checkReadmeCommands(target) {
  const findings = [];
  const packageDoc = readPackage(target);
  const scripts = packageDoc.scripts || {};
  const readmePath = join(target, 'README.md');
  let readmeText;
  try {
    readmeText = readTextFileCapped(readmePath);
  } catch (error) {
    if (error.code === 'ENOENT') return findings;
    throw error;
  }

  const commandRe = /npm run ([a-zA-Z0-9_-]+)/g;
  let match;
  while ((match = commandRe.exec(readmeText)) !== null) {
    const scriptName = match[1];
    if (!(scriptName in scripts)) {
      findings.push({
        id: `readme-missing-script-${scriptName}`,
        severity: 'medium',
        file: 'README.md',
        evidence: `README references \`npm run ${scriptName}\` but package.json has no \`${scriptName}\` script`,
        fixClassification: 'unsafe',
      });
    }
  }
  return findings;
}

export async function scan(target) {
  const [deprecatedDeps, brokenLinks, readmeCommands] = await Promise.all([
    checkOutdatedDependencies(target),
    checkBrokenLinks(target),
    checkReadmeCommands(target),
  ]);
  const findings = [...deprecatedDeps, ...brokenLinks, ...readmeCommands];
  for (const finding of findings) {
    finding.foundAt = new Date().toISOString();
    finding.status = 'open';
  }
  return findings;
}
