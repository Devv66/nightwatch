# NightWatch

A dependency and docs drift night crew for the WeMakeDevs Night Shift hackathon.
Built with Tirion. Runs on Omega.

NightWatch watches a target repository while the team sleeps and finds two kinds
of rot: npm dependencies that no longer match their ranges (and that npm reports
as outdated), and README/docs that have drifted away from the code (commands that
do not exist, broken relative links). A fixer agent takes safe findings one at a
time, hands the fix to Tirion via `tirion --prompt`, and only marks a finding fixed
when the target repo's tests pass. Everything is checkpointed to disk so a restarted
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
`runs/morning-report.md` and a plain `runs/morning-report.html` page are written.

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
  then runs the target repo's `npm test`. A finding is only marked fixed when
  tests pass. Failed or unsafe findings stay open and go into the morning report
  as needs attention. Nothing is silently merged or hidden. If Tirion is not
  available, that is recorded in the log and reported.
- **Agents/workflow** (`src/agents.js`): uses `@future-agi/omega-core`'s
  `AgentWorkflowRunner`, `defineWorkflow`, `tool`, `toolStep`, `agentStep`. The
  scanner agent, fixer agent, and reporter agent run as steps with tools wired
  to the deterministic scanners/fixer.
- **Checkpoint/logger** (`src/checkpoint.js`, `src/logger.js`): JSON checkpoint
  plus JSON-lines and plain-text logs under `runs/`.
- **Reporter** (`src/reporter.js`): writes `runs/morning-report.md` and a plain
  HTML page (white/grey, black text, one accent colour, no emojis, no gradients).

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

## Project note

Tirion built this project; Omega runs the agents.
