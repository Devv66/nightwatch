# NightWatch Morning Report
Generated: 2026-12-24T16:49:18.964Z
Target: ./sample-target

## Summary
- Findings found: 3
- Fixed: 2
- Failed: 0
- Needs attention: 0
- Still open: 1

## Findings
### dep-outdated-lodash
- Severity: medium
- File: package.json
- Evidence: package.json declares lodash@^4.17.20; lockfile shows installed 3.10.1; installed 3.10.1 does not satisfy ^4.17.20
- Fix classification: safe
- Status: fixed

### link-broken-README.md-./nonexistent.md
- Severity: low
- File: README.md
- Evidence: broken relative link [missing page](./nonexistent.md)
- Fix classification: safe
- Status: fixed

### readme-missing-script-dev
- Severity: medium
- File: README.md
- Evidence: README references `npm run dev` but package.json has no `dev` script
- Fix classification: unsafe
- Status: open

---
NightWatch built with Tirion; agents run on Omega.