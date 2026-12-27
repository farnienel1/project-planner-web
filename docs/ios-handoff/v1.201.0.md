# iOS follow-on — rulebook 1.201.0

Generated 2026-12-27 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.200.1 → 1.201.0
Packed hash: f9b64d5e2f62a5f27005d0316dc05ec0b9dba7f8b5e8d62936a945718ad5468a
Rulebook sha256: b68744ea33c74536baae49f03caff4e3b3778200f9ac2573dd153f2c4b6a0c99
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d32165407c3c0b1b1f9c71397f508734ed4f4177cdba63f7069130ba2d097745
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: DELETE_USER_OTHER_COMPANIES_SENTENCE, NO_PROJECT_HOURS_TEXT, RECURRING_RUN_WHOLE_WEEK_MESSAGE, fileNameWithin, leavePicksAfter, payeClaimsLaterText, priceWorkFinishedDayKey, recurringRunIsWholeWeek, timesheetEntryStartDayKey, variationOpenLineMessage
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/androidSignOffAndDelete.samples.ts, lib/canonical/androidSignOffAndDelete.test.ts, lib/canonical/bookingLeaveNotices.ts, lib/canonical/bookingReplace.ts, lib/canonical/bookingSaveText.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/employmentChangeBack.samples.ts, lib/canonical/employmentChangeBack.test.ts, lib/canonical/fileReports.ts, lib/canonical/index.ts, lib/canonical/leaveRequestCheck.ts, lib/canonical/orgCompliance.ts, lib/canonical/organizationDeletion.ts, lib/canonical/organizationSettings.ts, lib/canonical/payeClaims.ts, lib/canonical/paymentRunTimes.samples.ts, lib/canonical/paymentRunTimes.test.ts, lib/canonical/payrunSnapshot.ts, lib/canonical/payrunSnapshotChanges.ts, lib/canonical/reportIntegrity.ts, lib/canonical/reportPaymentRuns.test.ts, lib/canonical/timesheetDocument.ts, lib/canonical/timesheetEntryDraft.ts, lib/canonical/timesheetExport.test.ts, lib/canonical/timesheetExport.ts, lib/canonical/timesheetPeriod.ts, lib/canonical/timesheetSignOffReminder.test.ts, lib/canonical/timesheetSignOffReminder.ts, lib/canonical/typedNotAdded.samples.ts, lib/canonical/typedNotAdded.test.ts, lib/canonical/userDelete.ts, lib/canonical/userProfile.ts, lib/canonical/userTimesheetQueue.ts, lib/canonical/variations.ts, lib/canonical/weeklyReportData.ts, lib/canonical/weeklyReportPay.ts, lib/canonical/weeklyReportSections.ts, lib/canonical/weeklyReportTimesheetFeed.ts, lib/canonical/weeklyReportTimesheets.ts
Done when:
- [ ] Packed hash in iOS equals f9b64d5e2f62a5f27005d0316dc05ec0b9dba7f8b5e8d62936a945718ad5468a
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b68744ea33c74536baae49f03caff4e3b3778200f9ac2573dd153f2c4b6a0c99)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.201.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.201.0

What the owner was asked on 26 and 27 December: people who work for several companies, a change of employment type taken back, the payment runs after a change, and what walking through every page of the website found.

