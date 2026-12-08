# iOS follow-on — rulebook 1.120.2

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.119.1 → 1.120.2
Packed hash: 7570169310d9820a78053b29833d4ec48a1ff0f554e54e45392747e953c498c7
Rulebook sha256: 34700438bbe68c157c155d34638c134a35c9bf66f24dab4f03bb701f296926cd
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 359a064f5f35aa72511aa19305ba4b31f67e004bc080d566ac0996783ca4c059
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: dailyOverviewRowSubtitle
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/daily-overview-day-samples.json, lib/canonical/dailyOverview.ts, lib/canonical/dailyOverviewPeople.ts, lib/canonical/engine.ts, lib/canonical/index.ts, lib/canonical/leaveCoverage.ts, lib/canonical/warningRows.ts
Done when:
- [ ] Packed hash in iOS equals 7570169310d9820a78053b29833d4ec48a1ff0f554e54e45392747e953c498c7
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 34700438bbe68c157c155d34638c134a35c9bf66f24dab4f03bb701f296926cd)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.120.2)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.120.2

- **1.119.1 (P17, #550, merged to main) taken into the 1.120.x line.** No rule change beyond 1.119.1 and 1.120.1: the packed script has both `navigationPages` (§35) and the 1.120 Daily Overview rules, and the contract keeps both `navigationPages` and `ruleCalls`. A patch because the pre-commit check compares with this branch, which did not have 1.119.x.

## iOS work for 1.120.2

1.119.1 (P17, navigationPages) merged into the 1.120.x line. Nothing new to build on iOS: take the P17 hand-off (v1.119.0 / v1.119.1) and the 1.120.0 / 1.120.1 notes as they are. The contract has both `navigationPages` and `ruleCalls`.

## New rulebook sections

- 1.120.2 — 2026-12-08
- 1.120.1 — 2026-12-08
- 1.120.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
