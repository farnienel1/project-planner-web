# iOS follow-on — rulebook 1.173.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.172.0 → 1.173.0
Packed hash: 30c489078556e3896468b53f830767fdc8de3479e00a5cfdcf8923ca800e7781
Rulebook sha256: 8c5b0487f0978098e1b85b68067aedb2918e42b5e22a7ef7945883fd52fe3375
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 7481f02389cf7da18948df4a3376bea99cca48d199f44225de3ba0f7a5e87581
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/cross-platform-contract.json, lib/canonical/timesheetEntryRows.samples.ts, lib/canonical/timesheetReviewerUndo.ts, lib/canonical/timesheetSavePlan.ts, lib/canonical/timesheetUndoDecision.test.ts
Done when:
- [ ] Packed hash in iOS equals 30c489078556e3896468b53f830767fdc8de3479e00a5cfdcf8923ca800e7781
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 8c5b0487f0978098e1b85b68067aedb2918e42b5e22a7ef7945883fd52fe3375)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.173.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.173.0

- **Cancel changes puts back what the sheet paid** (P785, §8): `timesheetReviewerUndoPlan` also answers `entries`, the decisions kept on the entries themselves, and `timesheetReviewerReviewRecord` keeps them (`beforeEntry`). Before, a £12.50 expense that was signed off, declined in Make changes and put back with Cancel changes still paid £0, and one cut to £5 still paid £5, on every app. The same for an entry stored without an id, and for an older sheet without reviews. Changes made before this version are put back right too when the decision they replaced is known.
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.173.0

One pay fault. No screen, button or step changes on the iPhone.

1. **Cancel changes** (P785): `Rulebook+TimesheetReviewerUndo.swift`. `RulebookTimesheetReviewerUndoPlan` also reads `entries` (`list`, `index`, `id`, `set.managerDecision`, `set.managerRevisedAmount`). In `undoReviews`, for each `list` named there, take the stored list from `rawSheet` (native values, so Timestamps stay Timestamps), replace only `managerDecision` and `managerRevisedAmount` on the entry at `index` (`NSNull` for null), and put the whole list in the same `transaction.updateData`. `reviews.remove` may name the whole `extraEntryReviews` (no dot): `fieldPath` already handles it. Pass `sheetDocId` to `timesheetReviewerReviewRecord` (the sheet's document id); its answer is stored as it is.
2. Tests: approve, sign off, Make changes, decline (and cut to a lower amount), Cancel changes: the total is the signed-off one; a record without `beforeEntry` too. The new samples of both functions are in the contract.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.173.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
