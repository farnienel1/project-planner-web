# iOS follow-on — rulebook 1.178.0

Generated 2026-12-25 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.176.0 → 1.178.0
Packed hash: 5c7553051c02663b692fcf9dfb456d10aa31af3550036a132942365fdd854809
Rulebook sha256: b25540ea9df573383b5ac7bcf2ba0653f42475b4d0c9d043de1b0716aab6b7f5
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 41a1ee7754cbe72652c0616b08807d6403175195fdfd0d2afa02255e4d5f2396
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: OPERATIVE_DELETED_NOTICE_TYPE, PEOPLE_FILTER_SHEETS, RESEND_NO_OPEN_INVITATION_MESSAGE, SELF_BOOKING_NO_OWN_JOBS_MESSAGE, SELF_BOOKING_SEARCH_PLACEHOLDER, SITE_AUDIT_PHOTO_SPEC, STARTER_QUALIFICATION_LIBRARY, STARTER_QUALIFICATION_LIBRARY_VERSION, TIMESHEET_ADJUSTMENTS_HEADING, VARIATION_STANDARD_TRADES, deleteUserQuestion, operativeDeletedNotice, payePaydayPendingChange, payePaydayShortMonthNote, paymentRunMonthCoverage, peopleFilter, peopleFilterLine, peopleSearch, personEmailQueryValues, personRosterRowBelongs, personRosterRowLink, personRosterRowsReadPlan, pickOpenInvitation, selfBookingPlaceSearch, siteAuditPhotosNotLoadedText, starterQualificationWrites, timesheetAdjustmentsSummary, timesheetEntryAdjustmentRows, timesheetGenerateLockedText, timesheetSignedNotices, variationLabourMergedLine, variationLabourTwin, variationMaterialQuantityTyped, variationMaterialUnitFor, variationTradeOptions
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidLastRules.samples.ts, lib/canonical/androidLastRules.test.ts, lib/canonical/androidSignOffAndDelete.samples.ts, lib/canonical/androidSignOffAndDelete.test.ts, lib/canonical/androidWaitingScreens.samples.ts, lib/canonical/androidWaitingScreens.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/inviteAccept.ts, lib/canonical/leaveDecisionPeerNotices.test.ts, lib/canonical/leaveDecisions.ts, lib/canonical/notificationRecipients.ts, lib/canonical/organizationSettings.ts, lib/canonical/payePayrun.ts, lib/canonical/peopleSearch.ts, lib/canonical/personRosterRows.test.ts, lib/canonical/phoneText.ts, lib/canonical/scheduleOptions.ts, lib/canonical/siteAuditPhotos.ts, lib/canonical/starterQualificationLibrary.ts, lib/canonical/timesheetClarity.ts, lib/canonical/timesheetManagerChanges.ts, lib/canonical/timesheetNotices.ts, lib/canonical/timesheetTotals.ts, lib/canonical/userDelete.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals 5c7553051c02663b692fcf9dfb456d10aa31af3550036a132942365fdd854809
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b25540ea9df573383b5ac7bcf2ba0653f42475b4d0c9d043de1b0716aab6b7f5)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.178.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.178.0

