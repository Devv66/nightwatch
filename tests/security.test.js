import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { isAbsolute } from 'node:path';
import { extractMarkdownLinks, yarnLockVersion } from '../src/scanner.js';
import { findingFileInsideTarget } from '../src/fixer.js';
import { childEnv, npmCommand } from '../src/exec-utils.js';
import { loadConfig, loadEnvFile } from '../src/config.js';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('security hardening', () => {
  test('yarn.lock version comes from the matched entry, not the first in file', () => {
    const lock = [
      '"aaa@^1.0.0":',
      '  version "1.0.0"',
      '',
      '"lodash@^4.17.21":',
      '  version "4.17.21"',
      '  resolved "https://example.com/lodash.tgz"',
      '',
    ].join('\n');
    assert.equal(yarnLockVersion(lock, 'lodash'), '4.17.21');
    assert.equal(yarnLockVersion(lock, 'missing'), null);
  });

  test('markdown link extraction handles pathological brackets quickly', () => {
    const evil = '['.repeat(50000) + 'x'.repeat(50000);
    const started = Date.now();
    const links = extractMarkdownLinks(evil);
    assert.equal(links.length, 0);
    assert.ok(Date.now() - started < 1000, 'extraction should be linear time');
    assert.deepEqual(extractMarkdownLinks('[ok](./a.md) and [ext](https://example.com)'), [
      { label: 'ok', target: './a.md' },
      { label: 'ext', target: 'https://example.com' },
    ]);
  });

  test('finding file paths must stay inside the target', () => {
    assert.equal(findingFileInsideTarget({ file: 'README.md' }, '/tmp/target'), true);
    assert.equal(findingFileInsideTarget({ file: '../secret.txt' }, '/tmp/target'), false);
    assert.equal(findingFileInsideTarget({ file: '/etc/passwd' }, '/tmp/target'), false);
    assert.equal(findingFileInsideTarget({ file: '' }, '/tmp/target'), false);
  });

  test('child env does not leak unrelated parent secrets', () => {
    process.env.NIGHTWATCH_TEST_SECRET = 'should-not-leak';
    try {
      const env = childEnv();
      assert.equal(env.NIGHTWATCH_TEST_SECRET, undefined);
    } finally {
      delete process.env.NIGHTWATCH_TEST_SECRET;
    }
  });

  test('npm resolves to an absolute path, never a bare PATH lookup', () => {
    const npm = npmCommand(['--version']);
    if (npm !== null) {
      assert.ok(isAbsolute(npm.command), `expected absolute command, got ${npm.command}`);
    }
  });

  test('config bounds prevent a busy loop or endless run', () => {
    const config = loadConfig({ hours: -5, intervalMinutes: 0, minutes: 999999 });
    assert.ok(config.hours > 0 && config.hours <= 48);
    assert.ok(config.intervalMinutes >= 1);
    assert.ok(config.minutes <= 48 * 60);
  });

  test('env file parsing rejects prototype pollution keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nightwatch-env-'));
    const path = join(dir, '.env');
    writeFileSync(path, '__proto__=polluted\nGOOD_KEY=value\n');
    const env = loadEnvFile(path);
    assert.equal(env.GOOD_KEY, 'value');
    assert.equal({}.polluted, undefined);
  });
});
