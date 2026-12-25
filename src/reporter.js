import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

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

/* ------------------------------------------------------------------ */
/* HTML report: NightWatch night operations console.                   */
/* Self-contained by design: one inline style block, one inline       */
/* script, inline SVG. No external assets, fonts, or trackers, and a  */
/* restrictive CSP meta so the file stays inert apart from its own    */
/* clock, counters, and finding filter. All state values are escaped. */
/* ------------------------------------------------------------------ */

const STATUS_META = {
  fixed: { label: 'Fixed', className: 'is-fixed' },
  failed: { label: 'Failed', className: 'is-failed' },
  'needs-attention': { label: 'Needs attention', className: 'is-attention' },
  open: { label: 'Open', className: 'is-open' },
};

const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

function normalizeSeverity(severity) {
  const value = String(severity || 'info').toLowerCase();
  return Object.prototype.hasOwnProperty.call(SEVERITY_RANK, value) ? value : 'info';
}

// Deterministic radar placement for a finding id, so the same report
// always renders the same scope picture.
function radarPoint(id, index) {
  let hash = 2166136261;
  const text = String(id || index);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const angle = ((hash >>> 0) % 360) * (Math.PI / 180);
  const radius = 34 + ((hash >>> 9) % 62); // 34..95 on a 110-unit scope
  return {
    x: (130 + radius * Math.cos(angle)).toFixed(1),
    y: (130 + radius * Math.sin(angle)).toFixed(1),
  };
}

function buildRadarSvg(findings, statusById) {
  const rings = [110, 82, 54, 26]
    .map((r) => `<circle class="radar-ring" cx="130" cy="130" r="${r}"></circle>`)
    .join('');
  const spokes = [0, 45, 90, 135]
    .map((deg) => {
      const rad = (deg * Math.PI) / 180;
      const x1 = (130 - 110 * Math.cos(rad)).toFixed(1);
      const y1 = (130 - 110 * Math.sin(rad)).toFixed(1);
      const x2 = (130 + 110 * Math.cos(rad)).toFixed(1);
      const y2 = (130 + 110 * Math.sin(rad)).toFixed(1);
      return `<line class="radar-spoke" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"></line>`;
    })
    .join('');
  const blips = findings
    .map((finding, index) => {
      const status = statusById.get(finding.id) || 'open';
      const meta = STATUS_META[status];
      const point = radarPoint(finding.id, index);
      return `<g class="blip ${meta.className}"><circle class="blip-halo" cx="${point.x}" cy="${point.y}" r="9"></circle><circle class="blip-dot" cx="${point.x}" cy="${point.y}" r="3.4"><title>${escapeHtml(finding.id)} - ${escapeHtml(meta.label)}</title></circle></g>`;
    })
    .join('');
  return `<svg class="radar" viewBox="0 0 260 260" role="img" aria-label="Drift radar: one blip per finding, coloured by status">
    <defs>
      <linearGradient id="sweepFade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#2ee6a8" stop-opacity="0"></stop>
        <stop offset="1" stop-color="#2ee6a8" stop-opacity="0.28"></stop>
      </linearGradient>
      <clipPath id="scopeClip"><circle cx="130" cy="130" r="110"></circle></clipPath>
    </defs>
    <circle class="radar-disc" cx="130" cy="130" r="110"></circle>
    ${rings}
    ${spokes}
    <g clip-path="url(#scopeClip)"><g class="sweep"><path d="M130 130 L240 130 A110 110 0 0 0 207.8 52.2 Z" fill="url(#sweepFade)"></path><line class="sweep-edge" x1="130" y1="130" x2="240" y2="130"></line></g></g>
    ${blips}
    <circle class="radar-centre" cx="130" cy="130" r="2.6"></circle>
  </svg>`;
}

function buildSeverityLanes(findings, statusById) {
  const lanes = new Map();
  for (const finding of findings) {
    const severity = normalizeSeverity(finding.severity);
    if (!lanes.has(severity)) {
      lanes.set(severity, { total: 0, fixed: 0, failed: 0, 'needs-attention': 0, open: 0 });
    }
    const lane = lanes.get(severity);
    lane.total += 1;
    lane[statusById.get(finding.id) || 'open'] += 1;
  }
  const ordered = [...lanes.entries()].sort(
    (a, b) => SEVERITY_RANK[a[0]] - SEVERITY_RANK[b[0]],
  );
  if (ordered.length === 0) {
    return '<p class="empty-note">No findings were recorded, so there are no severity lanes to show.</p>';
  }
  return ordered
    .map(([severity, lane]) => {
      let offset = 0;
      const segments = ['fixed', 'failed', 'needs-attention', 'open']
        .filter((status) => lane[status] > 0)
        .map((status) => {
          const pct = (lane[status] / lane.total) * 100;
          const rect = `<rect class="lane-seg ${STATUS_META[status].className}" x="${offset.toFixed(1)}" y="0" width="${pct.toFixed(1)}" height="14"><title>${escapeHtml(STATUS_META[status].label)}: ${lane[status]}</title></rect>`;
          offset += pct;
          return rect;
        })
        .join('');
      return `<div class="lane">
        <span class="lane-name sev-${severity}">${escapeHtml(severity)}</span>
        <span class="lane-track" role="img" aria-label="${escapeHtml(severity)} severity: ${lane.total} finding(s), ${lane.fixed} fixed, ${lane.failed} failed, ${lane['needs-attention']} needs attention, ${lane.open} open"><svg class="lane-svg" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true">${segments}</svg></span>
        <span class="lane-count">${lane.total}</span>
      </div>`;
    })
    .join('');
}

function buildFindingCards(findings, statusById) {
  return findings
    .map((finding) => {
      const status = statusById.get(finding.id) || 'open';
      const meta = STATUS_META[status];
      const severity = normalizeSeverity(finding.severity);
      const searchText = [finding.id, finding.severity, finding.file, finding.evidence, finding.fixClassification, meta.label]
        .join(' ')
        .toLowerCase();
      const foundAt = finding.foundAt
        ? `<div class="card-row"><dt>First seen</dt><dd class="mono">${escapeHtml(finding.foundAt)}</dd></div>`
        : '';
      return `<article class="card ${meta.className}" data-status="${escapeHtml(status)}" data-severity="${escapeHtml(severity)}" data-search="${escapeHtml(searchText)}">
        <header class="card-head">
          <h3 class="card-id mono">${escapeHtml(finding.id)}</h3>
          <span class="chip chip-status ${meta.className}"><span class="chip-dot" aria-hidden="true"></span>${escapeHtml(meta.label)}</span>
        </header>
        <p class="card-evidence">${escapeHtml(finding.evidence)}</p>
        <dl class="card-meta">
          <div class="card-row"><dt>Severity</dt><dd><span class="chip chip-sev sev-${severity}">${escapeHtml(finding.severity)}</span></dd></div>
          <div class="card-row"><dt>File</dt><dd class="mono">${escapeHtml(finding.file)}</dd></div>
          <div class="card-row"><dt>Fix class</dt><dd class="mono">${escapeHtml(finding.fixClassification)}</dd></div>
          ${foundAt}
        </dl>
      </article>`;
    })
    .join('');
}