Small rules the last pages of Android wait for, moved from the website and the iPhone as they are, and two faults fixed. Where the website and the iPhone differ, the function has an input or holds the website's way only, and the difference is with the owner.
- **Fixed. A leave decision, the other line managers** (§13): `lineManagerPeerNoticeKey` takes `leave: { kind, holidayId }`, and `leaveDecisionPeerNotices` passes it. Before, two people approved for the same dates by the same person had one notice id, so the other line managers heard only of the first; the same for a request and then its cancellation. Words, recipients and every other id are unchanged.
- **Fixed. Company details, website only:** a save no longer removes a logo that a colleague added while the page was open. The stored logo is deleted only after "Remove logo" on that page. No rule changes.
- **The month strip of the payment runs** (§4.5, P788): `paymentRunMonthCoverage`. Web `PaymentRunsPanel.tsx`.
- **Two lines of the PAYE payday card** (§4.5, P788): `payePaydayShortMonthNote`, `payePaydayPendingChange`. Web `PayePaydayCard.tsx`.
- **The ready-made qualification library** (§11, P751): `STARTER_QUALIFICATION_LIBRARY`, `STARTER_QUALIFICATION_LIBRARY_VERSION`, `starterQualificationWrites`. Web `lib/qualifications/starterLibrary.ts`. The rows of the website and the iPhone were compared first: the same 272.
- **The search on "Book yourself in"** (§10, P774; phones only): `selfBookingPlaceSearch`, `SELF_BOOKING_SEARCH_PLACEHOLDER`, `SELF_BOOKING_NO_OWN_JOBS_MESSAGE`.
- **Finding a person on the lists** (§11, P350; phones only): `peopleSearch`, `PEOPLE_FILTER_SHEETS`, `peopleFilter`, `peopleFilterLine`.
- **Corrected here, no code** (§8, Timesheet totals): what a reviewer sees on an exported sheet no line manager signed.
- **A line manager's signature on a timesheet** (§13, P671): `timesheetSignedNotices`, the rows to the person and to their other line managers. Web `timesheetNotifications.ts`.
- **"Operative deleted"** (§11, P481): `operativeDeletedNotice`, `OPERATIVE_DELETED_NOTICE_TYPE`. Web `companyActivity.ts`, `userStore.ts`.
- **A deleted person's Operatives and Managers rows** (§11, P480): `personRosterRowsReadPlan`, `personRosterRowBelongs`, `personRosterRowLink`, `personEmailQueryValues`. Web `userStore.ts`, `removeLeftoverRosterRow.ts`.
- **"Delete user?"** (§11, P483): `deleteUserQuestion`, the website's words. Web `EditUserProfile.tsx`.
- **Sending the sign-up email again** (§11, P694, first half): `pickOpenInvitation`, `RESEND_NO_OPEN_INVITATION_MESSAGE`, the website's way. Web `resendInvitation.ts`.
- **Adding a line to a variation** (§22, P590, P593 to P596): `VARIATION_STANDARD_TRADES`, `variationTradeOptions`, `variationLabourTwin`, `variationMaterialQuantityTyped` (web `VariationEditor.tsx`, `NewVariationSheet.tsx`); `variationLabourMergedLine`, `variationMaterialUnitFor` (phones only).
- **Site audit photos** (§29, P130 f, P131 b): `SITE_AUDIT_PHOTO_SPEC`, `siteAuditPhotosNotLoadedText`. Web `prepareAuditPhoto.ts`, `siteAuditPdfNotice.ts`.
- **My Timesheets** (§8, P759, P765): `TIMESHEET_ADJUSTMENTS_HEADING`, `timesheetAdjustmentsSummary`, `timesheetEntryAdjustmentRows`, `timesheetGenerateLockedText`. Web `timesheetAdjustments.ts`, `TimesheetPeriodPage.tsx`.
- **Not moved, because the website and the iPhone differ** (P631, P632; the rows for days of P759; the lines after a change of P765): with the owner.
- The number 1.177.0 was skipped: that change is still being checked and gets a later number.
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.178.0

Small rules for Android's last screens, and one small fix (1). For the iPhone nothing is urgent, and no screen, button or step changes.

