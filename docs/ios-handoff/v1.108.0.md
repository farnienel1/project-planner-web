# iOS follow-on — rulebook 1.108.0

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.107.0 → 1.108.0
Packed hash: 5d3667ab9ac67b5729c253ce8f27bfdb751215bf915fef9d743ccc4ae413d4fe
Rulebook sha256: 874aa21c568652a501d4db1645e1f7da364d3944a9a2ed26c567312558aa22ac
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
Exports added: variationNumberChangeSequence
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/recordsDocuments.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals 5d3667ab9ac67b5729c253ce8f27bfdb751215bf915fef9d743ccc4ae413d4fe
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 874aa21c568652a501d4db1645e1f7da364d3944a9a2ed26c567312558aa22ac)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.108.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.108.0

- **A changed variation number takes its place in the tracker** (§22; bug of 7 Dec in 1.107.0, session-lead choice, owner to confirm). New `variationNumberChangeSequence({ variations, variationId, number, tracker })` → the changed variation's new `sequence` or null; `variationNumberChangeWriteFields` now takes `variations` (every stored variation of the job, removed included), `tracker` (`{ prefix, padding }`) and optional `variationId`, and writes `sequence` with the number when the variation must move. Only the changed variation is written; Submitted / Closed variations never. Before, a number that broke the order (VO-003 → VO-011 above open VO-004, VO-005) showed at once as a pending renumber that the next drag saved, undoing the change. `variationRenumberPlan` is unchanged. Rules only; no Firebase rules deploy, no `minimumIosBuild`.

## iOS work for 1.108.0

Mirror sync (`scripts/sync-rulebook-from-web.sh`), then pass the job's variations to the number-change write (rulebook §22, 1.108.0). Bug fixed: after Change number broke the number order (VO-003 → VO-011 above open VO-004, VO-005) the tracker showed a pending renumber at once and the next drag or ↑↓ saved it, undoing the change. From 1.108.0 the change also moves the variation to the place its new number belongs.

Rulebook functions (call through `CanonicalBusinessEngine`; thin Swift wrappers only):

- `variationNumberChangeWriteFields({ stored, variationId, variations, tracker, number, at, byUid, platform: "ios" })` → `{ set, clearStaleLockFirst }` or null.
  - NEW `variations`: every STORED variation of the job, removed included — the same rows (and fields) the transaction already passes to `variationNumberChangeChoice`: `id`, `voNumber`, `status`, `isDeleted`, `voNumberLocked`, `sequence`, `numberHistory`, `statusHistory`, `submittedAt`, `closedAt`. Use the copies read INSIDE the transaction.
  - NEW `tracker`: `{ prefix, padding }` (from the tracker read in the transaction; `store.tracker` for the preview).
  - NEW optional `variationId`: the document id (pass it; the stored data may lack `id`).
  - `set` may now contain `sequence` (an Int). Write `set` as it comes — `transaction.updateData(set)` — with `at` replaced by the server timestamp as today. Do not drop `sequence`.
- `variationNumberChangeSequence({ variations, variationId, number, tracker })` → Int or nil: the same place on its own (only if a screen wants to preview it; the write already includes it).

Where:

- `Project Planner/Core/FirebaseBackend+Variations.swift` `changeVariationNumber`: pass `variations`, `tracker`, `variationId` to the write in the transaction; after it, the `settings/variationItem_{id}` copy and settings-log entry take the SAME `set` (including `sequence`) — call the wrapper with the same `variations` and the item copy as `stored`, or copy `voNumber` / `sequence` / `numberHistory` from the transaction's set.
- `Project Planner/Views/Variations/VariationTrackerView.swift`: nothing new; after the write the row shows in its new place from the listener (order from `variationTrackerOrder`).

Tests (`ProjectPlannerTests`): the wrapper returns `sequence` 3 for VO-003 → VO-011 among open VO-004 (2), VO-005 (3) with places 1–3, and the plan over the result has no `changed` row; no `sequence` on a job with no stored places.

Firebase: no new fields (`sequence` exists). No rules deploy (the current rules accept `sequence` in the same update for admins and the job's manager). `minimumIosBuild` unchanged.

## New rulebook sections

- 22. Variations: numbers, line items, totals, export and the tracker (1.22.0, 1.52.0, 1.107.0, 1.108.0)
- 1.108.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