function cspHash(text) {
  return "'sha256-" + createHash('sha256').update(text, 'utf8').digest('base64') + "'";
}

// The report is a single self-contained file, so its inline style and script
// are allowed by content hash, never by a blanket inline allowance. The
// hashes are computed from the finished HTML, so they stay correct whatever
// the findings are.
function applyCspHashes(html) {
  const styleHashes = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => cspHash(m[1]));
  const scriptHashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => cspHash(m[1]));
  const csp =
    "default-src 'none'; style-src " +
    styleHashes.join(' ') +
    '; script-src ' +
    scriptHashes.join(' ') +
    "; img-src data:; base-uri 'none'; form-action 'none'";
  return html.replace('__NIGHTWATCH_CSP__', csp);
}

export function buildHtmlReport(state) {
  state = state || { target: '(unknown)', findings: [] };
  const findings = state.findings || [];
  const fixedCount = (state.fixedFindingIds || []).length;
  const failedCount = (state.failedFindingIds || []).length;
  const needsAttentionCount = (state.needsAttentionFindingIds || []).length;
  const totalFindings = findings.length;
  const openCount = Math.max(0, totalFindings - fixedCount - failedCount - needsAttentionCount);
  const completedIds = state.completedFindingIds || [];
  const generatedAt = new Date().toISOString();

  const statusById = new Map();
  for (const id of state.fixedFindingIds || []) statusById.set(id, 'fixed');
  for (const id of state.failedFindingIds || []) statusById.set(id, 'failed');
  for (const id of state.needsAttentionFindingIds || []) statusById.set(id, 'needs-attention');

  const openUnsafeCount = findings.filter(
    (finding) =>
      (statusById.get(finding.id) || 'open') === 'open' &&
      String(finding.fixClassification).toLowerCase() === 'unsafe',
  ).length;

  let pillClass = 'is-fixed';
  let pillText = 'All clear';
  if (failedCount > 0) {
    pillClass = 'is-failed';
    pillText = `${failedCount} failed`;
  } else if (openCount + needsAttentionCount > 0) {
    pillClass = 'is-open';
    pillText = `${openCount + needsAttentionCount} still open`;
  }

  const severitiesPresent = [...new Set(findings.map((f) => normalizeSeverity(f.severity)))]
    .sort((a, b) => SEVERITY_RANK[a] - SEVERITY_RANK[b]);
  const severityOptions = severitiesPresent
    .map((severity) => `<option value="${escapeHtml(severity)}">${escapeHtml(severity)}</option>`)
    .join('');

  const chainNote = totalFindings === 0
    ? 'No findings entered the chain during this run.'
    : `${fixedCount} of ${totalFindings} finding(s) completed the full chain and are marked fixed.` +
      (openUnsafeCount > 0
        ? ` ${openUnsafeCount} open finding(s) are classified unsafe and were left for a human instead of being auto-fixed.`
        : '');

  const completedList = completedIds.length > 0
    ? completedIds.map((id) => `<li class="mono">${escapeHtml(id)}</li>`).join('')
    : '<li class="muted">None recorded yet.</li>';

  const tirionNote = state.tirionAvailable === false
    ? `<section class="panel note-panel" aria-label="Tirion availability note">
        <h2>Tirion unavailable</h2>
        <p>Tirion was not available, so no findings could be auto-fixed through <span class="mono">tirion --prompt</span>. All safe findings remain open and are listed for attention above.</p>
      </section>`
    : '';

  const counters = [
    { value: totalFindings, label: 'Findings found', className: 'is-total' },
    { value: fixedCount, label: 'Fixed', className: 'is-fixed' },
    { value: failedCount, label: 'Failed', className: 'is-failed' },
    { value: needsAttentionCount, label: 'Needs attention', className: 'is-attention' },
    { value: openCount, label: 'Still open', className: 'is-open' },
  ]
    .map(
      (counter) => `<div class="counter ${counter.className}">
        <span class="counter-value" data-count="${counter.value}">${counter.value}</span>
        <span class="counter-label">${counter.label}</span>
      </div>`,
    )
    .join('');

  const filterButtons = [
    { key: 'all', label: 'All', count: totalFindings },
    { key: 'fixed', label: 'Fixed', count: fixedCount },
    { key: 'failed', label: 'Failed', count: failedCount },
    { key: 'needs-attention', label: 'Needs attention', count: needsAttentionCount },
    { key: 'open', label: 'Open', count: openCount },
  ]
    .map(
      (button, index) => `<button type="button" class="filter-btn${index === 0 ? ' is-active' : ''}" data-filter="${button.key}" aria-pressed="${index === 0 ? 'true' : 'false'}">${button.label} <span class="filter-count">${button.count}</span></button>`,
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="__NIGHTWATCH_CSP__">
<meta name="referrer" content="no-referrer">
<title>NightWatch Morning Report - Night Operations Console</title>
<style>
  :root {
    --bg: #060a13;
    --panel: #0b1220;
    --panel-2: #0e1729;
    --line: #1d2a44;
    --line-soft: #16223a;
    --text: #e7eef8;
    --muted: #93a6c2;
    --faint: #647b9c;
    --mint: #2ee6a8;
    --amber: #f5b544;
    --orange: #fb923c;
    --red: #f26d6d;
    --slate: #8fb8c9;
    --radius: 14px;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    color: var(--text);
    background:
      radial-gradient(1100px 520px at 85% -10%, rgba(46, 230, 168, 0.07), transparent 60%),
      radial-gradient(900px 480px at -10% 0%, rgba(64, 110, 190, 0.10), transparent 55%),
      linear-gradient(rgba(120, 160, 220, 0.045) 1px, transparent 1px),
      linear-gradient(90deg, rgba(120, 160, 220, 0.045) 1px, transparent 1px),
      var(--bg);
    background-size: auto, auto, 44px 44px, 44px 44px, auto;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; }
  .muted { color: var(--muted); }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 0 22px 56px; }
  a { color: var(--mint); }
  :focus-visible { outline: 2px solid var(--mint); outline-offset: 2px; border-radius: 4px; }

  /* Console header bar */
  .topbar {
    position: sticky; top: 0; z-index: 20;
    backdrop-filter: blur(10px);
    background: rgba(6, 10, 19, 0.82);
    border-bottom: 1px solid var(--line-soft);
  }
  .topbar-inner {
    max-width: 1180px; margin: 0 auto; padding: 12px 22px;
    display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
  }
  .brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .brand-mark {
    width: 34px; height: 34px; flex: none; border-radius: 50%;
    border: 1px solid rgba(46, 230, 168, 0.55);
    background:
      conic-gradient(from 0deg, rgba(46, 230, 168, 0.55), transparent 28%),
      radial-gradient(circle, transparent 52%, rgba(46, 230, 168, 0.18) 53%, transparent 54%),
      #0a1424;
    animation: spin 7s linear infinite;
  }
  .brand-name { font-weight: 800; letter-spacing: 0.14em; font-size: 15px; }
  .brand-sub { color: var(--muted); font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; }
  .topbar-spacer { flex: 1; }
  .clock { text-align: right; }
  .clock-time { font-size: 18px; font-weight: 700; letter-spacing: 0.06em; font-variant-numeric: tabular-nums; }
  .clock-label { color: var(--faint); font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; }
  .pill {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 700;
    border: 1px solid var(--line); background: var(--panel-2); text-transform: uppercase; letter-spacing: 0.07em;
  }
  .pill::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: currentColor; animation: pulse-dot 2.2s ease-in-out infinite; }
  .pill.is-fixed { color: var(--mint); border-color: rgba(46, 230, 168, 0.45); }
  .pill.is-open { color: var(--amber); border-color: rgba(245, 181, 68, 0.5); }
  .pill.is-failed { color: var(--red); border-color: rgba(242, 109, 109, 0.5); }

  /* Hero */
  .hero { padding: 40px 0 8px; }
  .eyebrow { color: var(--mint); font-size: 12px; font-weight: 700; letter-spacing: 0.22em; text-transform: uppercase; margin: 0 0 10px; }
  h1 { font-size: clamp(30px, 4.6vw, 46px); line-height: 1.12; margin: 0 0 12px; letter-spacing: -0.01em; }
  .hero-lede { color: var(--muted); max-width: 720px; margin: 0; font-size: 16px; }
  .meta-strip {
    display: flex; flex-wrap: wrap; gap: 10px 28px; margin-top: 22px;
    padding: 14px 18px; border: 1px solid var(--line-soft); border-radius: var(--radius);
    background: rgba(11, 18, 32, 0.72); font-size: 13.5px;
  }
  .meta-strip .k { color: var(--faint); text-transform: uppercase; letter-spacing: 0.09em; font-size: 11px; display: block; }
  .meta-strip .v { font-weight: 600; word-break: break-all; }

  /* Layout panels */
  .grid-main { display: grid; grid-template-columns: 340px 1fr; gap: 18px; margin-top: 22px; align-items: stretch; }
  .panel {
    border: 1px solid var(--line-soft); border-radius: var(--radius);
    background: linear-gradient(180deg, var(--panel-2), var(--panel));
    padding: 20px 22px;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35);
  }
  .panel h2 { margin: 0 0 4px; font-size: 15px; letter-spacing: 0.12em; text-transform: uppercase; }
  .panel .panel-sub { color: var(--muted); font-size: 13.5px; margin: 0 0 16px; }
  .section { margin-top: 18px; }

  /* Radar */
  .radar-panel { text-align: center; display: flex; flex-direction: column; align-items: center; }
  .radar { width: min(280px, 78vw); height: auto; display: block; margin: 4px auto 10px; }
  .radar-disc { fill: #081120; stroke: rgba(46, 230, 168, 0.35); stroke-width: 1; }
  .radar-ring { fill: none; stroke: rgba(120, 170, 220, 0.16); stroke-width: 1; }
  .radar-spoke { stroke: rgba(120, 170, 220, 0.12); stroke-width: 1; }
  .radar-centre { fill: var(--mint); }
  .sweep { transform-origin: 130px 130px; animation: spin 6s linear infinite; }
  .sweep-edge { stroke: rgba(46, 230, 168, 0.85); stroke-width: 1.6; }
  .blip-dot { stroke: #060a13; stroke-width: 1; }
  .blip-halo { fill: none; stroke-width: 1; opacity: 0.55; transform-box: fill-box; transform-origin: center; animation: blip-pulse 2.6s ease-out infinite; }
  .blip.is-fixed .blip-dot { fill: var(--mint); } .blip.is-fixed .blip-halo { stroke: var(--mint); }
  .blip.is-failed .blip-dot { fill: var(--red); } .blip.is-failed .blip-halo { stroke: var(--red); }
  .blip.is-attention .blip-dot { fill: var(--orange); } .blip.is-attention .blip-halo { stroke: var(--orange); }
  .blip.is-open .blip-dot { fill: var(--amber); } .blip.is-open .blip-halo { stroke: var(--amber); }
  .radar-legend { display: flex; flex-wrap: wrap; gap: 8px 18px; justify-content: center; font-size: 12.5px; color: var(--muted); margin-top: 6px; }
  .radar-legend span { display: inline-flex; align-items: center; gap: 7px; }
  .legend-dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
  .legend-dot.is-fixed { background: var(--mint); } .legend-dot.is-failed { background: var(--red); }
  .legend-dot.is-attention { background: var(--orange); } .legend-dot.is-open { background: var(--amber); }

  /* Counters */
  .counters { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; }
  .counter {
    border: 1px solid var(--line-soft); border-top: 3px solid var(--faint);
    border-radius: 12px; background: rgba(14, 23, 41, 0.65); padding: 16px 14px 13px;
  }
  .counter-value { display: block; font-size: 36px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; }
  .counter-label { display: block; margin-top: 7px; color: var(--muted); font-size: 12px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; }
  .counter.is-total { border-top-color: var(--slate); }
  .counter.is-fixed { border-top-color: var(--mint); } .counter.is-fixed .counter-value { color: var(--mint); }
  .counter.is-failed { border-top-color: var(--red); } .counter.is-failed .counter-value { color: var(--red); }
  .counter.is-attention { border-top-color: var(--orange); } .counter.is-attention .counter-value { color: var(--orange); }
  .counter.is-open { border-top-color: var(--amber); } .counter.is-open .counter-value { color: var(--amber); }
  .summary-note { color: var(--muted); font-size: 14px; margin: 16px 2px 0; }

  /* Severity lanes */
  .lane { display: grid; grid-template-columns: 92px 1fr 34px; align-items: center; gap: 14px; padding: 8px 0; }
  .lane + .lane { border-top: 1px dashed var(--line-soft); }
  .lane-name { font-size: 12px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; }
  .lane-track { display: flex; height: 14px; border-radius: 999px; overflow: hidden; background: #0a1322; border: 1px solid var(--line-soft); }
  .lane-seg { display: block; height: 100%; min-width: 3px; transition: width 0.9s ease; }
  .lane-svg { display: block; width: 100%; height: 100%; }
  .lane-seg.is-fixed { background: var(--mint); fill: var(--mint); } .lane-seg.is-failed { background: var(--red); fill: var(--red); }
  .lane-seg.is-attention { background: var(--orange); fill: var(--orange); } .lane-seg.is-open { background: var(--amber); fill: var(--amber); }
  .mt-26 { margin-top: 26px; } .mt-12 { margin-top: 12px; }
  .lane-count { text-align: right; font-weight: 800; font-variant-numeric: tabular-nums; }
  .sev-critical { color: var(--red); } .sev-high { color: var(--orange); }
  .sev-medium { color: var(--amber); } .sev-low { color: var(--slate); } .sev-info { color: var(--muted); }
  .empty-note { color: var(--muted); margin: 0; }

  /* Verification chain */
  .chain { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; margin-top: 6px; }
  .chain-step { position: relative; padding: 0 14px 0 0; }
  .chain-step:not(:last-child)::after {
    content: ""; position: absolute; top: 17px; left: 44px; right: 6px; height: 2px;
    background: repeating-linear-gradient(90deg, rgba(46, 230, 168, 0.75) 0 7px, transparent 7px 14px);
    animation: chain-flow 1.1s linear infinite;
  }
  .chain-node {
    width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center;
    border: 1px solid rgba(46, 230, 168, 0.55); background: #0a1a16; color: var(--mint);
    font-weight: 800; font-size: 13px; position: relative; z-index: 1;
  }
  .chain-step h3 { margin: 12px 0 4px; font-size: 15px; }
  .chain-step p { margin: 0; color: var(--muted); font-size: 13.5px; }
  .chain-note { margin: 18px 0 0; padding-top: 14px; border-top: 1px solid var(--line-soft); color: var(--muted); font-size: 14px; }

  /* Findings toolbar + cards */
  .toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 6px; }
  .filter-btn {
    appearance: none; cursor: pointer; border: 1px solid var(--line); background: var(--panel);
    color: var(--muted); border-radius: 999px; padding: 7px 14px; font: inherit; font-size: 13px; font-weight: 700;
    transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
  }
  .filter-btn:hover { color: var(--text); border-color: var(--faint); }
  .filter-btn.is-active { color: #04120c; background: var(--mint); border-color: var(--mint); }
  .filter-count { opacity: 0.75; font-variant-numeric: tabular-nums; }
  .toolbar-spacer { flex: 1; }
  .search, .sev-select {
    background: var(--panel); border: 1px solid var(--line); color: var(--text);
    border-radius: 10px; padding: 9px 13px; font: inherit; font-size: 14px;
  }
  .search { min-width: min(280px, 100%); }
  .search::placeholder { color: var(--faint); }
  .showing { color: var(--faint); font-size: 13px; margin: 8px 2px 14px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 14px; }
  .card {
    border: 1px solid var(--line-soft); border-left: 4px solid var(--faint);
    border-radius: 12px; background: rgba(14, 23, 41, 0.6); padding: 17px 18px;
    transition: transform 0.18s ease, border-color 0.18s ease;
  }
  .card:hover { transform: translateY(-2px); border-color: var(--line); }
  .card.is-fixed { border-left-color: var(--mint); }
  .card.is-failed { border-left-color: var(--red); }
  .card.is-attention { border-left-color: var(--orange); }
  .card.is-open { border-left-color: var(--amber); }
  .card[hidden] { display: none; }
  .card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .card-id { margin: 0; font-size: 14.5px; word-break: break-all; line-height: 1.4; }
  .card-evidence { color: var(--muted); font-size: 14px; margin: 11px 0 14px; word-break: break-word; }
  .card-meta { margin: 0; display: grid; gap: 7px; font-size: 13.5px; }
  .card-row { display: grid; grid-template-columns: 92px 1fr; gap: 10px; align-items: center; }
  .card-row dt { color: var(--faint); text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; font-weight: 700; }
  .card-row dd { margin: 0; word-break: break-all; }
  .chip {
    display: inline-flex; align-items: center; gap: 7px; flex: none;
    padding: 3px 11px; border-radius: 999px; font-size: 12px; font-weight: 800;
    letter-spacing: 0.05em; text-transform: uppercase; border: 1px solid var(--line);
  }
  .chip-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .chip-status.is-fixed { color: var(--mint); border-color: rgba(46, 230, 168, 0.45); }
  .chip-status.is-failed { color: var(--red); border-color: rgba(242, 109, 109, 0.45); }
  .chip-status.is-attention { color: var(--orange); border-color: rgba(251, 146, 60, 0.45); }
  .chip-status.is-open { color: var(--amber); border-color: rgba(245, 181, 68, 0.5); }
  .chip-sev { border-color: var(--line-soft); background: rgba(255, 255, 255, 0.03); }
  .no-results { color: var(--muted); border: 1px dashed var(--line); border-radius: 12px; padding: 22px; text-align: center; }

  /* Checkpoint panel */
  .checkpoint-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; }
  .kv { display: grid; gap: 10px; margin: 0; font-size: 14px; }
  .kv-row { display: grid; grid-template-columns: 190px 1fr; gap: 12px; padding-bottom: 10px; border-bottom: 1px dashed var(--line-soft); }
  .kv-row dt { color: var(--faint); text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; font-weight: 700; padding-top: 2px; }
  .kv-row dd { margin: 0; word-break: break-all; }
  .completed-list { margin: 0; padding-left: 18px; display: grid; gap: 5px; font-size: 13.5px; }
  .resume-rule { color: var(--muted); font-size: 14px; margin: 0; }
  .note-panel { border-color: rgba(251, 146, 60, 0.4); }
  .note-panel p { color: var(--muted); margin: 0; }

  footer {
    margin-top: 34px; padding-top: 18px; border-top: 1px solid var(--line-soft);
    color: var(--faint); font-size: 13px; display: flex; flex-wrap: wrap; gap: 8px 26px; justify-content: space-between;
  }

  /* Reveal on scroll (class added by script only, so no-script stays visible) */
  .reveal { opacity: 0; transform: translateY(14px); transition: opacity 0.55s ease, transform 0.55s ease; }
  .reveal.is-in { opacity: 1; transform: none; }

  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pulse-dot { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  @keyframes blip-pulse { 0% { transform: scale(0.55); opacity: 0.75; } 100% { transform: scale(1.7); opacity: 0; } }
  @keyframes chain-flow { to { background-position: 14px 0; } }

  @media (max-width: 920px) {
    .grid-main { grid-template-columns: 1fr; }
    .counters { grid-template-columns: repeat(3, 1fr); }
    .chain { grid-template-columns: 1fr 1fr; gap: 22px 10px; }
    .chain-step:not(:last-child)::after { display: none; }
    .checkpoint-grid { grid-template-columns: 1fr; }
  }
  @media (max-width: 560px) {
    .counters { grid-template-columns: repeat(2, 1fr); }
    .chain { grid-template-columns: 1fr; }
    .kv-row { grid-template-columns: 1fr; gap: 3px; }
    .card-row { grid-template-columns: 80px 1fr; }
    .clock { display: none; }
    .wrap { padding: 0 14px 44px; }
  }

  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }
    *, *::before, *::after { animation: none !important; transition: none !important; }
    .reveal { opacity: 1; transform: none; }
  }

  @media print {
    body { background: #ffffff; color: #111827; }
    .topbar { position: static; background: #ffffff; backdrop-filter: none; }
    .brand-mark, .clock, .toolbar, .showing { display: none !important; }
    .panel, .card, .counter, .meta-strip { background: #ffffff; box-shadow: none; border-color: #d1d5db; }
    .hero-lede, .panel .panel-sub, .card-evidence, .summary-note, .chain-step p, .chain-note,
    .resume-rule, .counter-label, .radar-legend, footer { color: #374151; }
    .eyebrow { color: #047857; }
    .card, .panel, .counter { break-inside: avoid; }
    .card[hidden] { display: block; }
    .reveal { opacity: 1; transform: none; }
  }

  /* Night scene layer: starfield hero, depth tilt, scroll progress. */
  .fx-progress { position: fixed; top: 0; left: 0; height: 3px; width: 0; z-index: 90;
    background: linear-gradient(90deg, #34d399, #38bdf8); box-shadow: 0 0 12px rgba(56,189,248,.6); pointer-events: none; }
  .hero { position: relative; overflow: hidden; border-radius: 18px; padding-left: 22px; padding-right: 22px; }
  .hero > * { position: relative; z-index: 1; }
  .fx-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 0; }
  .fx-tilt { transform-style: preserve-3d; will-change: transform; }
  .fx-magnetic { transition: transform .25s cubic-bezier(.2,.8,.2,1); }
  @media (prefers-reduced-motion: reduce) { .fx-canvas { display: none; } }
  @media print { .fx-canvas, .fx-progress { display: none !important; } .hero { padding-left: 0; padding-right: 0; } }

  /* Reel layer: crosshair cursor, spotlight, ticker, word rise, card glare. */
  .reel-spot { position: fixed; inset: 0; z-index: 1; pointer-events: none; opacity: 0; transition: opacity .4s ease;
    background: radial-gradient(560px circle at var(--rx,50%) var(--ry,30%), rgba(46,230,168,.09), transparent 65%); }
  .reel-cursor { position: fixed; top: 0; left: 0; z-index: 99; pointer-events: none; width: 38px; height: 38px; margin: -19px 0 0 -19px;
    border: 1px dashed rgba(46,230,168,.75); border-radius: 50%; display: none; }
  .reel-cursor::before, .reel-cursor::after { content: ""; position: absolute; background: rgba(46,230,168,.75); }
  .reel-cursor::before { left: 50%; top: -7px; width: 1px; height: 52px; }
  .reel-cursor::after { top: 50%; left: -7px; height: 1px; width: 52px; }
  .reel-cursor .reel-coords { position: absolute; left: 26px; top: 22px; font: 10px ui-monospace, Menlo, Consolas, monospace;
    color: rgba(46,230,168,.9); letter-spacing: .08em; white-space: nowrap; }
  .reel-dot { position: fixed; top: 0; left: 0; z-index: 99; pointer-events: none; width: 5px; height: 5px; margin: -2.5px 0 0 -2.5px;
    border-radius: 50%; background: var(--mint); display: none; box-shadow: 0 0 10px rgba(46,230,168,.9); }
  body.reel-on .reel-cursor, body.reel-on .reel-dot { display: block; }
  body.reel-on .reel-spot { opacity: 1; }
  .reel-cursor.is-hot { border-style: solid; border-color: var(--amber); }
  .hero h1 .w { display: inline-block; opacity: 0; transform: translateY(26px) rotateX(55deg); transform-origin: 50% 100%;
    transition: opacity .7s ease, transform .7s cubic-bezier(.2,.8,.2,1); }
  .hero h1.w-in .w { opacity: 1; transform: none; }
  .reel-ticker { overflow: hidden; margin: 26px 0 4px; border-top: 1px solid var(--line-soft); border-bottom: 1px solid var(--line-soft);
    padding: 9px 0; -webkit-mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
    mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); }
  .reel-ticker-track { display: flex; gap: 0; width: max-content; will-change: transform;
    font: 700 12px ui-monospace, Menlo, Consolas, monospace; letter-spacing: .28em; color: var(--faint); text-transform: uppercase; }
  .reel-ticker-track span { padding-right: 34px; white-space: nowrap; }
  .reel-ticker-track b { color: var(--mint); font-weight: 700; }
  .card { position: relative; }
  .card::before { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity .3s ease;
    background: radial-gradient(340px circle at var(--mx,50%) var(--my,50%), rgba(46,230,168,.13), transparent 65%); }
  .card:hover::before { opacity: 1; }
  .counter { transition: transform .45s cubic-bezier(.2,.8,.2,1); }
  .chain-step { opacity: 0; transform: translateY(22px) scale(.96); transition: opacity .6s ease, transform .6s cubic-bezier(.2,.8,.2,1); }
  .chain-step.step-in { opacity: 1; transform: none; }
  .lane-seg { transition: width 1.1s cubic-bezier(.2,.8,.2,1); }
  .radar-panel { transform-style: preserve-3d; will-change: transform; }
  @media (prefers-reduced-motion: reduce) {
    .reel-cursor, .reel-dot, .reel-spot, .reel-ticker { display: none !important; }
    .hero h1 .w, .chain-step { opacity: 1; transform: none; transition: none; }
  }
  @media print { .reel-cursor, .reel-dot, .reel-spot, .reel-ticker { display: none !important; }
    .hero h1 .w, .chain-step { opacity: 1; transform: none; } }
  @keyframes wForce { to { opacity: 1; transform: none; } }
  .hero h1 .w { animation: wForce .01s linear 2.6s forwards; }
  .chain-step { animation: wForce .01s linear 4s forwards; }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"></span>
      <span>
        <span class="brand-name">NIGHTWATCH</span><br>
        <span class="brand-sub">Night operations console</span>
      </span>
    </div>
    <div class="topbar-spacer"></div>
    <span class="pill ${pillClass}">${escapeHtml(pillText)}</span>
    <div class="clock" aria-hidden="true">
      <div class="clock-time mono" id="liveClock">--:--:--</div>
      <div class="clock-label">Local time</div>
    </div>
  </div>
</header>

<main class="wrap">
  <section class="hero">
    <p class="eyebrow">Morning report</p>
    <h1>What the night crew found, fixed, and left for you.</h1>
    <p class="hero-lede">NightWatch scanned the target for dependency and documentation drift, auto-fixed only the findings classified safe, and marked a finding fixed only after the target tests passed and a rescan no longer detected it. Everything below is read from the checkpoint state, exactly as recorded.</p>
    <div class="meta-strip">
      <span><span class="k">Target</span><span class="v mono">${escapeHtml(state.target)}</span></span>
      <span><span class="k">Report generated</span><span class="v mono">${escapeHtml(generatedAt)}</span></span>
      <span><span class="k">Run started (checkpoint)</span><span class="v mono">${escapeHtml(state.startedAt || 'not recorded')}</span></span>
      <span><span class="k">Tirion</span><span class="v">${state.tirionAvailable === false ? 'Not available' : state.tirionAvailable === true ? 'Available' : 'Not recorded'}</span></span>
    </div>
  </section>

  <div class="grid-main">
    <section class="panel radar-panel" data-reveal aria-label="Drift radar">
      <h2>Drift radar</h2>
      <p class="panel-sub">One blip per finding, coloured by status.</p>
      ${buildRadarSvg(findings, statusById)}
      <div class="radar-legend">
        <span><span class="legend-dot is-fixed"></span>Fixed</span>
        <span><span class="legend-dot is-failed"></span>Failed</span>
        <span><span class="legend-dot is-attention"></span>Needs attention</span>
        <span><span class="legend-dot is-open"></span>Open</span>
      </div>
    </section>

    <section class="panel" data-reveal aria-label="Summary">
      <h2>Summary</h2>
      <p class="panel-sub">Counts taken directly from the checkpoint state.</p>
      <div class="counters">${counters}</div>
      <p class="summary-note">${escapeHtml(chainNote)}</p>
      <h2 class="mt-26">Severity lanes</h2>
      <p class="panel-sub">Findings grouped by severity; each lane is split by status.</p>
      ${buildSeverityLanes(findings, statusById)}
    </section>
  </div>

  <section class="panel section" data-reveal aria-label="Fix verification chain">
    <h2>Fix-verification chain</h2>
    <p class="panel-sub">No finding is called fixed on trust. It has to survive all four steps.</p>
    <div class="chain">
      <div class="chain-step">
        <span class="chain-node">01</span>
        <h3>Scan</h3>
        <p>Deterministic checks compare dependency ranges with the lockfile and README commands and links with the code. No guessing.</p>
      </div>
      <div class="chain-step">
        <span class="chain-node">02</span>
        <h3>Fix</h3>
        <p>Safe findings go to Tirion one at a time through <span class="mono">tirion --prompt</span>. Unsafe findings are never auto-fixed.</p>
      </div>
      <div class="chain-step">
        <span class="chain-node">03</span>
        <h3>Target tests</h3>
        <p>The target repository test suite must pass after the fix. A red suite means the finding is not marked fixed.</p>
      </div>
      <div class="chain-step">
        <span class="chain-node">04</span>
        <h3>Rescan</h3>
        <p>The scanner runs again. Only when the finding is no longer detected is it recorded as fixed in the checkpoint.</p>
      </div>
    </div>
    <p class="chain-note">${escapeHtml(chainNote)}</p>
  </section>

  <section class="panel section" data-reveal aria-label="Findings">
    <h2>Findings</h2>
    <p class="panel-sub">Filter by status or severity, or search the recorded evidence.</p>
    <div class="toolbar">
      ${filterButtons}
      <span class="toolbar-spacer"></span>
      <label class="muted" for="severitySelect">Severity</label>
      <select class="sev-select" id="severitySelect">
        <option value="all">All severities</option>
        ${severityOptions}
      </select>
      <input class="search" id="findingSearch" type="search" placeholder="Search id, file, evidence..." aria-label="Search findings">
    </div>
    <p class="showing" id="showingText" role="status">Showing ${totalFindings} of ${totalFindings} findings</p>
    ${totalFindings === 0 ? '<p class="empty-note">No findings were recorded.</p>' : `<div class="cards" id="cards">${buildFindingCards(findings, statusById)}</div>
    <p class="no-results" id="noResults" hidden>No findings match the current filter and search.</p>`}
  </section>

  <section class="panel section" data-reveal aria-label="Checkpoint and resume proof">
    <h2>Checkpoint-resume proof</h2>
    <p class="panel-sub">State is checkpointed to disk after every step, so a restarted process resumes instead of redoing finished work.</p>
    <div class="checkpoint-grid">
      <dl class="kv">
        <div class="kv-row"><dt>Checkpoint version</dt><dd class="mono">${escapeHtml(state.version === undefined || state.version === null ? 'not recorded' : state.version)}</dd></div>
        <div class="kv-row"><dt>Run started</dt><dd class="mono">${escapeHtml(state.startedAt || 'not recorded')}</dd></div>
        <div class="kv-row"><dt>Completed findings recorded</dt><dd>${completedIds.length}</dd></div>
        <div class="kv-row"><dt>Fixed preserved on resume</dt><dd>${fixedCount}</dd></div>
        <div class="kv-row"><dt>Failed / needs attention kept</dt><dd>${failedCount} / ${needsAttentionCount}</dd></div>
      </dl>
      <div>
        <p class="resume-rule">On restart, NightWatch loads <span class="mono">state/checkpoint.json</span> and skips every finding already recorded as fixed, failed, or needs-attention. The completed ids below are the ones a resumed run would not redo:</p>
        <ul class="completed-list mt-12">${completedList}</ul>
      </div>
    </div>
  </section>

  ${tirionNote}

  <footer>
    <span>NightWatch built with Tirion; agents run on Omega.</span>
    <span>Self-contained report: no external assets, fonts, or trackers. Generated locally from checkpoint state.</span>
  </footer>
</main>

<script>
(function () {
  'use strict';
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Live clock (local time of whoever opens the report).
  var clock = document.getElementById('liveClock');
  function tick() {
    if (!clock) return;
    var now = new Date();
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    clock.textContent = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
  }
  tick();
  window.setInterval(tick, 1000);

  // Animated counters. The final value is already in the markup, so the
  // report stays correct with scripting off, in print, or reduced motion.
  var counters = document.querySelectorAll('.counter-value[data-count]');
  if (!reduced && counters.length) {
    counters.forEach(function (el) {
      var target = Number.parseInt(el.getAttribute('data-count'), 10) || 0;
      if (target === 0) return;
      var start = null;
      var duration = 900;
      function frame(ts) {
        if (!start) start = ts;
        var progress = Math.min(1, (ts - start) / duration);
        var eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = String(Math.round(target * eased));
        if (progress < 1) window.requestAnimationFrame(frame);
        else el.textContent = String(target);
      }
      el.textContent = '0';
      window.requestAnimationFrame(frame);
    });
  }

  // Reveal panels on scroll. The hidden state is only applied here, so
  // content is never invisible when scripting is unavailable.
  var revealEls = document.querySelectorAll('[data-reveal]');
  if (!reduced && 'IntersectionObserver' in window && revealEls.length) {
    revealEls.forEach(function (el) { el.classList.add('reveal'); });
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
    revealEls.forEach(function (el) { observer.observe(el); });
  }

  // Finding filter + search.
  var cards = Array.prototype.slice.call(document.querySelectorAll('.card'));
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.filter-btn'));
  var search = document.getElementById('findingSearch');
  var severitySelect = document.getElementById('severitySelect');
  var showing = document.getElementById('showingText');
  var noResults = document.getElementById('noResults');
  var activeFilter = 'all';

  function applyFilter() {
    var query = search ? search.value.trim().toLowerCase() : '';
    var severity = severitySelect ? severitySelect.value : 'all';
    var visible = 0;
    cards.forEach(function (card) {
      var matchesStatus = activeFilter === 'all' || card.getAttribute('data-status') === activeFilter;
      var matchesSeverity = severity === 'all' || card.getAttribute('data-severity') === severity;
      var matchesQuery = !query || (card.getAttribute('data-search') || '').indexOf(query) !== -1;
      var show = matchesStatus && matchesSeverity && matchesQuery;
      card.hidden = !show;
      if (show) visible += 1;
    });
    if (showing) showing.textContent = 'Showing ' + visible + ' of ' + cards.length + ' findings';
    if (noResults) noResults.hidden = visible !== 0;
  }

  buttons.forEach(function (button) {
    button.addEventListener('click', function () {
      activeFilter = button.getAttribute('data-filter') || 'all';
      buttons.forEach(function (other) {
        var isActive = other === button;
        other.classList.toggle('is-active', isActive);
        other.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
      applyFilter();
    });
  });
  if (search) search.addEventListener('input', applyFilter);
  if (severitySelect) severitySelect.addEventListener('change', applyFilter);
})();
</script>
<script>
/* NightWatch scene: cursor-reactive starfield with a radar sweep that
   tracks the pointer, depth tilt on counters/cards, magnetic filters.
   Decorative only; report data and filters are untouched. */
(function () {
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var bar = document.createElement('div');
  bar.className = 'fx-progress'; bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
  addEventListener('scroll', function () {
    var max = document.documentElement.scrollHeight - innerHeight;
    bar.style.width = (max > 0 ? (scrollY / max) * 100 : 0) + '%';
  }, { passive: true });

  if (!reduced && fine) {
    document.querySelectorAll('.counter, .card').forEach(function (el) {
      el.classList.add('fx-tilt');
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        el.style.transform = 'perspective(900px) rotateX(' + ((0.5 - py) * 6).toFixed(2) +
          'deg) rotateY(' + ((px - 0.5) * 7).toFixed(2) + 'deg) translateY(-2px)';
      });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
    document.querySelectorAll('.filter-btn').forEach(function (el) {
      el.classList.add('fx-magnetic');
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        el.style.transform = 'translate(' + ((e.clientX - r.left - r.width / 2) * 0.2).toFixed(1) +
          'px,' + ((e.clientY - r.top - r.height / 2) * 0.3).toFixed(1) + 'px)';
      });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
  }

  var host = document.querySelector('.hero');
  if (!host || reduced) return;
  var canvas = document.createElement('canvas');
  canvas.className = 'fx-canvas'; canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  var ctx = canvas.getContext('2d');
  var W = 0, H = 0, mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 }, visible = true, raf = 0, t0 = performance.now();
  var seed = 20261223;
  function rand() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
  var stars = [];
  for (var i = 0; i < 150; i++) stars.push({ x: rand(), y: rand(), r: rand() * 1.5 + 0.4, p: rand() * 6.28, d: rand() });
  var meteors = [];
  function resize() {
    var r = host.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = r.width; H = r.height;
    canvas.width = Math.max(1, W * dpr); canvas.height = Math.max(1, H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize(); addEventListener('resize', resize);
  host.addEventListener('pointermove', function (e) {
    var r = host.getBoundingClientRect();
    mouse.tx = e.clientX - r.left; mouse.ty = e.clientY - r.top;
    if (mouse.x < -9000) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
  });
  host.addEventListener('pointerleave', function () { mouse.tx = -9999; mouse.ty = -9999; });
  new IntersectionObserver(function (es) {
    visible = es[0].isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  }).observe(host);
  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    var t = (now - t0) / 1000;
    mouse.x += (mouse.tx - mouse.x) * 0.07;
    mouse.y += (mouse.ty - mouse.y) * 0.07;
    ctx.clearRect(0, 0, W, H);
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, 'rgba(8,20,38,.85)'); sky.addColorStop(1, 'rgba(8,20,38,0)');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    var par = Math.min(scrollY * 0.08, 40);
    stars.forEach(function (st) {
      var sx = st.x * W + (mouse.x > -9000 ? (mouse.x - W / 2) * 0.02 * st.d : 0);
      var sy = st.y * H - par * st.d;
      var dx = sx - mouse.x, dy = sy - mouse.y, d = Math.hypot(dx, dy);
      if (d < 110 && d > 0.01) { sx += dx / d * (110 - d) * 0.35; sy += dy / d * (110 - d) * 0.35; }
      var tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 1.4 + st.p));
      ctx.beginPath(); ctx.fillStyle = 'rgba(190,225,255,' + (tw * (0.35 + st.d * 0.6)) + ')';
      ctx.arc(sx, sy, st.r, 0, 6.283); ctx.fill();
    });
    // Moon with halo, drifts against scroll.
    var mx = W * 0.94, my = H * 0.18 - par * 0.6;
    var halo = ctx.createRadialGradient(mx, my, 4, mx, my, 90);
    halo.addColorStop(0, 'rgba(220,240,255,.35)'); halo.addColorStop(1, 'rgba(220,240,255,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(mx, my, 90, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.fillStyle = '#e8f3ff'; ctx.arc(mx, my, 15, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.fillStyle = 'rgba(10,24,44,.92)'; ctx.arc(mx + 7, my - 4, 13, 0, 6.283); ctx.fill();
    // Radar sweep from bottom-left; aims at the cursor when present.
    var ox = 64, oy = H - 26, R = Math.max(W, H) * 0.75;
    var aim = mouse.x > -9000 ? Math.atan2(mouse.y - oy, mouse.x - ox) : -0.9 + Math.sin(t * 0.5) * 0.55;
    ctx.beginPath(); ctx.moveTo(ox, oy);
    ctx.arc(ox, oy, R, aim - 0.32, aim); ctx.closePath();
    ctx.fillStyle = 'rgba(52,211,153,.06)'; ctx.fill();
    ctx.beginPath(); ctx.strokeStyle = 'rgba(52,211,153,.5)'; ctx.lineWidth = 1.4;
    ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(aim) * R, oy + Math.sin(aim) * R); ctx.stroke();
    [0.3, 0.55, 0.8].forEach(function (s) {
      ctx.beginPath(); ctx.strokeStyle = 'rgba(52,211,153,.14)';
      ctx.arc(ox, oy, R * s, -1.65, 0.15); ctx.stroke();
    });
    if (rand() < 0.006 && meteors.length < 2)
      meteors.push({ x: rand() * W * 0.7 + W * 0.2, y: rand() * H * 0.3, v: 7 + rand() * 5, life: 1 });
    meteors = meteors.filter(function (m) { return m.life > 0; });
    meteors.forEach(function (m) {
      m.x -= m.v; m.y += m.v * 0.45; m.life -= 0.02;
      var g = ctx.createLinearGradient(m.x, m.y, m.x + 90, m.y - 40);
      g.addColorStop(0, 'rgba(255,255,255,' + (0.85 * m.life) + ')');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + 90, m.y - 40); ctx.stroke();
    });
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
})();
</script>
<script>
/* NightWatch reel layer: crosshair cursor with live coordinates, spotlight,
   scroll-velocity ticker, hero word rise, chain stagger, lane draw.
   Decorative only; recorded findings and filters are untouched. */
(function () {
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (reduced) return;

  var h1 = document.querySelector('.hero h1');
  if (h1) {
    var words = h1.textContent.trim().split(' ').filter(Boolean);
    h1.textContent = '';
    words.forEach(function (word, i) {
      var s = document.createElement('span');
      s.className = 'w'; s.textContent = word;
      s.style.transitionDelay = (i * 55) + 'ms';
      h1.appendChild(s);
      h1.appendChild(document.createTextNode(' '));
    });
    setTimeout(function () { h1.classList.add('w-in'); }, 60);
  }

  var hero = document.querySelector('.hero');
  var tickerTrack = null, tickerX = 0, tickerSpeed = 0.6, lastScrollY = scrollY, scrollVel = 0;
  if (hero) {
    var ticker = document.createElement('div');
    ticker.className = 'reel-ticker'; ticker.setAttribute('aria-hidden', 'true');
    tickerTrack = document.createElement('div');
    tickerTrack.className = 'reel-ticker-track';
    var phrase = [['Scan', 0], ['Fix', 1], ['Target tests', 0], ['Rescan', 1], ['Unsafe stays human', 0], ['Checkpoint resume', 1]];
    for (var rep = 0; rep < 4; rep++) phrase.forEach(function (item) {
      var span = document.createElement('span');
      if (item[1]) { var b = document.createElement('b'); b.textContent = item[0]; span.appendChild(b); }
      else span.textContent = item[0];
      tickerTrack.appendChild(span);
    });
    ticker.appendChild(tickerTrack);
    hero.after(ticker);
  }

  var chainSteps = document.querySelectorAll('.chain-step');
  var lanes = document.querySelectorAll('.lane-seg');
  lanes.forEach(function (seg) { seg.dataset.w = seg.style.width; seg.style.width = '0'; });
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        if (e.target.classList.contains('chain-step')) e.target.classList.add('step-in');
        e.target.querySelectorAll('.lane-seg').forEach(function (seg) { seg.style.width = seg.dataset.w; });
        io.unobserve(e.target);
      });
    }, { threshold: 0.25 });
    chainSteps.forEach(function (s, i) { s.style.transitionDelay = (i * 130) + 'ms'; io.observe(s); });
    document.querySelectorAll('.panel').forEach(function (p) { io.observe(p); });
  } else {
    chainSteps.forEach(function (s) { s.classList.add('step-in'); });
    lanes.forEach(function (seg) { seg.style.width = seg.dataset.w; });
  }

  var spot = document.createElement('div');
  spot.className = 'reel-spot'; spot.setAttribute('aria-hidden', 'true');
  document.body.appendChild(spot);

  var mx = innerWidth / 2, my = innerHeight / 3, cx = mx, cy = my, dx = mx, dy = my, seen = false;
  var cursor = null, dot = null, coords = null;
  if (fine) {
    cursor = document.createElement('div');
    cursor.className = 'reel-cursor'; cursor.setAttribute('aria-hidden', 'true');
    coords = document.createElement('span'); coords.className = 'reel-coords';
    cursor.appendChild(coords);
    dot = document.createElement('div');
    dot.className = 'reel-dot'; dot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cursor); document.body.appendChild(dot);
    addEventListener('pointermove', function (e) {
      mx = e.clientX; my = e.clientY;
      if (!seen) { seen = true; cx = dx = mx; cy = dy = my; document.body.classList.add('reel-on'); }
      var hot = e.target.closest && e.target.closest('a, button, select, input, .card, .counter');
      cursor.classList.toggle('is-hot', !!hot);
    }, { passive: true });
    document.querySelectorAll('.card').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
        card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
      });
    });
    var radar = document.querySelector('.radar-panel');
    if (radar) {
      radar.addEventListener('pointermove', function (e) {
        var r = radar.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        radar.style.transform = 'perspective(1000px) rotateX(' + ((0.5 - py) * 5).toFixed(2) +
          'deg) rotateY(' + ((px - 0.5) * 6).toFixed(2) + 'deg)';
      });
      radar.addEventListener('pointerleave', function () { radar.style.transform = ''; });
    }
  }

  function frame() {
    scrollVel += ((scrollY - lastScrollY) - scrollVel) * 0.12;
    lastScrollY = scrollY;
    if (tickerTrack) {
      var boost = Math.min(6, Math.abs(scrollVel) * 0.22);
      tickerX -= tickerSpeed + boost;
      var half = tickerTrack.scrollWidth / 2;
      if (half > 0 && -tickerX >= half) tickerX += half;
      tickerTrack.style.transform = 'translateX(' + tickerX.toFixed(1) + 'px)';
    }
    if (seen) {
      cx += (mx - cx) * 0.16; cy += (my - cy) * 0.16;
      dx += (mx - dx) * 0.45; dy += (my - dy) * 0.45;
      if (cursor) {
        cursor.style.transform = 'translate(' + cx + 'px,' + cy + 'px) rotate(' + (performance.now() / 28 % 360) + 'deg)';
        coords.style.transform = 'rotate(' + (-(performance.now() / 28 % 360)) + 'deg)';
        coords.textContent = 'X ' + String(Math.round(mx)).padStart(4, '0') + '  Y ' + String(Math.round(my)).padStart(4, '0');
      }
      if (dot) dot.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      spot.style.setProperty('--rx', mx + 'px');
      spot.style.setProperty('--ry', my + 'px');
    }
    if (!document.hidden) requestAnimationFrame(frame);
    else setTimeout(function () { requestAnimationFrame(frame); }, 400);
  }
  requestAnimationFrame(frame);
})();
</script>
</body>
</html>`;
  return applyCspHashes(html);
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
