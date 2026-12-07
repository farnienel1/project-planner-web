# iOS follow-on — rulebook 1.107.0

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.106.0 → 1.107.0
Packed hash: 1f00f7fd7c43d3da165eb642493f0a9b58728f1e08d4b797c33c83b03fb81e4e
Rulebook sha256: e9e1ff4ea35bac491e70f63d1294876ff6ee44673f6c5ec1bbcaf6bf763aa127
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
Exports added: VARIATION_NUMBER_CHANGE_BLANK_MESSAGE, VARIATION_NUMBER_CHANGE_BUTTON_LABEL, VARIATION_NUMBER_CHANGE_NOT_ALLOWED_MESSAGE, VARIATION_NUMBER_CHANGE_NOT_FOUND_MESSAGE, VARIATION_NUMBER_CHANGE_PINNED_MESSAGE, VARIATION_NUMBER_CHANGE_UNCHANGED_MESSAGE, VARIATION_NUMBER_HELP_TEXT, VARIATION_NUMBER_MAX, VARIATION_NUMBER_REUSE_CONFIRM_BUTTON_LABEL, VARIATION_REMOVE_NUMBER_TEXT, VARIATION_TRACKER_NUMBER_NOTE, normalizeVariationNumberInput, variationNumberChangeChoice, variationNumberChangeTrackerWriteFields, variationNumberChangeWriteFields, variationNumberFormatMessage, variationNumberKey, variationNumberRetiredMessage, variationNumberReuseRemovedConfirm, variationNumberReuseRenumberedConfirm, variationNumberTakenMessage, variationRemoveConfirmText, variationWasEverSent
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/recordsDocuments.ts, lib/canonical/variationNumbers.ts, lib/canonical/variations.test.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals 1f00f7fd7c43d3da165eb642493f0a9b58728f1e08d4b797c33c83b03fb81e4e
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e9e1ff4ea35bac491e70f63d1294876ff6ee44673f6c5ec1bbcaf6bf763aa127)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.107.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.107.0

- **Change the number of an open variation** (§22; owner decision 7 Dec "Build it now", supersedes the 15 Nov "a removed number is retired, never reused" rule for open variations). New `variationNumberChangeChoice({ typed, variationId, variations, tracker, role, managesJob })` → `{ ok, number, needsConfirm }` / `{ ok: false, message }` and `variationNumberChangeWriteFields({ stored, number, at, byUid, platform })` → `{ set, clearStaleLockFirst }`; helpers `normalizeVariationNumberInput`, `variationNumberKey`, `VARIATION_NUMBER_MAX`, `variationWasEverSent`, the messages `VARIATION_NUMBER_CHANGE_*_MESSAGE`, `variationNumberFormatMessage`, `variationNumberRetiredMessage`, `variationNumberTakenMessage`, the questions `variationNumberReuseRemovedConfirm`, `variationNumberReuseRenumberedConfirm`, and the labels `VARIATION_NUMBER_CHANGE_BUTTON_LABEL`, `VARIATION_NUMBER_REUSE_CONFIRM_BUTTON_LABEL`. Refused: another live variation's number, any number a variation sent to the client holds or held, a Submitted / Closed variation, a locked order, blank or a wrong format. A removed (or renumbered-away) number of a variation never sent may be reused after a question. `variationRenumberPlan` keeps such a reused number on its open variation and never hands a number that was on a variation sent to the client to another one (an ever-sent, reopened variation keeps its own number when dragged). New `variationNumberChangeTrackerWriteFields` (the tracker write that serialises every change, always) and the screen wording `VARIATION_REMOVE_NUMBER_TEXT`, `variationRemoveConfirmText`, `VARIATION_TRACKER_NUMBER_NOTE`, `VARIATION_NUMBER_HELP_TEXT`; web's tracker save now passes `statusHistory` / `submittedAt` / `closedAt` to the plan (`lib/variations/variationStorage.ts`). `nextVariationNumber` and the new-variation check (`variationNumberTaken`) are unchanged. Rules only; no screen yet.

## iOS work for 1.107.0

Mirror sync (`scripts/sync-rulebook-from-web.sh`), then add **Change number** for an Open variation in the VO tracker (owner decision 7 Dec "Build it now"; rulebook §22, 1.107.0). Web's tracker gets the same action in its own PR; nothing in this release changes a screen.

Rulebook functions (call through `CanonicalBusinessEngine`; add thin Swift wrappers in `CanonicalBusinessEngine.swift` / `Core/Rulebook+Variations.swift`, no Swift rule):

