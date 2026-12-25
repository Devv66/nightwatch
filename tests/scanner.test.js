import { test, describe } from 'node:test';

// Keep the suite fast and deterministic: skip the npm registry call.
process.env.NIGHTWATCH_OFFLINE = '1';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkBrokenLinks, checkReadmeCommands, checkOutdatedDependencies } from '../src/scanner.js';

function makeTarget(packages = {}, scripts = {}, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'nightwatch-target-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', dependencies: packages, scripts }, null, 2));
  for (const [name, content] of Object.entries(files)) {
    const full = join(dir, name);
    mkdirSync(join(dir, name.split('/').slice(0, -1).join('/')), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

describe('scanner', () => {
  test('detects README commands with no matching script', () => {
    const dir = makeTarget({}, { start: 'node index.js' }, { 'README.md': '# App\n\nnpm run dev\n' });
    const findings = checkReadmeCommands(dir);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].id, 'readme-missing-script-dev');
    assert.equal(findings[0].fixClassification, 'unsafe');
  });

  test('does not flag existing scripts', () => {
    const dir = makeTarget({}, { start: 'node index.js' }, { 'README.md': '# App\n\nnpm run start\n' });
    const findings = checkReadmeCommands(dir);
    assert.equal(findings.length, 0);
  });

  test('detects broken relative markdown links', () => {
    const dir = makeTarget({}, {}, { 'README.md': '# App\n\n[bad](./missing.md)\n' });
    const findings = checkBrokenLinks(dir);
    assert.equal(findings.length, 1);
    assert.match(findings[0].evidence, /missing\.md/);
  });

  test('allows existing links and external URLs', () => {
    const dir = makeTarget({}, {}, { 'README.md': '# App\n\n[ok](./exists.md)\n\n[ext](https://example.com)\n', 'exists.md': 'hi' });
    const findings = checkBrokenLinks(dir);
    assert.equal(findings.length, 0);
  });

  test('detects outdated dependencies from a stale lockfile', async () => {
    const dir = makeTarget({ lodash: '^4.17.1' }, {}, {});
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({
      name: 'x', version: '1.0.0', lockfileVersion: 3,
      packages: { 'node_modules/lodash': { version: '3.10.1', resolved: 'https://example.com/lodash-3.10.1.tgz' } },
    }, null, 2));
    const findings = await checkOutdatedDependencies(dir);
    const depFinding = findings.find((f) => f.id === 'dep-outdated-lodash');
    assert.ok(depFinding, 'expected outdated lodash finding');
    assert.equal(depFinding.fixClassification, 'safe');
    assert.match(depFinding.evidence, /does not satisfy/);
  });
});
