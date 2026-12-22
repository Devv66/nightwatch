import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeReports, buildMarkdownReport, buildHtmlReport } from '../src/reporter.js';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const sampleState = {
  target: '/tmp/target',
  tirionAvailable: true,
  fixedFindingIds: ['f1'],
  failedFindingIds: ['f2'],
  needsAttentionFindingIds: ['f3'],
  findings: [
    { id: 'f1', severity: 'medium', file: 'package.json', evidence: 'outdated', fixClassification: 'safe' },
    { id: 'f2', severity: 'low', file: 'README.md', evidence: 'missing script', fixClassification: 'unsafe' },
    { id: 'f3', severity: 'low', file: 'README.md', evidence: 'bad link', fixClassification: 'safe' },
  ],
};

describe('reporter', () => {
  test('writes markdown and HTML reports with correct counts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nightwatch-report-'));
    const result = writeReports(sampleState, dir);
    assert.ok(existsSync(result.markdownPath));
    assert.ok(existsSync(result.htmlPath));
    assert.match(readFileSync(result.markdownPath, 'utf8'), /Fixed: 1/);
    assert.match(readFileSync(result.htmlPath, 'utf8'), /Needs attention/);
  });

  test('markdown report lists all findings', () => {
    const md = buildMarkdownReport(sampleState);
    assert.match(md, /f1/);
    assert.match(md, /f2/);
    assert.match(md, /f3/);
  });

  test('HTML report is professional and includes summary', () => {
    const html = buildHtmlReport(sampleState);
    assert.match(html, /<html/);
    assert.match(html, /Findings found/);
    assert.match(html, /Still open/);
  });
});
