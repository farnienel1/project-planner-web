# iOS follow-on — rulebook 1.151.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.150.0 → 1.151.0
Packed hash: abc69adccd3a7dfdac54f4bc2feeb93a88c326582c896db229ce0aa7fe7f4fb5
Rulebook sha256: edd4fbc26d3278dafd7580b04d112346469595435cc9c9941c617d833dcce87e
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f6ace16aafb425163cbf7b1db51d5af99fcd0f4725c13e9978bc7a3f431d8c3a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: PAY_RATE_HISTORY_COLLECTION, TIMESHEET_ADJUSTED_TOTAL_NOTE, TIMESHEET_AGREED_MANAGER_DEFAULT, TIMESHEET_APPROVED_EXTRAS_TOTAL_LABEL, TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE, TIMESHEET_ENTRY_AMOUNT_REQUIRED_MESSAGE, TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE, TIMESHEET_ENTRY_DATE_REQUIRED_MESSAGE, TIMESHEET_ENTRY_END_DATE_REQUIRED_MESSAGE, TIMESHEET_EXPENSES_LIST_TITLE, TIMESHEET_EXPENSES_REVIEWED_LIST_TITLE, TIMESHEET_EXTRAS_TOTAL_LABEL, TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS, TIMESHEET_PERSON_SIGNATURE_FIELDS, TIMESHEET_PRICE_WORK_LIST_TITLE, TIMESHEET_PRICE_WORK_REVIEWED_LIST_TITLE, TIMESHEET_SIGNATURE_REMOVED_MESSAGE, TIMESHEET_UNTITLED_EXPENSE, TIMESHEET_UNTITLED_PRICE_WORK, personPayProfile, personPayProfileIds, timesheetClearedSignatures, timesheetEntryAmount, timesheetEntryChangeWarning, timesheetEntryDraft, timesheetEntryListTitles, timesheetLineAmountShown, timesheetLineManagerSigned, timesheetOwnerEntriesChanged, timesheetOwnerEntriesNext, timesheetOwnerSignNext, timesheetPersonSigned, timesheetSelfApproved, timesheetSignaturesFrozen, timesheetSnapshotStep, timesheetTotalsShown
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/liveSources.ts, lib/canonical/payProfile.ts, lib/canonical/payProfilePerson.test.ts, lib/canonical/payRate.ts, lib/canonical/timesheet-save-samples.json, lib/canonical/timesheetEntryDraft.ts, lib/canonical/timesheetEntryReviews.ts, lib/canonical/timesheetLoadedSheet.ts, lib/canonical/timesheetManagerChanges.ts, lib/canonical/timesheetOwnerSign.test.ts, lib/canonical/timesheetOwnerSign.ts, lib/canonical/timesheetPayrollLines.ts, lib/canonical/timesheetSavePlan.ts, lib/canonical/timesheetSnapshot.ts
Done when:
- [ ] Packed hash in iOS equals abc69adccd3a7dfdac54f4bc2feeb93a88c326582c896db229ce0aa7fe7f4fb5
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 edd4fbc26d3278dafd7580b04d112346469595435cc9c9941c617d833dcce87e)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.151.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.151.0