- **Deleting somebody** (§11): `deleteUserQuestion` now also says, before "This cannot be undone.", `DELETE_USER_OTHER_COMPANIES_SENTENCE`: "If they also work for another company on Project Planner, they lose their access there too." Not where the person only leaves this company (`ownCompanyIsAnother`).
- **A manager with Operatives whose own company is another one** (§11, §16): the website shows what the security rules accept, the name in this company and the qualifications of any operative here, and hides the rest.
- **A company that is locked or deleted**: somebody with another company can switch to it from that page (website).
- **Security rules** (§16): an admin of the open company deletes a person whose own company it is, also when the admin's own company is another one. Never the company's creator or a Super Admin; an admin only by the one who made the company. A mark that stands only in the person's `permissions` (nothing stored on the person itself, `storedPermissionFlag`) counts too, for every admin who deletes, and an admin whose own company is another one must be admin on the company's own list at that moment, not only in their login.
- **A variation removed while somebody edits it** (§22): the edit is refused as for any deleted record. It was written into the removed record and called saved.
- **Delete my account** (§11): `accountDeletionPath` no longer counts an operative without an app login as a member the company can be handed to. A Super Admin whose only colleagues had no login was told to hand the company over and found nobody to pick.
- **The website's own server steps** (§16; live since 27 Dec): emails, password resets, exports by email and billing ask `authClaimsForPerson` who somebody is in a company, as the security rules do, and no longer the company's `members` list alone.
- **A change of employment type taken back before it has counted for a whole day stores no change** (§4.4, §8; the owner's decision of 13 November, item 18): `applyEmploymentTypeChange` answers no change when the stored one is still to come or is from today and the type before it is chosen again, whatever day is picked. An admin who planned "self-employed from 5 January" for somebody PAYE and took it back in December, or corrected a wrong choice the same day with Today or Tomorrow, stored "self-employed until that day": every earlier day then read as self-employed, stood on a timesheet, and the leave allowance began on that day. Only the script changes; both apps already hand it the stored change. As before: one record holds one change. A change that has counted for a day or more and is then taken back still gives the days before it the other type, and a new change replaces the older one; the cure for both is a list of changes, as for pay rates, in its own version.
- **Payment runs after the setting was changed** (§4.5): the runs of the old setting stop at the change (`selectableTimesheetPaymentRunPeriods`). They went on for ever beside the new ones, and every one of them could be signed and paid beside the new runs. A run with a stored sheet always stays. A setting that was only tried leaves no run behind whose days stand on others. **Not cured altogether:** around the change itself some days can stand on an old run and on new ones, more when somebody had already begun the sheet of the run that was going on, and nothing stops both from being signed and paid. Only one of the two is; the change is safest on the first day of a run.
- **One run for each first day** (§4.5): a sheet is filed by its first day, so of two runs with the same one only one is listed, the stored sheet's or else the later setting's, and days only the other held are a run of their own.
- **A long file name keeps its ending** (§16; `fileNameWithin`, new; found by Android): `orgComplianceFileName`, `orgComplianceZipEntryNames`, `fileReportFileName` and a report's `fileName` cut the ".pdf" off, and `timesheetGeneratedFileName` was not cut at all. `timesheetExportStoragePath` writes one dot for two in a row, which the apps refuse to open, and "timesheet.pdf" for an empty name. Names that fit stay as they are.
- **A notice about a timesheet of an earlier setting opens that timesheet** (§4.5; website): the link carries the first day only and opened the present setting's run around it, an empty week that could be signed. The stored sheet is asked first; where none begins on that day and the run around it begins on another day, the stored sheet of that run is asked for too, as it can have another last day. A link with both days, made after the change, opened a stored 1–10 February as 1–15; it asks too, where the setting was ever changed. When the list of people it needs does not come, the page says so after eight seconds, with Retry.
- **The Weekly report counts the sheets of an earlier setting** (§7): it worked every run out of today's setting and found a sheet by its first day alone. With sheets stored for 1–10 and 11–15 February and a present run of 1–15, the expenses, price work and signed figures of 11–15 were missing and nothing said so. Each person's runs now have their stored sheets in them (new `timesheetPaymentRunsInRange`; `payRunsOverlapping` takes `storedRuns`). Days that stand on two sheets of one person count once, also in the check line; what the line manager declined on one of the two counts on the one where it was approved, and so does overtime that only one of them has. "Invoicing period" names the run of the setting in use on the report's last day. For a company that never changed the setting the money is the same, with one exception below; the number of runs ("2 of 3 signed") changes for date ranges with days between them, as earlier runs were missing from it.
- **Two accounts of one person, both signed for the same first day, overtime on one of the two sheets only** (§7; `mergeTimesheetFeedWeeks`): the report paid the normal hours twice and the overtime not at all, or left the overtime out. It pays each once. **Not changed:** where both sheets are for the same run and the line manager declined a day on one and approved it on the other, the person's own account decides, as before.
- **The Payrun Snapshot does not wait for a run a stored sheet took the place of** (§7): "Not started · 2 of 3 signed" stood there for ever. The link carries the stored days. Nor does it, or the Weekly report's check line, wait for a sheet of an earlier setting that somebody only opened, where the person's signed sheets hold every day of it (new `timesheetIsEmptyDraft`, `signedRunsHoldRun`, inside the rulebook only; `parsePayrunSnapshotSheet` answers `emptyDraft: true`). **Open:** with one day of it on no signed sheet it is still waited for, also when nobody worked that day. Half months made weeks on 10 February 2026 leave Sunday 1 February on the old sheet alone, and "2 of 3 signed" stays until that sheet is signed; the days it shares with the weeks are paid once.
- **The sign-off reminder and the escalation count every sheet that ends in the pay run** (§8): a sheet of an earlier setting, or of the days left between two, got none. The `timesheetSignOffReminders` function reads them with one more query (`weekEndKey` inside the run; no new index). It has to be deployed.
- **Date ranges with days between them** (1–7 and 15–22; Settings refuses them, older data can hold them): the list of earlier runs stopped at the first gap, now it goes on over it (`timesheetPaymentRunPeriodsFromWindow`).
- **A weekly run covers seven days** (§4.5): `validateInvoicingSettings` refuses a shorter one (`recurringRunIsWholeWeek`, `RECURRING_RUN_WHOLE_WEEK_MESSAGE`).
- **PAYE price work counts once** (§26): in the payrun its last day is in (`payeClaimsInRange`, `priceWorkFinishedDayKey`); new `payeClaimsLaterText` names what ends after the range. Price work that is already on a report made before this version, for the payrun it began in, is listed again in the payrun of its last day. For self-employed people nothing changes: their manager's read-only list (`timesheetClaimRows`) still names price work in every range it touches.
- **A variation line typed but not added** (§22): new `variationOpenLineMessage`. Save stops and names it.
- **Days left after the days a person picks** (§9): new `leavePicksAfter`, by the leave year of the days, as the warning. Days for next year were taken from this year's.
- **A leave request for one day** (§12): "requested annual leave for 29 Dec 2026", not the same day twice. The row's id is unchanged.
- **Under their own signed-off timesheet** (§8): the manager's sentence about the exported timesheets is gone; the top of the page already says whom to ask (`timesheetCorrectionOption`).
- **A new expense or price work line** (§8): new `timesheetEntryStartDayKey`, a day that counts on the sheet it is added to.
- **An answer to a double booking** (§5; `bookingConflictAnswerHolds`): `answeredFor` or `clashBookingIds` that is not a list reads as no bookings. It stopped with an error.
- **Several bookings, some refused for different reasons** (§37): `partialSaveMessage` takes out every "nothing was saved", not only the first.
- **Words**: the timesheet PDF's last heading is "Notes" (it said "Rate change notes" with no rate changed); the weekly report says `NO_PROJECT_HOURS_TEXT` where only PAYE people were booked; the export email names "Timesheets → Signed off".

## iOS work for 1.201.0

What the owner was asked on 26 and 27 December: people who work for several companies, a change of employment type taken back, the payment runs after a change, and what walking through every page of the website found.

**Take the packed script, the contract file and the rulebook with the next sync.** Everything is for the iPhone app that launches. An older iPhone build is refused nothing, but it goes on as today: it counts price work in two payruns, it still stores a weekly run of Monday to Friday, and it lists the runs of an old payment run setting for ever. Whether to raise `minimumIosBuild` for that is the owner's choice; this version does not raise it.

**iPhone**

1. This company's own details of a person (`organizations/{orgId}/memberDetails`, 1.195.0): shown and saved for somebody whose own company is another one.
2. Delete a person: `deleteUserQuestion` carries the sentence about other companies by itself; give `ownCompanyIsAnother` where the person only leaves this company. No text of its own.
3. The page of a locked or deleted company: "Switch organisation" and "Sign out" for somebody with another company. Nothing new for anybody else.
4. A manager with Operatives whose own company is another one: Edit user shows the name and the qualifications; what the security rules refuse is hidden (pay, contact details, line manager, allowance, on and off, delete, password reset, resend sign-up).
5. A change to a variation somebody else removed meanwhile is refused inside the transaction (`editOfMissingDocumentIsRefused`, `EDIT_OF_MISSING_DOCUMENT_MESSAGE`), the page stays open.
6. New and Edit variation: Save calls `variationOpenLineMessage([...])` first with every box that holds a line not added yet (labour, material, custom item, sub contractor, in the page's order) and, when it answers, shows that sentence and saves nothing. `typed` true where a cost, quantity or description was typed without a name. `editing` true for a line opened to change; where the line that is open is removed, empty its box, so Save does not name it; do not pass one that was opened and not changed. No new button, no other step.
7. Annual leave, the days a person picks (`HolidayView.submitButton`): the figure after "Remaining after" is `leavePicksAfter({ picks, records, balance, todayKey }).text`, red with `over`; the same inputs as `leaveRequestCheck`. Nothing is shown there without an allowance, as now.
8. Team's request cards ("Remaining after: 12 of 25", `HolidayView.remainingAfterNote`): the balance of the leave year the request's first day is in, not today's.
9. The person's own signed-off timesheet (`InvoicingView`): take the sentence about the exported timesheets tab out. The top of the page already says whom to ask (`timesheetCorrectionOption`).
10. A new expense or price work line on a timesheet: the date starts on `timesheetEntryStartDayKey({ todayKey, dayKeys })`, `dayKeys` the days that count for the person (`timesheetDaysForPerson`).
11. By themselves with the sync: the one-day leave notice, "Notes" on the timesheet PDF, the weekly report's sentence for no project hours. Two tests expect "Rate change notes" (`PDFLayout149Tests`, `TimesheetPDFLayoutTests`).
12. Payment runs after the setting was changed: `selectableTimesheetPaymentRunPeriods` lists every setting for its own time, one run for each first day, and nothing of a setting that was only tried, by itself with the script. Around a change some days can still stand on an old run and on new ones (more when somebody had already begun the sheet of the run that was going on); only one of the two sheets is to be signed and paid, and nothing in the app stops the other.
   - My Timesheets (`InvoicingView`, `refreshPastWeeksFromLocalCache` and `loadPastWeeks`): hand the person's stored sheets in as `observed` (`TimesheetPayrollPolicy.selectablePayPeriods`) instead of adding them to the list afterwards, or two runs with one first day, which are one sheet, still stand there. Where the present run is not in the answer because a stored sheet has its first day, the current one is the listed run that holds today (website: `openRun` in `TimesheetsHub.tsx`).
   - A timesheet notice (`captureTimesheetDeepLink`, `autoOpenReview`): the last day comes from this phone's own copy only (`TimesheetDraftStore.storedPeriodEnd`); without one the page of an old run opens as a single day. Read the person's stored sheet of that first day (all their ids) from the server first, and only without a sheet fall back as now. Where the run it falls back to begins on another day than the notice names, ask once more for the stored sheet of that run's first day and open it with its own last day (website: `useStoredSheetOfLink`). No other page or step.
   - Weekly report and Payrun Snapshot, by themselves with the sync: both hand the script the setting with its history and the stored sheets as they are (`WeeklyReportTimesheetFeed.swift`, `Rulebook+PayrunSnapshot.swift`), so the report counts the sheets of an earlier setting (they were left out without a word) and days on two sheets once, and what the line manager declined on one of the two on the one where it was approved. The Snapshot stops waiting for a run that a stored sheet took the place of, and for a sheet somebody only opened whose days are all on signed sheets: hand the answers of `parsePayrunSnapshotSheet` on as the script gave them (`emptyDraft` is new in them). The Snapshot's link carries the stored days and `periodMatchingStoredStart` keeps them.
   - Weekly report and Payrun Snapshot, in Swift (both are being built now): "Invoicing period" on the PDF and the Excel file (`WeeklyReportView.swift`) names the run of the setting in use on the report's last day, not today's; and the person's own row in the Snapshot (`PayrunSnapshotView.swift`) asks for their stored sheets under all their ids.
   - Saving a payment run shorter than a whole week is refused with `RECURRING_RUN_WHOLE_WEEK_MESSAGE` (`validateInvoicingSettings`).
13. Price work & expenses of PAYE people: `payeClaimsInRange` counts price work once, in the pay run its last day is in, by itself. The manager's read-only list of a self-employed person (`timesheetClaimRows`) is unchanged: price work stands in every range it touches. Under the list of a range show `payeClaimsLaterText` (`Views/Overtime/PayeClaimsViews.swift`, `claimList`), as the website does.
14. A change of employment type taken back before it has counted for a whole day stores no change. Nothing in Swift: `UserStore.withEmploymentType` already hands over `previousTransitionFrom` and `previousEffectiveAt`, and a missing answer already removes both stored fields.
15. Long file names keep their ending (`fileNameWithin`): by itself with the sync, for compliance documents, their zip, a reported file and the stored export.

**Android**

- The same. The Weekly report and the Payrun Snapshot come right with the script; hand the answers of `parsePayrunSnapshotSheet` on whole (`emptyDraft`), or an empty sheet of an earlier setting is still waited for. Payment runs: Android has no list of pay runs yet and a timesheet notice opens the Timesheets page, so what point 12 says of lists and notices comes with those pages. A name typed by a manager whose own company is another one goes only to `memberNames` (`memberNameWriteFields`).
- Give `applyEmploymentTypeChange` the stored `employmentTypeTransitionFrom` and `employmentTypeEffectiveAt` as `previousTransitionFrom` and `previousEffectiveAt`, and when the answer holds null for both, remove both fields from the stored record (the person's, and the pay profile's).

## New rulebook sections

- 1.201.0 — 2026-12-27

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
