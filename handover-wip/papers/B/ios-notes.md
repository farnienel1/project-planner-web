# iPhone work (origin/main line numbers, 23 Dec)

All in `Project Planner/Views/InvoicingView.swift` unless named.

1. **Adding an entry must take the signature off (owner, 23 Dec: every app).** `applyEntryChange { $0.priceWorkEntries.append(entry) }` and `… expenseEntries.append(entry) }` in the two add sheets (after 3921) keep it today when the person has a line manager. Pass the sheet through `timesheetOwnerEntriesNext({ before, sheet, selfSigned })` in `applyEntryChangeSaving` (4618–4637) for add, edit and delete alike and drop `entryEditClearsSignatures` (4563). Late extras (about 4260) stay as they are.
2. **Say it first.** Before add, edit and delete show `timesheetEntryChangeWarning(sheet, { selfSigned })` when it is not null, in place of `postSignWarningMessage` (3985 and the "Re-sign required" dialog, 3895). Editing has no warning today.
3. **"Accept" saves nothing.** 3907–3914 clears the signatures and saves before the form opens, so a person who then cancels has lost their signature. Open the form only; the entry's own save takes the signature off.
4. **Clearing.** Replace `TimesheetApprovalPolicy.clearSignatures` (927–952) with `timesheetClearedSignatures`: it also clears `approvedByName`. Replace `applySelfApprovalIfNoLineManager` (911–925) with `timesheetSelfApproved`.
5. **Signing (4497–4528).** `timesheetOwnerSignNext` for the draft; `timesheetSnapshotStep({ sheet, action, bookingsReopened, selfSigned })` for `rebuildSnapshot` / `refreshSignedMoney` (also 7250, 7925, 8392–8445). A null from `timesheetSignedSnapshot` clears the stored `weeklyReportOverride`.
6. **A self-signed person on a sheet an earlier line manager signed off** (not exported): the save goes through `timesheetSavePlan`, which writes the change and takes the old sign-off and signed copy off. `saveToCloud` (from 1515) must not drop those keys.
7. **`refused` from the plan**: show `refusal` and put the sheet back as it was. It also comes back for an entry change on a signed-off, exported or revision sheet, and for a line manager's sign-off when the person's signature changed meanwhile (`TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE`). When `signatureRemoved` is true and the screen showed no signature, say `TIMESHEET_SIGNATURE_REMOVED_MESSAGE`. Never empty `payrollLineReviews` or an entry's own decision when signatures go. `exportedAtStored` should be `resolveTimesheetExportedAtMs(...) != null`, not whether the field is set.
8. **The form** (`TimesheetMoneyEntrySheet`; "Untitled …" at 9239 and 9253): `timesheetEntryDraft`, with each `errors` message under its field. An empty end date with the tick on is now an error.
9. **Totals (3403–3450)**: `timesheetTotalsShown` for the "Approved extras" label (3416), the struck amount and "Includes line manager adjustments" (3445). Today that caption can never show on a sheet with a signed copy, because `ownerTotals` (2950) and `submittedTotals` (2957) both read the signed copy. The iPhone also shows the extras row when only the submitted extras are above 0; web shows it when the approved extras are. Each stays as it is (not asked).
10. **Per line**: `TimesheetAdjustedAmountText` (`TimesheetManagerReviewSupport.swift` 643) → `timesheetLineAmountShown` (same answer today).
11. **Pay profile**: `Rulebook+SecuritySwitches.swift` 477 and 489, `AnnualLeaveEmploymentModel.swift` 84, `OwnPayOverlay.swift` → `personPayProfileIds` / `personPayProfile` (same order today). `PAY_RATE_HISTORY_COLLECTION` for the literal in `Rulebook+SecuritySwitches.swift` (345–383), `FirebaseBackend.swift` (7132, 9550, 9588), `FirebaseBackend+FormerPeople.swift` 50.

`minimumIosBuild`: raise it to the build that ships 1–3 when it is out (recommended, not required).

# Android

- Signing: `timesheetOwnerSignNext` → `timesheetSnapshotStep` → `timesheetSignedSnapshot` → `timesheetSavePlan` (`action: 'ownerSign'`). A null signed copy clears the stored one.
- `timesheetSnapshotStep` takes no `exportedAtStored`: `timesheetSignedSnapshot` builds from the lines whenever the sheet's `exportedAt` is empty, so asking for the flag could have left the lines out of a copy about to be built.
- Suggestions under "Manager who agreed this" are `agreedManagerSuggestions` (1.43.0), already packed.
- `strings_pay.xml` 61 `pay_approved_extras` (`PayScreens.kt` 664) → `timesheetTotalsShown(...).extrasLabel`.
- Pay profile: own id then former ids already in `PeopleData.kt` 426, `LeaveReportData.kt` 167, `MyProfileFiguresData.kt` 450, `LeaveBalanceSource.kt` 115; everywhere else only the current id is read, which shows "rate not set" for a person whose profile is still under a former id. Use `personPayProfileIds`. `UserDeleter.kt` 366 → `PAY_RATE_HISTORY_COLLECTION`.