- **Signing your own timesheet is a rulebook rule** (§8; Android launch P490, P491, P493), moved from web and locked by golden tests recorded before the move (`lib/timesheets/p490Golden.json`) and a randomised comparison (24,000 saves against 1.150.0, every difference one of those listed here). New `lib/canonical/timesheetOwnerSign.ts`: `timesheetOwnerSignNext`, `timesheetSelfApproved`, `timesheetClearedSignatures`, `timesheetSnapshotStep`. Built on `signedTimesheetBookingRecord`, `isTimesheetFullySigned`, `timesheetRequiresManagerCounterSign`, `timesheetOwnerCanAddExtras`; `timesheetSavePlan` still decides the write.
- **Changing price work or an expense takes the signature off, on every app** (owner decision 23 Dec). Adding, changing or deleting one on a timesheet the person has signed and their line manager has not removes the person's signature, and they sign again. Before, web and the iPhone kept the signature when a person with a line manager added one, and web when they changed or deleted one. One sentence is shown first: `timesheetEntryChangeWarning`, `TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE`. `timesheetOwnerEntriesNext` for the screen; `timesheetSavePlan` applies the same rule to the write. A save that changes no entry, signing, and late extras (1.54.0) take nothing off.
- **A person who now signs their own timesheet can change one an earlier line manager signed off** (owner decision 23 Dec): not exported only. The change is saved, and the line manager's sign-off, the person's signature and the signed copy go in the same write (`timesheetOwnerWriteFields` `clearsManagerSignOff`). Before, the change was left out without a word. Signing over that old sign-off takes it off in the same write too, with any entry changed in it. Never with a line manager who counter-signs: theirs stays stored for their next signature to replace (1.47.0).
- **Every decision the line manager made stays** when signatures go (`payrollLineReviews`, `extraEntryReviews`, decisions inside entries), so the copy signed next pays the same on this screen and after a reload (random test `lib/timesheets/ownerSaveReload.test.ts`).
- **For signatures, "exported" is `resolveTimesheetExportedAtMs`**, as the security rules test it (1.54.1): a time an older web build left beside a generated invoice does not stop signing (`timesheetSignaturesFrozen`). Late extras are unchanged: they stay closed on such a sheet (`timesheetExportedFieldSet`), because Export would leave them out.
- **Clearing signatures also clears `approvedAt` and the approver's name** (owner decision 23 Dec). Before, a sheet with an old `approvedAt` still read as signed off after a clear.
- **Nothing is dropped silently**: an entry change the stored sheet cannot take is `refused` (`TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE`, `TIMESHEET_EXPORTED_EXTRAS_MESSAGE`, `TIMESHEET_REVISION_EXTRAS_MESSAGE`), whatever the app had loaded; before, the plan was `none` and the app said saved. A line manager's new sign-off is `refused` with the new `TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE` when the person's signature they were looking at is gone or is another one; a save that signs nothing is never refused for it, an older sign-off held only as `approvedAt` included.
- **`timesheetSavePlan` gives `signatureRemoved`**, and web says `TIMESHEET_SIGNATURE_REMOVED_MESSAGE` when the signature had been made on another device.
- **The price work and expense form** (§8; P492). New `lib/canonical/timesheetEntryDraft.ts`: `timesheetEntryDraft`, `timesheetEntryAmount`, `TIMESHEET_UNTITLED_PRICE_WORK`, `TIMESHEET_UNTITLED_EXPENSE`, `TIMESHEET_AGREED_MANAGER_DEFAULT` and the date messages. Reuses `priceWorkJobNumberError` and the evidence and amount messages; the suggestions stay `agreedManagerSuggestions`. New on web: "Choose an end date." when "Add end date" is ticked and empty (owner decision 23 Dec); before, Save was grey with no reason.
- **What the person sees of the line manager's changes** (§8; P494). New `lib/canonical/timesheetManagerChanges.ts`: `timesheetLineAmountShown`, `timesheetTotalsShown`, `timesheetEntryListTitles` and their words. "Includes line manager adjustments" now shows on web only when the total differs (owner decision 23 Dec). Display only.
- **Which pay profile counts** (§8; P495): `personPayProfileIds`, `personPayProfile` — the own id, then former ids in stored order, never mixed. Moved unchanged from web's four copies (the leave balance's `useLeaveEmployment` included). **P496**: `PAY_RATE_HISTORY_COLLECTION`.
- Contract: `ruleCalls` for every new function, two more `timesheetSavePlan` samples and two `timesheetLoadedSheet` samples (a leftover export time, a real one). The real saves are run against today's security rules (`tests/timesheetClearSignatures.rules.test.ts`, new in `test:rules`).

## iOS work for 1.151.0

# iPhone work (origin/main line numbers, 23 Dec)

All in `Project Planner/Views/InvoicingView.swift` unless named.

