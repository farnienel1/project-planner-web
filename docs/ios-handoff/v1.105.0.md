# iOS follow-on — rulebook 1.105.0

Generated 2026-12-06 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.105.0 → 1.105.0
Packed hash: 033d1c15847a16f09929f2bb53d4ded983ad1f7c0d369ed223feceb09cacc93d
Rulebook sha256: cb94772328153229e599bee41da95a9433c5be4f6cf320a9e096a19911e5a8e6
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
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals 033d1c15847a16f09929f2bb53d4ded983ad1f7c0d369ed223feceb09cacc93d
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 cb94772328153229e599bee41da95a9433c5be4f6cf320a9e096a19911e5a8e6)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.105.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.105.0

- **VO tracker wording in the rulebook** (§22; launch checklist 1.137, follow-up of iOS #273, owner answers 23 Nov). New words-only exports: `variationPinnedMoveText(row, { mayReopen })` (moved from web `lib/variations/variationTrackerDrag.ts`, now with the reopen help), `variationReopenedMessage`, `variationRenumberSavedMessage`, `variationRenumberFailedMessage`, `VARIATION_REOPEN_TO_MOVE_TEXT`, `VARIATION_REOPEN_ASK_TEXT`, `VARIATION_REOPEN_BUTTON_LABEL`, `VARIATION_UNLOCK_ORDER_BUTTON_LABEL`, `VARIATION_ORDER_UNLOCKED_MESSAGE`, `VARIATION_ORDER_SAVED_NO_CHANGE_MESSAGE`, `VARIATION_RENUMBER_COPIES_FAILED_TEXT`. Web's tracker now also offers **Reopen** on a pinned row (as iOS). No rule, write, permission or Firebase change.

## iOS work for 1.105.0

Mirror sync, then swap the VO tracker's own strings for the rulebook's (words only; nothing about who may do what changes):

- `Core/Rulebook+Variations.swift` `variationPinnedMoveText(voNumber:status:)`: call the packed `variationPinnedMoveText(row, { mayReopen })` through `CanonicalBusinessEngine` and delete the Swift-built string.
- `Views/Variations/VariationTrackerView.swift`: the two reopen help lines (`VARIATION_REOPEN_TO_MOVE_TEXT` / `VARIATION_REOPEN_ASK_TEXT`, via `mayReopen` = the status control's rule), `Reopen` (`VARIATION_REOPEN_BUTTON_LABEL`), `{VO} is open again…` (`variationReopenedMessage`), `Unlock order` (`VARIATION_UNLOCK_ORDER_BUTTON_LABEL`), `Order unlocked…` (`VARIATION_ORDER_UNLOCKED_MESSAGE`), `Order saved. No numbers changed.` / `Saved: …` / the older-iPhone copy line (`variationRenumberSavedMessage(changed, copiesFailed)`), `Nothing was renumbered: …` (`variationRenumberFailedMessage`).
- Two wording changes iOS picks up by calling the rulebook: the reopen help for people who may not change the status now reads "An admin or a manager can reopen it." (who may change a status, not only the job's managers), and the older-iPhone copy line also follows "Order saved. No numbers changed." when a save of positions only had a copy fail.
- Reopen: offer it only while the tracker can be dragged, and read the variation by id when it is pressed (as `reopen(_:)` already does).
- iOS-only lines with no web counterpart stay in Swift (`Drag an open variation…`, `Admins and this job's managers…`, `This order is not saved yet.`, `Save order` / `Undo`).
- Add a test that the tracker's pinned text, reopen and save messages equal the packed function results.

No Firebase field changes; `minimumIosBuild` unchanged.


## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
