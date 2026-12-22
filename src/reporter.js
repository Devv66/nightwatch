import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function buildMarkdownReport(state) {
  state = state || { target: '(unknown)', findings: [] };
  const lines = [];
  lines.push('# NightWatch Morning Report');
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Target: ${escapeHtml(state.target)}`);
  lines.push('');

  const totalFindings = state.findings ? state.findings.length : 0;
  const fixedCount = (state.fixedFindingIds || []).length;
  const failedCount = (state.failedFindingIds || []).length;
  const needsAttentionCount = (state.needsAttentionFindingIds || []).length;
  const openCount = Math.max(0, totalFindings - fixedCount - failedCount - needsAttentionCount);

  lines.push('## Summary');
  lines.push(`- Findings found: ${totalFindings}`);
  lines.push(`- Fixed: ${fixedCount}`);
  lines.push(`- Failed: ${failedCount}`);
  lines.push(`- Needs attention: ${needsAttentionCount}`);
  lines.push(`- Still open: ${openCount}`);
  lines.push('');

  const statusById = new Map();
  for (const id of state.fixedFindingIds || []) statusById.set(id, 'fixed');
  for (const id of state.failedFindingIds || []) statusById.set(id, 'failed');
  for (const id of state.needsAttentionFindingIds || []) statusById.set(id, 'needs-attention');

  lines.push('## Findings');
  if (!state.findings || state.findings.length === 0) {
    lines.push('No findings were recorded.');
  } else {
    for (const finding of state.findings) {
      const status = statusById.get(finding.id) || 'open';
      lines.push(`### ${escapeHtml(finding.id)}`);
      lines.push(`- Severity: ${escapeHtml(finding.severity)}`);
      lines.push(`- File: ${escapeHtml(finding.file)}`);
      lines.push(`- Evidence: ${escapeHtml(finding.evidence)}`);
      lines.push(`- Fix classification: ${escapeHtml(finding.fixClassification)}`);
      lines.push(`- Status: ${escapeHtml(status)}`);
      lines.push('');
    }
  }

  if (state.tirionAvailable === false) {
    lines.push('## Notes');
    lines.push('Tirion was not available, so no findings could be auto-fixed through `tirion --prompt`.');
    lines.push('All safe findings remain open and are listed as needs attention in the morning report.');
    lines.push('');
  }

  lines.push('---');
  lines.push('NightWatch built with Tirion; agents run on Omega.');
  return lines.join('\n');
}

export function buildHtmlReport(state) {
  state = state || { target: '(unknown)', findings: [] };
  const accent = '#2563eb';
  const fixedCount = (state.fixedFindingIds || []).length;
  const failedCount = (state.failedFindingIds || []).length;
  const needsAttentionCount = (state.needsAttentionFindingIds || []).length;
  const totalFindings = (state.findings || []).length;
  const openCount = Math.max(0, totalFindings - fixedCount - failedCount - needsAttentionCount);

  const statusById = new Map();
  for (const id of state.fixedFindingIds || []) statusById.set(id, 'fixed');
  for (const id of state.failedFindingIds || []) statusById.set(id, 'failed');
  for (const id of state.needsAttentionFindingIds || []) statusById.set(id, 'needs-attention');

  let rows = '';
  for (const finding of state.findings || []) {
    const status = statusById.get(finding.id) || 'open';
    rows += `
      <tr>
        <td>${escapeHtml(finding.id)}</td>
        <td>${escapeHtml(finding.severity)}</td>
        <td>${escapeHtml(finding.file)}</td>
        <td>${escapeHtml(finding.evidence)}</td>
        <td>${escapeHtml(finding.fixClassification)}</td>
        <td><strong>${escapeHtml(status)}</strong></td>
      </tr>
    `;
  }

  const tirionNote = state.tirionAvailable === false
    ? `<p><strong>Note:</strong> Tirion was not available, so no findings could be auto-fixed through \`tirion --prompt\`. All safe findings remain open.</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>NightWatch Morning Report</title>
<style>
  body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; background: #ffffff; margin: 0; padding: 24px; line-height: 1.5; }
  .container { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 26px; margin: 0 0 8px 0; color: #111827; border-bottom: 2px solid ${accent}; padding-bottom: 8px; }
  h2 { font-size: 18px; margin: 24px 0 8px 0; color: #111827; }
  .meta { color: #4b5563; font-size: 14px; margin-bottom: 20px; }
  .summary { display: flex; gap: 16px; margin: 20px 0; }
  .stat { background: #f3f4f6; border-left: 4px solid ${accent}; padding: 12px 16px; flex: 1; border-radius: 6px; }
  .stat .value { font-size: 24px; font-weight: 700; color: #111827; }
  .stat .label { font-size: 13px; color: #4b5563; text-transform: uppercase; letter-spacing: 0.05em; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  th { background: #f9fafb; color: #111827; font-size: 13px; }
  tr:nth-child(even) td { background: #fafafa; }
  .note { background: #f3f4f6; padding: 12px 16px; border-radius: 6px; margin-top: 20px; font-size: 14px; color: #374151; }
  .footer { margin-top: 32px; font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 8px; }
  a { color: ${accent}; text-decoration: none; }
  a:hover { text-decoration: underline; }
</style>
</head>
<body>
<div class="container">
  <h1>NightWatch Morning Report</h1>
  <div class="meta">
    <p>Generated: ${escapeHtml(new Date().toISOString())}</p>
    <p>Target: ${escapeHtml(state.target)}</p>
  </div>

  <h2>Summary</h2>
  <div class="summary">
    <div class="stat"><div class="value">${totalFindings}</div><div class="label">Findings found</div></div>
    <div class="stat"><div class="value">${fixedCount}</div><div class="label">Fixed</div></div>
    <div class="stat"><div class="value">${failedCount}</div><div class="label">Failed</div></div>
    <div class="stat"><div class="value">${needsAttentionCount}</div><div class="label">Needs attention</div></div>
    <div class="stat"><div class="value">${openCount}</div><div class="label">Still open</div></div>
  </div>

  <h2>Findings</h2>
  ${totalFindings === 0 ? '<p>No findings were recorded.</p>' : ''}
  <table>
    <thead>
      <tr><th>Id</th><th>Severity</th><th>File</th><th>Evidence</th><th>Fix classification</th><th>Status</th></tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>

  ${tirionNote ? `<div class="note">${tirionNote}</div>` : ''}

  <div class="footer">
    NightWatch built with Tirion; agents run on Omega.
  </div>
</div>
</body>
</html>`;
}

export function writeReports(state, runsDir) {
  mkdirSync(runsDir, { recursive: true });
  const markdown = buildMarkdownReport(state);
  const html = buildHtmlReport(state);
  writeFileSync(join(runsDir, 'morning-report.md'), markdown);
  writeFileSync(join(runsDir, 'morning-report.html'), html);
  return { markdownPath: join(runsDir, 'morning-report.md'), htmlPath: join(runsDir, 'morning-report.html') };
}

export function loadReport(runsDir) {
  const markdownPath = join(runsDir, 'morning-report.md');
  if (!existsSync(markdownPath)) return null;
  return readFileSync(markdownPath, 'utf8');
}
