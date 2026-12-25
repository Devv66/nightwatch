# NightWatch

A dependency and docs drift night crew for the WeMakeDevs Night Shift hackathon.
Built with Tirion. Runs on Omega.

Demo video: https://youtu.be/9RJz0XyKhfA
Night-operations dashboard: `dashboard.html` (single self-contained file, open
it in a browser; no server or sign-up needed).
SonarQube Cloud: https://sonarcloud.io/summary/overall?id=Devv66_nightwatch&branch=main
(the live gate status is whatever that page shows at the time you open it;
no gate result is claimed in this README).

NightWatch watches a target repository while the team sleeps and finds two kinds
of rot: npm dependencies that no longer match their ranges (and that npm reports
as outdated), and README/docs that have drifted away from the code (commands that
do not exist, broken relative links). A fixer agent takes safe findings one at a
time, hands the fix to Tirion via `tirion --prompt`, and only marks a finding fixed
after the target repo's tests pass and a rescan no longer detects it. Everything is checkpointed to disk so a restarted
process picks up where it left off instead of redoing finished work.

## Setup

1. Install dependencies:
   ```
   npm install
   ```
   The Omega packages are `@future-agi/omega-core`, `@future-agi/omega-sdk`, and
   `@future-agi/omega-memory` (v1.9.0, ESM only). The cookbook examples inside
   github.com/future-agi/omega import `@omega/core`; the published names are the
   `@future-agi/omega-*` packages. NightWatch imports from the published packages.

2. (Optional) Create a local env file:
   ```
   cp .env.example .env
   ```

3. Make sure `tirion` is on your PATH (or `npm install -g tirion`). If Tirion is
   not available, the fixer records that honestly and safe findings stay open
   with a "needs attention" report entry.

### Tirion home directory

Tirion refuses to keep its workspace registry under a home directory that
other accounts can write to. On shared machines, point `TIRION_HOME` at a
private directory outside the shared home (for example
`TIRION_HOME=/tmp/nightwatch-home/.tirion`) and copy the Tirion user settings
there first. NightWatch passes `TIRION_HOME` through to the Tirion child
process when it is set. The 6-hour run on 2026-12-23 used this private
`TIRION_HOME` route; the shared home directory permissions were not changed.

## How to run

Short run (useful for testing):

```
npm run night -- --target ./sample-target --minutes 2
```

Long run (unattended, repeats scan/fix cycles and sleeps between them):

```
npm run night -- --target <path> --hours 6 --interval-minutes 30
```

A single scan/fix cycle can be run directly via the CLI; the default target is
`./sample-target`.

### Pull-the-plug test

Checkpoint state lives in `state/checkpoint.json` and every step is appended to
`runs/steps.jsonl` (JSON lines) and `runs/nightwatch.log` (human readable). A
restarted run loads the checkpoint and skips findings already marked fixed,
failed, or needs-attention, so finished work is not redone. After each cycle a
`runs/morning-report.md` and a self-contained `runs/morning-report.html`
night-operations console are written.

## Architecture

- **Scanner** (`src/scanner.js`): deterministic checks, no LLM guessing for
  detection. It compares `package.json` ranges with lockfile/installed versions
  and, when the network allows, runs `npm outdated --json` (gracefully degrading
  offline). It parses `README.md` for `npm run <script>` references and compares
  them to `package.json` scripts, and scans all Markdown files for broken
  relative links. Each finding has an id, severity, file, evidence text, and a
  `safe`/`unsafe` fix classification.
- **Fixer** (`src/fixer.js`): takes safe findings one at a time, runs Tirion
  with `tirion --prompt` (see cookbook 52, `examples/cookbook/52-supervise-cli-subagents`),
  then runs the target repo's `npm test` and rescans the target. A finding is
  only marked fixed when the tests pass and the rescan no longer detects it. Failed or unsafe findings stay open and go into the morning report
  as needs attention. Nothing is silently merged or hidden. If Tirion is not
  available, that is recorded in the log and reported.