1. **Leave decisions** (§13): `notifyLineManagerPeerAction` passes `leave: { kind, holidayId }` to `lineManagerPeerNoticeKey` when it is called for a leave decision (`notifyAnnualLeavePeerManagers` in `AnnualLeaveDashboardUI.swift`, `notifyPeerLineManagers` in `HolidayView.swift`): `approved`, `declined`, `cancellationApproved` or `cancellationDeclined`, and the id of the request. Before, two people approved for the same dates had one notice id and the second notice was lost. Words, recipients and the ids after a timesheet signature stay as they are.
2. Nothing for Company details: the logo fix is the website's own.
3. **Month strip** (P788): `OrganisationInvoicingSettingsView.swift`: `coverageDays` and `PaymentRunMonthCoverage` read `paymentRunMonthCoverage(settings)` with the ranges on screen (`editorRanges`). `state` gives the colour, `text` the words, `complete` green or red. `ensureTwoDateRanges` stays as it is (with the owner).
4. **PAYE payday card** (P788): `payePaydaySection` reads `payePaydayPendingChange(organisation, todayKey)` and `payePaydayShortMonthNote(day)`. Keep "Changes to day 25 from 26 Nov." (with the owner).
5. **"Book yourself in"** (P774): `ManagerSelfBookingLocationPickerSheet` reads `selfBookingPlaceSearch`, `SELF_BOOKING_SEARCH_PLACEHOLDER` and `SELF_BOOKING_NO_OWN_JOBS_MESSAGE`. Same rows, same words.
6. **Ready-made qualification library** (P751): `seedStarterQualificationLibraryIfEmpty` writes `starterQualificationWrites({ existingDocumentIds, nowMs })` (`timestampFields` as Timestamps, `merge: true`); then `StarterQualificationLibrary.swift` and `starter-qualification-library.json` can go. The rows are the same 272. Leave the mark on the company as it is.
7. **People lists** (P350): `ManageOperativesSearch` (`matches`, `rank`, `sorted`) becomes `peopleSearch({ people, query })`; `operativeUserPassesTextFilter`, the switch in `pendingOperativeInvitees` and `ManagersView.filteredManagers` become `peopleFilter({ people, field, text, pending })`. Before that, compare both on a phone for names with accents, "ß" and hyphens: the script orders names as the website does. Skills stay hidden and are not in the script.
8. **Wait, with the owner:** `projectTargets` in `MyScheduleView.swift` gives `.smallWork` to the prefix `managed-project`, so a person's own project is saved as a small work.
9. **After a line manager signs** (P671): `notifyTimesheetCounterSigned` in `NotificationService.swift` saves the rows of `timesheetSignedNotices(...)` instead of building them in `notifyTimesheetSignedByManager` and `notifyLineManagerPeerAction` (that one stays for leave). Pass `otherLineManagersOpenSheet: false` (with the owner). `subject.id` is the account `timesheetSignedRecipients` names, as today, so nobody's row gets another id; `signedByName` is the name given today.
10. **"Operative deleted"** (P481): `notifyOperativeDeleted` saves `operativeDeletedNotice({ person, actor, roster, newRowEachTime: false })` (with the owner): the same rows and ids as today. New is `relatedId`, the deleted person's id, as §13 says; no screen reads it. When a delete stops half way the notice is still sent, as today (with the owner).
11. **The person's Operatives and Managers rows** (P480): `PersonRosterRows` in `Rulebook+FormerPeopleWrites.swift` becomes `personRosterRowsReadPlan`, `personRosterRowBelongs` and `personRosterRowLink`. The same rows in every case compared. A failed read still stops the delete (with the owner). `idSpellings` stays for the bookings.
12. **Wait, with the owner:** the iPhone's own words before a delete (`ManageUsersView.swift`, `OperativesView.swift`): do not take `deleteUserQuestion` (P483) yet. "All bookings will be reassigned to the super admin" is not true.
13. **Wait, with the owner:** "Resend sign-up email" (P694). `pickOpenInvitation` is the website's way; the iPhone writes a new invitation and closes the earlier ones.
14. **Trades of a variation** (P590): `VariationTrades.mergedPickerOptions` becomes `variationTradeOptions(customTrades)` and `VariationTrades.standard` reads `VARIATION_STANDARD_TRADES`; the same 20. Before that, compare on a phone two own trades that differ only by an accent: the script orders names as the website does.
15. **Labour lines** (P594, P596 a): in `VariationEditorSheet.commitLabour` the search for the same trade is `variationLabourTwin(lines, trade)`, and `.merge` is `variationLabourMergedLine(existing, added)`; `VariationCrewHours.total` stays for the composer. Same hours, same words. "Add separate" stays as it is.
16. **A material without a quantity** (P595): `commitMaterial` reads `variationMaterialQuantityTyped(quantity)`; still "1".
17. **Unit from the material list** (P593): `formUnit(for:)` becomes `variationMaterialUnitFor(defaultUnit)`. Same answers.
18. **Site audit photos** (P131 b, P130 f): `SiteAuditMediaProcessor.uploadMaxPixelDimension` and the 0.72 in `uploadSiteAuditImage` read `SITE_AUDIT_PHOTO_SPEC`; `SiteAuditPDFBuilder.photosNotDrawnNotice` becomes `siteAuditPhotosNotLoadedText({ photos, notLoaded })`. Same words. Leave personal audits and the date on the photo as they are (with the owner).
19. **"Line manager adjustments"** (P759): in `TimesheetManagerAdjustmentSummaryCard` the heading, the sentence and the rows for expenses and price work read `TIMESHEET_ADJUSTMENTS_HEADING`, `timesheetAdjustmentsSummary(managerName)` and `timesheetEntryAdjustmentRows({ expenseEntries, priceWorkEntries, currency })`. Same rows, same words. The rows for days stay as they are (with the owner).
20. **Under a grey "Generate Timesheet"** (P765): the four texts in `MyTimesheetView` become `timesheetGenerateLockedText({ signed, lineManagerSigns })`. Same words, in the same cases. Do not add the website's lines for a changed sheet (with the owner).

`minimumIosBuild` not needed.

For Android, the same rules:

