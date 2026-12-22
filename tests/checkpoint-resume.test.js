import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Checkpoint } from '../src/checkpoint.js';
import { writeReports, buildMarkdownReport } from '../src/reporter.js';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('checkpoint resume', () => {
  test('resumed state marks fixed findings and reports them once', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nightwatch-resume-'));
    const statePath = join(dir, 'checkpoint.json');
    const checkpoint = new Checkpoint(statePath);
    const state = checkpoint.initialState('/tmp/target');
    state.findings = [
      { id: 'fixed-1', severity: 'low', file: 'a.md', evidence: 'e1', fixClassification: 'safe' },
      { id: 'open-2', severity: 'low', file: 'b.md', evidence: 'e2', fixClassification: 'safe' },
    ];
    state.completedFindingIds = ['fixed-1'];
    state.fixedFindingIds = ['fixed-1'];
    checkpoint.write(state);

    const resumed = checkpoint.read();
    assert.equal(resumed.completedFindingIds.length, 1);
    assert.ok(resumed.fixedFindingIds.includes('fixed-1'));

    const report = buildMarkdownReport(resumed);
    assert.match(report, /fixed-1/);
    assert.match(report, /Still open: 1/);

    writeReports(resumed, dir);
    assert.ok(existsSync(join(dir, 'morning-report.html')));
    assert.match(readFileSync(join(dir, 'morning-report.html'), 'utf8'), /Still open/);

    rmSync(dir, { recursive: true, force: true });
  });
});
