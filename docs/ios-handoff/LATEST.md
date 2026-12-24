# iOS follow-on — rulebook 1.171.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.170.0 → 1.171.0
Packed hash: 7793e4b148c1946b1c04d0ea8840dd3c3f6d4311e4570b5255a7851d68e6bece
Rulebook sha256: 2b313ba0781e25691ee0d0c16f135aa55b52be0f820cb50608147e25c2247929
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 8abca37b322a90b8b69facd6b8d1e4bbbc8d789dfc414b04c7f2b49b899ae623
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TIMESHEET_REVIEW_CHANGED_MESSAGE, timesheetDecisionKey, timesheetDecisionsApply, timesheetEmptyFields, timesheetEntryRowsApplied, timesheetEntryRowsForSave
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/changedFields.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/timesheetEntryRows.samples.ts, lib/canonical/timesheetEntryRows.test.ts, lib/canonical/timesheetEntryRows.ts, lib/canonical/timesheetManagerChanges.ts, lib/canonical/timesheetSavePlan.ts
Done when:
- [ ] Packed hash in iOS equals 7793e4b148c1946b1c04d0ea8840dd3c3f6d4311e4570b5255a7851d68e6bece
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 2b313ba0781e25691ee0d0c16f135aa55b52be0f820cb50608147e25c2247929)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.171.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.171.0

- **A timesheet save never drops what another device stored** (P763, §8): `timesheetSavePlan` writes price work, expenses and late extras entry by entry (new `timesheetEntryRowsForSave`), and with `loaded: null` never writes an empty field over a stored one (new `timesheetEmptyFields`); its answer says `changedElsewhere`. Before, a person who opened a pay run on two phones before anything was saved, and wrote a note on one, erased the price work, expenses, late extras and signature saved on the other; price work added while the line manager declined another entry was gone; a decline by one reviewer was approved again by the next save of a second reviewer whose page was older; a new amount decided on an old amount paid although the person had changed it; and on a signed-off sheet, of two late extras approved by two reviewers only the second was paid, and one the person had deleted, or the other reviewer had declined, was paid all the same; so was a labour line declined on a page from before the sign-off, and a line manager's older page brought back the pay from before a booking was cut. Web `timesheetStorage.ts` (a page that read the sheet and cannot read it again at the save says so and writes nothing); `TimesheetPeriodPage.tsx` reads the sheet again once nothing is open or typed on it and every save has its answer, so a change from another device no longer replaces a note still being saved. A refused sign-off or decision loads the sheet again. Each save waits for the one before it, so a decision changed straight away is not taken for another device's. A save where nothing changed elsewhere writes exactly what it did (all 845 recorded saves with a loaded copy are unchanged).
- **Whether the line manager's decisions count** (P764, §8): new `timesheetDecisionsApply`, moved from web `TimesheetPeriodPage.tsx` and the iPhone's `TimesheetDraftAdjustments.decisionsApply`. Same figures.
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.171.0

Two timesheet rules. No screen, button or step changes on the iPhone. **Item 1 goes in the same change as the sync**: `timesheetSignatureAnswer` now leaves a signature alone when a stored entry is only missing from this phone's copy, so the save must keep that entry too.

1. **A save never drops what another device stored** (P763). In `InvoicingView.swift` `TimesheetDraftStore.saveToCloud`, before `timesheetChangedFields`:
   - for `priceWorkEntries`, `expenseEntries` and `lateExtras` ask `timesheetEntryRowsForSave({ stored, loaded, next })` with the three copies read by the same reader (`decodeFirestoreMap` → `asFirestoreMap`; the stored rows' `evidence` as it is stored; `idStored: false` on a stored entry without an id of its own; `loaded: null` when this phone never loaded the sheet) and build the list from its answer: `next` is the draft's row, `storedFields` are taken from the stored row (`managerDecision` and `managerRevisedAmount` as read, for a decision made elsewhere), `storedFiles` are added after the draft's own files, `waits: true` writes `managerDecision` pending with `managerRevisedAmount` 0 for a declined entry and null otherwise (not when only a file the reader leaves out makes the difference), and `next: null` keeps the stored row itself. Use the native values, so Timestamps stay Timestamps. Where the draft did not change a list, put the same list in `base` too, so it is not written.
   - in the branch for a sheet this phone never loaded, leave out the fields `timesheetEmptyFields(fields)` names, except a signature being taken off.
   - afterwards, when a row was kept, load the sheet again once no entry form or signature is open, as when it changed on another device.
   - reviews: leave out `extraEntryReviews.{id}` for an entry or late extra whose decision (as read) is another one in the stored sheet than in the loaded copy, while the draft's is the loaded one (`timesheetDecisionKey` compares two; waiting is not approved).
   - a line manager's save, two cases: it writes a `weeklyReportOverride` made here (a sign-off, a late extra approved after it) while the stored sheet holds an entry, a late extra, a decision or a labour review that is neither the loaded copy's nor the draft's; or it writes one, or decides an entry, a late extra or a labour line, while the stored `weeklyReportOverride` pays something else than the one on the sheet as it was opened (rows by id: amount, hours, days, decision). `TimesheetNewSignature` keeps giving `loaded` nil for a line manager's sign-off: the first case is then checked, the second is not, so signing off again after a booking was cut or added, or something was declined, works as today. Then write nothing, show `TIMESHEET_SIGN_CHANGED_MESSAGE` (a sign-off) or `TIMESHEET_REVIEW_CHANGED_MESSAGE`, and load the sheet again. `timesheetSavePlan` gives the same refusal. Send one save after the other, each compared with what the one before it left, or a line manager who changes their mind quickly is refused for their own first press.
   - late extras: only the rows the reader shows are compared; `TimesheetLateExtrasSupport.lateExtrasForWrite` still puts the hidden ones back.
   - tests: a note over stored price work; own price work beside one added elsewhere; a decline while the person adds an entry; a second reviewer's older page; a new amount decided on an amount the person changed since; a plain save writes what it did before.
2. **Whether the decisions count** (P764): `TimesheetDraftAdjustments.decisionsApply` reads `timesheetDecisionsApply(sheet).onLines`; the three places that add `|| revision > 0` (`InvoicingView.swift` `reviewTotals` and the invoice rows, `Rulebook+Money.swift`) read `inTotals`; `reviewTotals` keeps its `|| canManagerReview`. Same figures.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.171.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
