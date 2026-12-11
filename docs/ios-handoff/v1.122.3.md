# iOS follow-on — rulebook 1.122.3

Generated 2026-12-11 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.122.2 → 1.122.3
Packed hash: 6d871d9fbe7663870ff0e2e7ae832007d03b07f1b83f3001e1c29702cadb68be
Rulebook sha256: e898032307d4ac1fc328979a936414238118551c2e2c92d6a8b08984e307a51c
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d2f14f5136c267ef9b435c26a45578a4b5a508415779d1c8358b9c94b09ece17
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md
Done when:
- [ ] Packed hash in iOS equals 6d871d9fbe7663870ff0e2e7ae832007d03b07f1b83f3001e1c29702cadb68be
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e898032307d4ac1fc328979a936414238118551c2e2c92d6a8b08984e307a51c)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.122.3)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.122.3

- **Who gets Book labour, written down** (§5, §6; owner 11 Dec: "ensure this is clear in the rulebook"). Wording only: the Book labour buttons on Daily Overview and Warnings follow `canScheduleOperatives` — every admin and manager, never an operative — as both apps already do since #549 (owner decision 8 Dec). §6 now also says how a person's one user type is read (`permissionLevelOf`). No function, stored field, Firestore or Storage rule changes; no Firebase deploy; no `minimumIosBuild`.

## New rulebook sections

- 1.122.3 — 2026-12-11

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