- `variationNumberChangeChoice({ typed, variationId, variations, tracker, role, managesJob })` → `{ ok: true, number, needsConfirm: string | null }` or `{ ok: false, message }`.
  - `variations`: every STORED variation of the job, removed included, with `id`, `voNumber`, `status`, `isDeleted`, `voNumberLocked`, `sequence`, `numberHistory` (`[{ from, to }]`), `statusHistory` (`[{ status }]`), `submittedAt`, `closedAt` (ms or nil). `statusHistory` / `submittedAt` / `closedAt` decide whether a variation was ever sent to the client (`variationWasEverSent`) — pass them, or a removed-after-submit number could be offered for reuse.
  - **The same fields go to `variationRenumberPlan`** (the drag preview and `runVariationOrderTransaction`): from 1.107.0 the plan never hands a number that was on a sent variation to another one, and a reopened (once submitted) variation keeps its own number when dragged. Today's Swift row mapping for the plan must add `statusHistory`, `submittedAt`, `closedAt` for every variation, removed ones included.
  - `tracker`: `{ prefix, padding, orderLocked }` from `store.tracker`.
  - `role`: the same role object `canRenumberVariations` gets today; `managesJob`: the job-manager flag `userStore.canRenumberVariations(on:)` already uses.
  - Show `message` as the error. When `needsConfirm` is set, ask with that text, buttons `VARIATION_NUMBER_REUSE_CONFIRM_BUTTON_LABEL` ("Use it again") and Cancel; write only after Use it again.
- `variationNumberChangeWriteFields({ stored, number, at, byUid, platform: "ios" })` → `{ set, clearStaleLockFirst }` or null. `set` = `voNumber`, `numberHistory` (stored + one `{ from, to, at, byUid }`), `updatedAt`, `updatedByUid`, `updatedBy`, `updatedFrom`. Replace `at` with the server/Firestore timestamp the way `applyVariationOrder` does for `variationRenumberWriteFields`. No `sequence` is written.
- Labels: `VARIATION_NUMBER_CHANGE_BUTTON_LABEL` ("Change number").

Where (`Project Planner/Views/Variations/VariationTrackerView.swift`):

- In `trackerRow(_:row:)`, on the `movable` branch only (Open, `canDrag`: `canReorder`, tracker on, `!store.tracker.orderLocked`, not busy, online): add a "Change number" action — a `.contextMenu` item plus `.accessibilityAction(named: "Change number")` next to Move up / Move down. Pinned rows (`isPinned`) keep `showPinned`; no Change number there.
- It opens a small sheet / alert with a text field pre-filled with the current number. On Save call `variationNumberChangeChoice` with `store.variations` (all, removed included) for an instant answer, then the store write below. Disable while `order != nil` (an unsaved drag) or `busy`.
- On success show `variationRenumberSavedMessage([{ from, to }], copiesFailed)` (the 1.105.0 save wording), same banner as a drag save.

Write (`Project Planner/Core/FirebaseBackend+Variations.swift`, next to `applyVariationOrder`): a new `changeVariationNumber(variationId:typed:confirmedReuse:parentId:organizationId:)`:

1. Read the job's variations; if the stored copy has `voNumberLocked == true` (`clearStaleLockFirst`), run `runVariationStaleLockClear` first (the rules read the stored lock).
2. One transaction, always: read the tracker document and every `variations/{id}` of the job, re-run `variationNumberChangeChoice` on the stored copies (refuse on `ok: false`; an `ok` with `needsConfirm` is allowed only when the user already confirmed), then `transaction.updateData(variationNumberChangeWriteFields(...).set)` AND the tracker write `variationNumberChangeTrackerWriteFields(storedTracker or nil, { parentId, parentType, actorUid, at })` → `{ set, remove, create }` — `create` true: `transaction.setData(set)`; else `updateData(set + remove as FieldValue.delete())`. Always writing the tracker makes two changes (or a change and a drag) on one job serialise; the later one re-reads and is refused if it now clashes.
3. After the transaction, update the `settings/variationItem_{id}` copy and the settings-log entry with the same fields (as `applyVariationOrder` does); report a failed copy with `VARIATION_RENUMBER_COPIES_FAILED_TEXT`.
4. Notify like a tracker save (`variation_renumbered`), excluding the actor.

Also pick up: `variationRenumberPlan` now keeps a number an open variation got from a number change (its last `numberHistory` `to`) even when a removed, never-sent variation also holds it — nothing to change in Swift once the mirror is synced.

Tests (`ProjectPlannerTests`): the wrapper returns the packed results for a refusal (pinned, taken, retired, format), a reuse with `needsConfirm`, and the write set; the tracker offers Change number only on movable rows.

Firebase: no new fields; `voNumber`, `numberHistory`, `updatedAt`, `updatedByUid`, `updatedBy`, `updatedFrom` as today. No rules deploy (the current rules accept it). `minimumIosBuild` unchanged — older builds don't offer the change and already read a changed number and its history; until this build ships, an older iPhone's drag may move a reused number to a new one (history kept).

Wording that becomes false with 1.107.0 (use the rulebook text, no Swift copy): the Remove confirmation (`variationRemoveConfirmText(voNumber)` / `VARIATION_REMOVE_NUMBER_TEXT`), any tracker help that says numbers are never reused (`VARIATION_TRACKER_NUMBER_NOTE`), and Help (`VARIATION_NUMBER_HELP_TEXT`). Search Swift for "never reused" and "retired".

## New rulebook sections

- 22. Variations: numbers, line items, totals, export and the tracker (1.22.0, 1.52.0, 1.107.0)
- 1.107.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
