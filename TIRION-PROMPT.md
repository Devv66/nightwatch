Create a new Node.js project in this folder for an Omega agent team, for the WeMakeDevs Night Shift hackathon (build with Tirion, run on Omega). The project is called NightWatch: a dependency and docs drift night crew.

Install @future-agi/omega-core, @future-agi/omega-sdk and @future-agi/omega-memory from npm (never install anything from the @omega scope). Use github.com/future-agi/omega as the reference, especially examples/cookbook/39-crash-safe-workflow, examples/cookbook/41-nightly-scheduled-agent and examples/cookbook/52-supervise-cli-subagents. Note the cookbook imports @omega/core inside their repo; the published package names are @future-agi/omega-core etc. Check what the published packages actually export before writing imports, and adapt.

Build two agents that work together on this chore: small teams let npm dependencies rot and README/docs drift away from the code, and nobody checks overnight.

1. Scanner agent: deterministic checks on a target repo folder, no LLM guessing for detection:
   - outdated npm dependencies (compare package.json ranges with installed/lockfile versions and, when network allows, npm outdated --json; degrade gracefully offline)
   - README commands that do not exist in package.json scripts (for example README says npm run dev but there is no dev script)
   - broken relative links in markdown files
   Each finding has an id, severity, file, evidence text, and a safe/unsafe fix classification.

2. Fixer agent: takes safe findings one at a time and hands the fix to Tirion as a worker command (tirion --prompt, see cookbook 52), then verifies by running the target repo tests. Only mark a finding fixed when tests pass. Failed or unsafe findings stay open and go into the morning report as needs-attention. Never silently merge or hide a failure. If tirion is not available, record that honestly in the log and report.

Requirements:
- Save progress to disk after every step (checkpoint state file plus Omega memory where it fits) so a restarted process picks up from its last saved step and does not redo finished work. This is the pull-the-plug test.
- Write a timestamped log of every step to a runs/ folder (JSON lines plus a human readable log).
- A long-run mode: `npm run night -- --target <path> --hours 6 --interval-minutes 30` that repeats scan/fix cycles unattended, sleeping between cycles, logging timestamps, and writes a morning report at the end. Also support short runs for testing (--minutes).
- Morning report: runs/morning-report.md plus a plain professional HTML page (white/grey, black text, one accent colour, no emojis, no gradients) listing what was found, fixed, failed and needs attention, honest about what went wrong.
- Include sample-target/: a small sample app with seeded drift (an outdated dependency range, a README command with no matching script, a broken relative markdown link, and a passing test suite) so the demo works on a real folder.
- Tests with node:test: scanner checks, checkpoint resume without redoing finished work, report generation. `npm test` must pass.
- README with setup steps, how to run, architecture, honest limitations, and a note that Tirion built the project and Omega runs the agents. Add .env.example. Add sonar-project.properties for SonarQube Cloud.
- Keep the code clean so SonarQube quality gate passes: no unused variables, no duplicated blocks, handle errors, no hardcoded secrets.
- Plan first, then build, and keep the SonarQube checks passing. Commit your work with git as you go (git user is already configured). Do not push anywhere.
