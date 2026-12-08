# iOS follow-on — rulebook 1.118.1

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.118.0 → 1.118.1
Packed hash: f52125f7fbd2062c57706fe47d17f2fe4379b4227374a24cc522ab7734502b89
Rulebook sha256: f3c4d95a2378443e06169d4f3d6965144dffb4de70250a8cac6262ff6b6836f0
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 713114761ecf204c48aba9480e004c0e725c00286dc2c9818f2574d36c98cf92
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPerson.ts, lib/canonical/canonical.test.ts, lib/canonical/formerPeople.ts, lib/canonical/index.ts, lib/canonical/scheduleSources.ts, lib/canonical/warningRows.ts
Done when:
- [ ] Packed hash in iOS equals f52125f7fbd2062c57706fe47d17f2fe4379b4227374a24cc522ab7734502b89
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 f3c4d95a2378443e06169d4f3d6965144dffb4de70250a8cac6262ff6b6836f0)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.118.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.118.1

- **Merge only**: brings 1.117.0–1.117.1 (#538, faster person lookup) into the 1.118 branch; no rule change of its own. The commit hook refuses a merge that changes rulebook files without a version bump.

## New rulebook sections

- 1.118.1 — 2026-12-08
- 1.117.1 — 2026-12-08
- 1.117.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