- **Agents/workflow** (`src/agents.js`): uses `@future-agi/omega-core`'s
  `AgentWorkflowRunner`, `defineWorkflow`, `tool`, `toolStep`, `agentStep`. The
  scanner agent, fixer agent, and reporter agent run as steps with tools wired
  to the deterministic scanners/fixer.
- **Checkpoint/logger** (`src/checkpoint.js`, `src/logger.js`): JSON checkpoint
  plus JSON-lines and plain-text logs under `runs/`.
- **Reporter** (`src/reporter.js`): writes `runs/morning-report.md` and a
  self-contained HTML night-operations console (`runs/morning-report.html`):
  dark console theme with an animated drift-radar (one blip per finding,
  coloured by status), live clock, animated summary counters, severity lanes,
  the scan → fix → target-tests → rescan verification chain, filterable and
  searchable finding cards, and a checkpoint-resume proof panel read from the
  checkpoint state. It is a single file with inline CSS/JS/SVG only — no
  external assets, fonts, or trackers — guarded by a restrictive
  Content-Security-Policy meta tag, with every state value HTML-escaped,
  reduced-motion and print stylesheets, and a responsive layout. No emojis.

## Tools used

Tirion was the main build tool for NightWatch and is also called by the fixer
agent at runtime. Omega runs the agent workflow. Muse assisted with security
review/hardening, registration/profile work and submission preparation. Fixes
are only marked complete after the target tests pass and a rescan no longer
detects the finding; unsafe findings stay open in the morning report.

## Limitations

- Detection of outdated dependencies is range-based and lockfile-based; it does
  not know about transitive dependencies outside the direct `package.json`.
- README command detection covers `npm run <script>` and a small subset of common
  phrasings; other documentation styles may be missed.
- Link checking is relative-path and file existence only; it does not fetch
  remote URLs or validate anchors/fragments.
- The fixer relies on Tirion and on the target repo's `npm test` passing. It does
  not fix unsafe findings automatically, and a passing test suite does not prove
  the fix is semantically correct.
- The Omega workflow is the orchestration layer; when Tirion is unavailable, the
  pipeline still completes and reports honestly rather than blocking.
- SonarQube exclusions cover generated/sample artifacts; quality gate assumes
  sonar-scanner is run with this project's properties.

## 23 Dec 2026 run (evidence in `runs/`)

The submitted run started 2026-12-23 06:02 PKT (01:02 UTC) and its last
logged cycle completed 12:11 PKT (07:11 UTC), a span of 6 hours 9 minutes
with 14 `night-cycle-complete` events in `runs/steps.jsonl` (the cycle counter
resets on each host restart, so the log shows cycle numbers 1-2 repeating;
the 14 is the count of completed-cycle events, not 14 distinct numbered cycles). The host restarted several
times during the run; each time NightWatch resumed from
`state/checkpoint.json` and skipped findings already fixed instead of
redoing them. We do not claim an uninterrupted run: the checkpoint resume
is itself the pull-the-plug evidence. Result in `runs/morning-report.md`:
3 findings, 2 fixed and verified by target tests plus a rescan, 0 failed,
1 unsafe finding (`readme-missing-script-dev`) left open for a human.
The three findings were seeded drift in the bundled `sample-target/` fixture,
not rot found in a production repository; the run proves the scan, fix,
target-test, rescan and checkpoint-resume loop, not real-world coverage.
`runs/morning-report.md`/`.html` were regenerated from the checkpoint on
2026-12-24 for the dashboard rebuild; the underlying findings and the
2026-12-23 timestamps in `runs/steps.jsonl` are unchanged.

## Tests

```
npm test
```

22 tests (scanner, checkpoint, checkpoint-resume, reporter, security
hardening, integration). The suite sets `NIGHTWATCH_OFFLINE=1` internally so
it skips the npm registry call and stays fast and deterministic; lockfile and
range detection still run. A normal night run does not set that variable and
uses `npm outdated` when the network allows.

## Project note

Tirion built this project; Omega runs the agents.
