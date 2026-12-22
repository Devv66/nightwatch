import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);

export function readPackage(target) {
  const packagePath = join(target, 'package.json');
  return JSON.parse(readFileSync(packagePath, 'utf8'));
}

function readLockfile(target) {
  const candidates = [
    join(target, 'package-lock.json'),
    join(target, 'pnpm-lock.yaml'),
    join(target, 'yarn.lock'),
  ];
  for (const candidate of candidates) {
    try {
      return { path: candidate, text: readFileSync(candidate, 'utf8') };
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
    const match = text.match(new RegExp(`^"${escapeRegExp(dependencyName)}@[^"]+"\\s*$`, 'm'));
    if (match) {
      const versionMatch = text.match(/^\s*version\s+"([^"]+)"/m);
      return versionMatch ? versionMatch[1] : null;
    }
  }
  return null;
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
  try {
    const output = execFileSync('npm', ['outdated', '--json'], {
      cwd: target,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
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
  function walk(directory) {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (MARKDOWN_EXTENSIONS.has(extensionOf(entry.name).toLowerCase())) {
        results.push(full);
      }
    }
  }
  walk(target);
  return results;
}

function extensionOf(fileName) {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? '' : fileName.slice(dot);
}

const LINK_RE = /\[([^\]]*)\]\(([^)]+)\)/g;

export function checkBrokenLinks(target) {
  const findings = [];
  const markdownFiles = listMarkdownFiles(target);
  for (const filePath of markdownFiles) {
    const text = readFileSync(filePath, 'utf8');
    let match;
    while ((match = LINK_RE.exec(text)) !== null) {
      const linkTarget = match[2];
      if (linkTarget.startsWith('http://') || linkTarget.startsWith('https://')) continue;
      if (linkTarget.startsWith('mailto:') || linkTarget.startsWith('#')) continue;
      const linkPath = resolve(dirname(filePath), linkTarget.split('#')[0].split('?')[0]);
      let exists = false;
      try {
        exists = statSync(linkPath).isFile() || statSync(linkPath).isDirectory();
      } catch {
        exists = false;
      }
      if (!exists) {
        findings.push({
          id: `link-broken-${relative(target, filePath)}-${match[2]}`,
          severity: 'low',
          file: relative(target, filePath),
          evidence: `broken relative link [${match[1]}](${match[2]})`,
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
    readmeText = readFileSync(readmePath, 'utf8');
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