- `leaveDecisionPeerNotices` gives the new ids by itself; an app that builds the key with `lineManagerPeerNoticeKey` passes `leave`.
- **Payment runs** (P788): draw `paymentRunMonthCoverage` under the two date ranges; null draws nothing. The two lines of the PAYE payday card from `payePaydayPendingChange` and `payePaydayShortMonthNote`; the sentence of the first is with the owner.
- **"Book yourself in"** (P774): give `selfBookingPlaceSearch` the lists the page shows: `locations` from `enabledScheduleLocations` (none for somebody who may book jobs only), the person's own live jobs, all live jobs. Projects and small works stay two lists, so the booking keeps the right kind. The headings always stay; `ownJobsMessage` stands under "My projects and small works" when it is there.
- **Qualification library** (P751): when the library is loaded from the server, give the ids of every stored document to `starterQualificationWrites` and create what it answers, `timestampFields` as Timestamps, at most 500 in a batch. Never from a cached or failed read. The server takes it from a manager or an admin only (for everyone else skip it, and show no message). Do not write `starterQualificationLibraryVersion` on the company: nothing reads it.
- **People lists** (P350): Operatives: `peopleSearch` over the tab's people, then `peopleFilter` with `PEOPLE_FILTER_SHEETS.operatives` (`pending` true on the Pending tab). Manage Users: `peopleSearch`. Managers: `peopleFilter` with `PEOPLE_FILTER_SHEETS.managers`, no search box. `mobileNumber` is the profile's own. `startDateText` is the staff record's start date as Android writes a medium date ("12 Jan 2026"), on the company's day. `dayRate` and `hourlyRate` as `readStoredRates` gives them (one of the two, never both stored amounts), and only when this viewer may see them on this page (`canViewPersonPay` without `timesheetReview`), else null: load no pay for the filter. Nobody left after a search: "No matches for “ann”".
- **After a line manager signs** (P671): once the signature is saved, `timesheetSignedNotices(...)` gives the rows, ready to save with `id`; days on the company's calendar, `signedAtMs` the stored `managerSignedAt`. Save the person's row (`timesheet_signed_by_manager`). The rows of the other line managers wait for the owner: `otherLineManagersOpenSheet` says whether they open the sheet.
- **"Operative deleted"** (P481): keep the person as they were before the delete and give them to `operativeDeletedNotice`. Null: send nothing. Which `newRowEachTime` is with the owner; until then send it with false, as the iPhone does (with true, the app makes the id of each row).
- **The person's rows** (P480): read both lists as `personRosterRowsReadPlan` says, from the server, keep what `personRosterRowBelongs(row, { ids, email })` accepts (each row once; `email` is the one shown on the screen, else the stored one, in lower case; it decides what is deleted, so never a blank one's match), and give them to `userDeleteWrites` as `{ id, email, userId: personRosterRowLink(row) }`. For a manager with the Operatives permission `managerRows` stays empty: only admins delete those. What to do when one of these reads fails is with the owner.
- **"Delete user?"** (P483): `deleteUserQuestion(person)` has the website's words. The words for every app are with the owner.
- **"Resend sign-up email"** (P694): `pickOpenInvitation(rows)` with `createdAt` in milliseconds, over the rows of `invitationListConstraints`; null: `RESEND_NO_OPEN_INVITATION_MESSAGE`. Whether every app sends the last invitation again, as the website does, is with the owner.
- **Trades** (P590): the picker is `variationTradeOptions` of `parseVariationTrades`, then "Custom trade…". Save a typed trade with `variationTradesWriteFields` only when the list does not have it, in any letter case. When it is saved, at once or with the variation, is with the owner.
- **Labour** (P594, P596 a): on "Add", not while a line is being edited, ask `variationLabourTwin(lines, trade)`. With an answer, offer "Add separate" (a new line at the end, as typed) and "Merge" (put `variationLabourMergedLine(existing, added)` in the place of the line with that id). The words of the warning are with the owner.
- **Materials** (P595, P593): the quantity is `variationMaterialQuantityTyped(typed)`, then `variationMaterialQuantityError`. A material picked from the company's list starts with the unit `variationMaterialUnitFor(defaultUnit)`. Custom and subcontractor lines start with the quantity "1" in the box, and a blank one is refused (`variationCustomLineError`, `variationSubcontractorLineError`).
- **Site audits** (P131 b, P130 f): store a photo of a job's audit as a JPEG of `SITE_AUDIT_PHOTO_SPEC`, never enlarged. Personal audits keep what Android does now. After making the PDF show `siteAuditPhotosNotLoadedText`; `photos` counts the items with a photo.
- **"Line manager adjustments"** (P759): the entries are those of `parseTimesheetEntries(sheet)`, never the stored rows: the stored `managerDecision` is not always the decision that counts. Show the card when the line manager signed, `timesheetEntryAdjustmentRows` has rows and the line manager declined or edited no day. With a changed day the list would not be complete, and what to say about days is with the owner; the lines themselves already show the old and the new amount (`timesheetLineAmountShown`).
- **Under a grey "Generate Timesheet"** (P765): `timesheetGenerateLockedText` when `signedTimesheetActions(change).mayGenerateInvoice` is true and the sheet is not fully signed. After a change, or with late extras waiting, keep Android's present text until the owner answers.
- **People of a deadline** (P631, P632): nothing yet. The website and the iPhone list different people first; with the owner.

## New rulebook sections

- 1.178.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