1. **Adding an entry must take the signature off (owner, 23 Dec: every app).** `applyEntryChange { $0.priceWorkEntries.append(entry) }` and `… expenseEntries.append(entry) }` in the two add sheets (after 3921) keep it today when the person has a line manager. Pass the sheet through `timesheetOwnerEntriesNext({ before, sheet, selfSigned })` in `applyEntryChangeSaving` (4618–4637) for add, edit and delete alike and drop `entryEditClearsSignatures` (4563). Late extras (about 4260) stay as they are.
2. **Say it first.** Before add, edit and delete show `timesheetEntryChangeWarning(sheet, { selfSigned })` when it is not null, in place of `postSignWarningMessage` (3985 and the "Re-sign required" dialog, 3895). Editing has no warning today.
3. **"Accept" saves nothing.** 3907–3914 clears the signatures and saves before the form opens, so a person who then cancels has lost their signature. Open the form only; the entry's own save takes the signature off.
4. **Clearing.** Replace `TimesheetApprovalPolicy.clearSignatures` (927–952) with `timesheetClearedSignatures`: it also clears `approvedByName`. Replace `applySelfApprovalIfNoLineManager` (911–925) with `timesheetSelfApproved`.
5. **Signing (4497–4528).** `timesheetOwnerSignNext` for the draft; `timesheetSnapshotStep({ sheet, action, bookingsReopened, selfSigned })` for `rebuildSnapshot` / `refreshSignedMoney` (also 7250, 7925, 8392–8445). A null from `timesheetSignedSnapshot` clears the stored `weeklyReportOverride`.
6. **A self-signed person on a sheet an earlier line manager signed off** (not exported): the save goes through `timesheetSavePlan`, which writes the change and takes the old sign-off and signed copy off. `saveToCloud` (from 1515) must not drop those keys.
7. **`refused` from the plan**: show `refusal` and put the sheet back as it was. It also comes back for an entry change on a signed-off, exported or revision sheet, and for a line manager's sign-off when the person's signature changed meanwhile (`TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE`). When `signatureRemoved` is true and the screen showed no signature, say `TIMESHEET_SIGNATURE_REMOVED_MESSAGE`. Never empty `payrollLineReviews` or an entry's own decision when signatures go. `exportedAtStored` still means that something is stored in `exportedAt` (`timesheetExportedFieldSet`); `timesheetLoadedSheet` (1.150.0) gives it, and its sheet can be passed straight to these functions.
8. **The form** (`TimesheetMoneyEntrySheet`; "Untitled …" at 9239 and 9253): `timesheetEntryDraft`, with each `errors` message under its field. An empty end date with the tick on is now an error.
9. **Totals (3403–3450)**: `timesheetTotalsShown` for the "Approved extras" label (3416), the struck amount and "Includes line manager adjustments" (3445). Today that caption can never show on a sheet with a signed copy, because `ownerTotals` (2950) and `submittedTotals` (2957) both read the signed copy. The iPhone also shows the extras row when only the submitted extras are above 0; web shows it when the approved extras are. Each stays as it is (not asked).
10. **Per line**: `TimesheetAdjustedAmountText` (`TimesheetManagerReviewSupport.swift` 643) → `timesheetLineAmountShown` (same answer today).
11. **Pay profile**: `Rulebook+SecuritySwitches.swift` 477 and 489, `AnnualLeaveEmploymentModel.swift` 84, `OwnPayOverlay.swift` → `personPayProfileIds` / `personPayProfile` (same order today). `PAY_RATE_HISTORY_COLLECTION` for the literal in `Rulebook+SecuritySwitches.swift` (345–383), `FirebaseBackend.swift` (7132, 9550, 9588), `FirebaseBackend+FormerPeople.swift` 50.

`minimumIosBuild`: raise it to the build that ships 1–3 when it is out (recommended, not required).

# Android

- Signing: `timesheetOwnerSignNext` → `timesheetSnapshotStep` → `timesheetSignedSnapshot` → `timesheetSavePlan` (`action: 'ownerSign'`). A null signed copy clears the stored one.
- The sheet for all of these is what `timesheetLoadedSheet` (1.150.0) gives: pass it as `sheet` / `before` / `loaded`, and the sheet a function returns as `next`.
- `timesheetSnapshotStep` takes no `exportedAtStored`: `timesheetSignedSnapshot` builds from the lines whenever the sheet's `exportedAt` is empty, so asking for the flag could have left the lines out of a copy about to be built.
- Suggestions under "Manager who agreed this" are `agreedManagerSuggestions` (1.43.0), already packed.
- `strings_pay.xml` 61 `pay_approved_extras` (`PayScreens.kt` 664) → `timesheetTotalsShown(...).extrasLabel`.
- Pay profile: own id then former ids already in `PeopleData.kt` 426, `LeaveReportData.kt` 167, `MyProfileFiguresData.kt` 450, `LeaveBalanceSource.kt` 115; everywhere else only the current id is read, which shows "rate not set" for a person whose profile is still under a former id. Use `personPayProfileIds`. `UserDeleter.kt` 366 → `PAY_RATE_HISTORY_COLLECTION`.

## New rulebook sections

- 1.151.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
