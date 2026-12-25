import { test, describe } from 'node:test';

// Keep the suite fast and deterministic: skip the npm registry call.
process.env.NIGHTWATCH_OFFLINE = '1';
import assert from 'node:assert/strict';
import { Checkpoint } from '../src/checkpoint.js';
import { buildScanTool } from '../src/agents.js';
import { writeReports, buildMarkdownReport } from '../src/reporter.js';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('integration: scan findings reach checkpoint and report', () => {
  test('scan tool persists findings to checkpoint and report counts them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nightwatch-int-'));
    const checkpoint = new Checkpoint(join(dir, 'checkpoint.json'));
    const target = join(dir, 'target');

    // Seed a target with drift
    const { writeFileSync, mkdirSync } = await import('node:fs');
    const { join: j, dirname: d } = await import('node:path');
    mkdirSync(d(j(target, 'src'), { recursive: true }), { recursive: true });
    writeFileSync(j(target, 'package.json'), JSON.stringify({
      name: 'x', version: '1.0.0',
      scripts: { start: 'node index.js' },
      dependencies: { lodash: '^4.17.1' },
    }));
    writeFileSync(j(target, 'package-lock.json'), JSON.stringify({
      name: 'x', version: '1.0.0', lockfileVersion: 3,
      packages: { 'node_modules/lodash': { version: '3.10.1' } },
    }));
    writeFileSync(j(target, 'README.md'), '# X\n\nnpm run dev\n\n[bad](./missing.md)\n');

    const scanTool = buildScanTool({ checkpoint, target });
    const result = await scanTool.execute({ target });

    const state = checkpoint.read();
    assert.ok(state.findings.length >= 3, 'expected at least 3 findings from scanner');
    assert.ok(state.findings.some((f) => f.id === 'dep-outdated-lodash'));
    assert.ok(state.findings.some((f) => f.id === 'readme-missing-script-dev'));
    assert.ok(state.findings.some((f) => f.id && f.id.startsWith('link-broken')));

    writeReports(state, dir);
    const md = buildMarkdownReport(state);
    assert.match(md, /Findings found: 3/);
    assert.match(md, /dep-outdated-lodash/);

    rmSync(dir, { recursive: true, force: true });
  });
});
