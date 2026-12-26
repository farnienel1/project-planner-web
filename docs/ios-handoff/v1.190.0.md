# iOS follow-on — rulebook 1.190.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.189.0 → 1.190.0
Packed hash: cac4216fdd6660de79b78acffa49a76fc25b16ab4b3711ea0887476de00f8d20
Rulebook sha256: 27d86cd9bf783837579d5f53bed016dd8876d3d224caad7fedcc89c2d932eba1
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d6feabf81290d3c2dc6e19ecbaacdb47fb9a69b5ce1c89661782e60fd5df8aea
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: DEADLINE_KEPT_PERSON_SUBTITLE, HEALTH_SAFETY_ISSUABLE_TEXT, KEPT_ON_DEVICE_DAYS, LEAVE_DECISION_CLOSED_MESSAGE, OFFLINE_SYNC_RESULT_DETAIL_LEFT_COMPANY, OFFLINE_SYNC_RESULT_DETAIL_WAITED_TOO_LONG, RESEND_INVITATION_REFUSALS, SITE_AUDIT_EDIT_NO_ITEMS_MESSAGE, STORED_DATE_UNREAD_MESSAGE, TIMESHEET_DECLINED_ENTRY_AGAIN_NOTICE_TITLE, TIMESHEET_DECLINED_ENTRY_CHANGED_NOTICE_TITLE, TIMESHEET_ENTRY_AMOUNT_MAX_MESSAGE, TIMESHEET_EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS, TIMESHEET_EXPORT_EMAIL_RETRY_MAX_WAIT_MS, VARIATION_MATERIAL_SUGGESTION_LIMIT, WAITING_CHANGE_MOMENTS, bookingGroupIdForSave, bookingReplaceSignedTimesheetQuestion, dateOffCalendar, deadlineFormKept, doneInstantMs, employmentTypeChangeUnread, healthSafetyCategoryText, jobReadIds, keptChangeDecision, leaveDecisionState, newInvitationMessage, payRunListStartDayKey, recordDatesOffCalendar, resendInvitationPlan, retryAfterMs, sensitiveProfileChangeFields, settingsWithMyChanges, timesheetDayAdjustmentRows, timesheetDeclinedEntryNotices, timesheetExportEmailRetry, timesheetExportTaxNumbersUnreadText, timesheetIsEmpty, timesheetLateExtrasDecidable, timesheetNotSavedAfter, timesheetNotSavedMessage, timesheetReviewAmountTyped, timesheetRowsSaved, variationHoursText, variationMaterialSuggestions, variationNewLabourHours, waitingChangesKeptText, waitingChangesPlan, worksCards
Exports removed: TIMESHEET_ENTRY_AMOUNT_TOLERANCE
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidLastRules.samples.ts, lib/canonical/androidLastRules.test.ts, lib/canonical/annualLeaveBalance.ts, lib/canonical/bookingSavePlan.ts, lib/canonical/bookingTombstones.ts, lib/canonical/bookings.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/clientErrors.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/deadlinePeople.ts, lib/canonical/figureDates.ts, lib/canonical/healthSafetyDocumentSearch.ts, lib/canonical/healthSafetyUploads.ts, lib/canonical/holidayDocument.ts, lib/canonical/index.ts, lib/canonical/inviteAccept.ts, lib/canonical/jobManagers.ts, lib/canonical/keepingWork.samples.ts, lib/canonical/keepingWork.test.ts, lib/canonical/keptChanges.ts, lib/canonical/leaveDecisions.ts, lib/canonical/notificationPreferences.ts, lib/canonical/offlineSyncResults.ts, lib/canonical/orgMembership.ts, lib/canonical/ownQualificationReminders.ts, lib/canonical/ownTimesheets.ts, lib/canonical/payRate.ts, lib/canonical/payeClaimReviews.ts, lib/canonical/payeOvertime.ts, lib/canonical/paymentRuns.ts, lib/canonical/payrollPolicySchedule.ts, lib/canonical/peopleDocuments.ts, lib/canonical/resendInvitation.ts, lib/canonical/scheduleSources.ts, lib/canonical/sensitiveProfile.ts, lib/canonical/settingsChanges.ts, lib/canonical/siteAuditEdit.samples.ts, lib/canonical/siteAuditEdit.test.ts, lib/canonical/siteAuditEdit.ts, lib/canonical/storedInstants.ts, lib/canonical/taskEdit.ts, lib/canonical/taskRules.ts, lib/canonical/tidyUps.samples.ts, lib/canonical/tidyUps.test.ts, lib/canonical/timesheetAmountEdit.ts, lib/canonical/timesheetEntryRows.ts, lib/canonical/timesheetExport.ts, lib/canonical/timesheetLateExtras.ts, lib/canonical/timesheetLoadedSheet.ts, lib/canonical/timesheetManagerChanges.ts, lib/canonical/timesheetNotices.ts, lib/canonical/timesheetPayrollLines.ts, lib/canonical/timesheetPeriod.ts, lib/canonical/timesheetReviewerUndo.ts, lib/canonical/timesheetSavePlan.ts, lib/canonical/timesheetSmallFaults.samples.ts, lib/canonical/timesheetSmallFaults.test.ts, lib/canonical/timesheetUndoDecision.test.ts, lib/canonical/toolboxTalkLibrary.ts, lib/canonical/twoPeopleSave.samples.ts, lib/canonical/twoPeopleSave.test.ts, lib/canonical/uploadsAndWords.samples.ts, lib/canonical/uploadsAndWords.test.ts, lib/canonical/variationHourShortcuts.ts, lib/canonical/variations.ts, lib/canonical/worksCards.samples.ts, lib/canonical/worksCards.test.ts, lib/canonical/worksCards.ts, lib/canonical/worksLists.ts
Done when:
- [ ] Packed hash in iOS equals cac4216fdd6660de79b78acffa49a76fc25b16ab4b3711ea0887476de00f8d20
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 27d86cd9bf783837579d5f53bed016dd8876d3d224caad7fedcc89c2d932eba1)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.190.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.190.0

More of the smaller faults of the owner's list of 26 Dec: timesheets, exports and the variation form; work that got lost or was saved over; job pages, site audits, stored dates and tidy-ups.

- **One penny is a change** (§8, point 6): `timesheetEntryAmountEdit` compares pennies; `TIMESHEET_ENTRY_AMOUNT_TOLERANCE` removed; new `timesheetReviewAmountTyped` ("Enter an amount of 0 or more."). Pay change, for new decisions only; nothing stored is re-priced.
- **Export** (§8, points 10 to 13): sheets left out while it ran are named (`notSigned`, `missing`), people whose tax numbers could not be read are named (`timesheetExportTaxNumbersUnreadText`), the website sends links when the PDFs are too large, and new `timesheetExportEmailRetry` (Android P651) says when to ask the email service again.
- **Declined, then added again or changed** (§13, points 14 and 15): new `timesheetDeclinedEntryNotices`.
- **An entry without a date keeps none** (§8, point 18): `timesheetSavePlan`.
- **Line manager adjustments** (§8, point 20): new `timesheetDayAdjustmentRows`; the website shows the iPhone's rows.
- **The signed sheet of a login from before** (§8, point 22): `ownTimesheetPerPeriod` with `sheet`, new `timesheetIsEmpty`.
- **✓ ✕ ⚙ on late extras until the export** (§8, point 29): new `timesheetLateExtrasDecidable`.
- **Hours in one way** (§22, point 26): the "already on this variation" question (1.187.0) uses `variationHoursText` too, so 7.25 no longer reads 7.3.
- **Small ones on the website** (points 17, 19, 30): "Cancel changes" shows at once, hours only for a day with two overtime rates, and "Original:" keeps the amount the person entered.
- **The variation form** (§22, points 25 to 27): new `variationNewLabourHours`, `variationHoursText`; `variationLabourMergedLine` on the website; an old "1-" is refused until a number is typed.
- **Moved from the website, unchanged, for Android** (points 4, 8, 24): new `bookingReplaceSignedTimesheetQuestion`, `payRunListStartDayKey`; `timesheetDecisionsApply` takes `{ viewerIsReviewer }`.
- **Deploy:** nothing. No rules, index or function change; no migration; no new stored field. No signed or exported figure changes by itself.

---
- **The first decision on a leave request stands** (§9, point 34): new `leaveDecisionState`, `LEAVE_DECISION_CLOSED_MESSAGE`. The second manager is told and nothing is written; the same when the days were changed meanwhile. Website; phones follow.
- **A RAMS keeps its review date and attached titles** (§39, point 55, website only).
- **A task is not completed over a checklist item a colleague just added** (§34, point 38): `taskEditFields` `refusal`, `TASK_COPY.errors.checklistChanged`.
- **Editing a deadline keeps the people and the site audit the form cannot offer** (§23, points 39, 40): new `deadlineFormKept`, `DEADLINE_KEPT_PERSON_SUBTITLE`. (A sub contractor booking already kept the name.)
- **A timesheet save says what was not saved** (§8, point 41): `timesheetSavePlan` `notSavedShown` and `notSaved`, new `timesheetRowsSaved`, `timesheetNotSavedAfter`, `timesheetNotSavedMessage`. The notice stays until it is closed or that same thing is saved.
- **Only the changed tax number is written** (§1, §12, point 43): new `sensitiveProfileChangeFields`. My profile writes name and mobile only when changed.
- **A settings page saves only what was changed on it** (§1, point 44): new `settingsWithMyChanges`. Website: material cut-off, annual leave, company details, warnings, payment runs, My Schedule options, My notifications.
- **Switching the payment run type keeps what was typed** (§4.5, point 54), in Settings and in organisation setup.
- **Work waiting on a phone is kept when the app signs somebody out** (§2, §29, point 46, Android P829): new `waitingChangesPlan`, `keptChangeDecision`, `waitingChangesKeptText`, `KEPT_ON_DEVICE_DAYS`, and two reasons on the "Not synced" page (`waitedTooLong`, `leftCompany`). Phones only.
- **An email that points to an account that is gone can be invited** (§11, point 60, website only).
- **People booked together on the website are one group** (§5, point 61): new `bookingGroupIdForSave`.
- **"Resend sign-up email" makes a new invitation when none is open** (§11, point 63): new `resendInvitationPlan`, `newInvitationMessage`, `RESEND_INVITATION_REFUSALS`.
- **Two answers for the phones** (§2, §26, points 45, 64): My Schedule may show a booking still waiting to be sent; a personal site audit waits for a signal under the same name as a job's, `site_audit.submit`.

Deploy notes: hosting only. No Firestore rules, Storage rules, index or Functions change, and no migration.
- **Other Health & safety documents** (§24): the website's "Add Trade / Site Doc" asks for the category (Trade or Site Wide) and "Issuable to client", and the list shows them. A document the website saved before was always stored as not issuable; it stays so. New `healthSafetyCategoryText`, `HEALTH_SAFETY_ISSUABLE_TEXT`.
- **The photos of a saved site audit** (§29): the website's Edit adds, replaces and takes off photos. `siteAuditEditError` refuses an audit left with no photo.
- **Materials offered while typing on a variation** (§22): on the website too. New `variationMaterialSuggestions`, `VARIATION_MATERIAL_SUGGESTION_LIMIT`.
- **"Qualification reminders"** (§34): on the website's Tasks page too, for an operative's own.
- **The talk library** (§39): the website shows what a talk is for, "Approved" or "Draft", and "Your upload". New `toolboxTalkPickerRow`.
- **Searching RAMS and other documents** (§24): on the website too.
- **Storage rules tests** run on GitHub for every change (`web-ci.yml`, job `storage-rules-tests`).
- **A stored date that no calendar has** no longer stops a whole list (§1): bookings, manager site bookings, annual leave, timesheets, deadlines, pay rates, tasks, members, notices and overtime reviews read past it. Pay figures do not: the reports, the Snapshot, a pay rate save and a timesheet's signature stop and say what could not be read. A signature or an export at such a time still counts. New `recordDatesOffCalendar`, `employmentTypeChangeUnread`, `dateOffCalendar`, `doneInstantMs`.
- **Which jobs a person may load** (§17): new `jobReadIds`.
- **Job cards** (§21): new `worksCards`, the whole list in one go. Same figures and words.
- **A company switched while an audit uploads** (§29): the audit is saved, stays out of the other company's list, and keeps its day in its own company's time zone.
- **Private pay switched on while a rate is typed** (§8): the rate and its history are saved together.
- **Tidy-ups:** Cancel changes puts back every entry that shares an id (`beforeEntries`); a time the clock change skips is after the gap everywhere (`wallTimeInZone`); the website's overtime reopened notice has a fixed id for each change.
- **Add user, a former person** (§16): the website also passes the `sameEmailUserIds` an account stores, so an id a colleague goes by only there is not linked to somebody else (found by the Android review).

## iOS work for 1.190.0

More of the smaller faults of the owner's list of 26 Dec: timesheets, exports and the variation form; work that got lost or was saved over; job pages, site audits, stored dates and tidy-ups.

For the first iPhone update after launch, unless a line says that the sync alone brings it.

**iPhone, part a**

1. **4** `BookingStore.swift` l.547 and l.558, `ManagerScheduleStore.swift` l.370 and l.379: ask with `bookingReplaceSignedTimesheetQuestion` BEFORE the Replace is written (same sheets as `BookingReplaceNotices.warnIfOnSignedTimesheet`); Cancel writes nothing and shows `nothingSavedMessage`. Drop the warning afterwards.
2. **6** The sync brings the penny rule (`Rulebook+Timesheets.swift` l.322, `InvoicingView.swift` l.9381). The ⚙ box takes its answer and words from `timesheetReviewAmountTyped`.
3. **8** `Rulebook+TimesheetSaves.swift` l.87: pass `{ viewerIsReviewer: true }` on the reviewer's page, for the TOTALS only. Put it in the memo key too.
4. **10, 11** `PayInputsLoad.swift` l.319: pass `skipped` reasons `notSigned` / `missing` and `taxNumbersUnread`.
5. **13** `AppEmailClient.swift` (`timesheetExport`): ask `timesheetExportEmailRetry` after an export email that was not sent; wait, then once more with the same request id. It sends through a callable function, so check how that says 429 and a server fault before mapping them to `status`.
6. **14, 15** After the person's save of price work or expenses: write the rows of `timesheetDeclinedEntryNotices` with `notificationCreateFields`, as `NotificationService.swift` l.1404 does. `before` is the loaded sheet, `after` the saved one.
7. **18** Comes with the sync (`timesheetSavePlan`). Nothing to pass: keep giving the loaded sheet as today.
8. **20** `TimesheetManagerReviewSupport.swift` l.786: rows from `timesheetEntryAdjustmentRows`, then `timesheetDayAdjustmentRows`. Same rows as today; the Swift copy goes.
9. **22** My Timesheets list: `ownTimesheetPerPeriod` with `sheet`; open the listed one.
10. **24** Weekly report / timesheet period lists (`TimesheetPayrollPolicy.swift` l.133): leave out runs that end before `payRunListStartDayKey`; a run with a stored sheet stays.
11. **26** `VariationDetailView.swift` l.469 and `VariationEditorSheet.swift` `formatHours`: `variationHoursText`.
12. **25, 27, 29, 30** the iPhone is already so. It could call `variationNewLabourHours`, `variationMaterialQuantityTyped(typed, storedText)` and `timesheetLateExtrasDecidable` in place of its own. An emptied box on an old "1-" still becomes 1 on the iPhone; with the stored text it is refused.

---

**Android, part a**

- 4 `bookingReplaceSignedTimesheetQuestion({ dayKeys, sheets })`. 8 `timesheetDecisionsApply(sheet, { viewerIsReviewer: true }).inTotals`. 24 `payRunListStartDayKey({ createdAt, storedDayKeys, timeZone })` (createdAt in any stored shape).
- 6 `TIMESHEET_ENTRY_AMOUNT_TOLERANCE` is no longer exported (no Kotlin file on Android main names it). The box: `timesheetReviewAmountTyped(typed)`.
- 11 `timesheetExportSummaryMessage({ …, taxNumbersUnread: names })`. 10: two more skip reasons, `notSigned` and `missing`.
- 13 `timesheetExportEmailRetry({ status, retryAfter, sends, nowMs })`: `sends` is 1 after the first try; `status` null for no answer.
- 14, 15 one function for both: `timesheetDeclinedEntryNotices`. `timesheetSubmittedRecipients` still answers nobody for a self-signed person.
- 18 `timesheetLoadedSheet` still fills in the moment of reading for a row without a date (it is shown so); `timesheetSavePlan` leaves it out again. Give it the loaded sheet and the stored document id: an old row without an id is known by that id.
- 20 `timesheetDayAdjustmentRows` after `timesheetEntryAdjustmentRows`. 22 give `sheet` on each row. 29 `timesheetLateExtrasDecidable`.
- 25 `variationNewLabourHours(variationHourShortcuts(…))`, 26 `variationHoursText`, 27 `variationMaterialQuantityTyped(typed, storedText)`.

---

**iPhone, part b**

(For later, nothing is changed on the iPhone now.)
1. **34** `FirebaseBackend.decideHolidayBooking` (about 9413; from `TasksDetailView.approveHolidayRequest` / `declineHolidayRequest`) and the two cancellation answers write from the phone's own copy. Read the stored request in the transaction, ask `leaveDecisionState` with `seen` (the days on the screen), and show `LEAVE_DECISION_CLOSED_MESSAGE` when `closed`.
2. **38** Completing a task: pass the stored task to `taskEditFields` and show `refusal`; write nothing then.
3. **39, 40** `Project Planner/Views/DLScreens.swift` about line 1367: check whether a deactivated person drops off a deadline on save; use `deadlineFormKept`.
4. **43** `FirebaseBackend.swift` about 6747 and `UserStore.swift` about 2023 and 2073 write both numbers. Read the stored `private/taxIds` in a transaction and write `sensitiveProfileChangeFields` with only the typed number.
5. **45** My Schedule: goes on showing the person's own waiting booking (as today). No change; the rule now says so.
6. **46** `clearDeviceQueuesOnSignOut`: at a sign-out by the app, ask `waitingChangesPlan` (`signedOutByApp`) instead of clearing; store account and `keptSinceMs`; show `waitingChangesKeptText(count of their own kept)` under the reason. At sign-in and company switch ask it with `signedIn`: send `send`, and move `notSent` to the "Not synced" page with its `reason`. Before sending a kept edit or new record ask `keptChangeDecision`. A sign-in never removes anybody else's.
7. **54** Payment runs: the second reminder's settings are forgotten when the type is switched and back. Keep the `draft` of `paymentRunSettingsAfterModeChange`.
8. **61** No change (the group is already saved).
9. **63** `createNewInvitation` and `sendSignUpEmailToUser` (`ManageUsersView.swift` about 5000 to 5130): when no open invitation is found ask `resendInvitationPlan` (with `usedAt` of the invitations and `createdAt` of the pending user). Today the iPhone makes a new one also for somebody who joined with an account from another company, and for a manager who cannot see an admin's open one; and its new invitation has no line manager, pay or trade. No earlier links need closing then: none is open.
10. **64** `PersonalSiteAuditCreateView.submit`: keep the audit in `SiteAuditOfflineStore` when there is no signal, action `site_audit.submit`.

**Android, part b**

- **34** `LeaveDecider`: use `leaveDecisionState` (with `seen`) and the shared message in place of `leave_decision_no_longer_waiting`.
- **38** `TaskEditor.complete` already refuses; take the words from `refusal`.
- **41** `timesheetSavePlan` `notSaved` + `timesheetNotSavedMessage`, with a way to close it; pass what is still shown as `notSavedShown`. An empty list is never sent: the key is left out.
- **43** `sensitiveProfileChangeFields`, as iPhone step 4.
- **45** §2 text above; `offlinePendingBookingOverlay` with `userId`.
- **46** `OfflineSyncControl.clearOnSignOut` / `signOutBlocked`: as iPhone step 6. `forcedSignOutText` of P829 is `waitingChangesKeptText(count)`.
- **54** check the second reminder as on the iPhone.
- **61** nothing: `bookingSavePlan` gives the same id as before (it now calls `bookingGroupIdForSave`).
- **63** `resendInvitationPlan` (`everythingRead`: false when a read was refused; pass `usedAt` of the invitations and `createdAt` of the pending user, in milliseconds), `newInvitationMessage`, `RESEND_INVITATION_REFUSALS`; `newRecordSaveOutcome` for the save. `createdAt` is passed through as given.
- **64** the name is `site_audit.submit`. `personal_site_audits.save` stays unlisted (changing one already saved is online only).

**iPhone, part g**

1. `Core/Rulebook+JobAccess.swift` (`refreshOperativeJobIds`, `jobDocumentIds(enforced:)`, `updateOperativeJobIds`): take the ids from `jobReadIds`. While `enforcedReads` is off keep giving it no tasks and deadlines (owner decision 20 Dec).
2. Job lists (projects, small works, clients): ask `worksCards` once for the list instead of one call per card.
3. `VariationEditorSheet.swift` `materialSuggestions`: `variationMaterialSuggestions` in place of `rankMaterialRecords` + `formUnit(for:)`. Keep the cached search when the list is long.
4. `ProjectHealthSafetyView.swift` `filteredRamsDocuments`, `filteredOtherDocuments`: `healthSafetyDocumentSearch`. The list's category text: `healthSafetyCategoryText`.
5. `TasksDetailView.swift` `qualificationExpiryBannerItems`: `ownQualificationReminders`.
6. `NotificationService.notifyOvertimeLineReopened`: `overtimeReopenedNotifications` with one `changeId` for each change.
7. The edit of a saved audit still writes the whole audit from the phone (`SiteAuditView.swift` `submitAudit`, the upload queue): `siteAuditEditFields` with `itemsOpened` / `itemsNow`, so a colleague's change stays.
8. 183: before a figure, a pay rate save, a signature or an export, ask `recordDatesOffCalendar` and `employmentTypeChangeUnread` as the website does (Weekly report, Payrun Snapshot, timesheet page, pay rate save); a true answer is a failed read, with the words the screen has for one.
9. A stored `beforeEntries` on `reviewerBookingEdits` rows must survive a phone save (it writes the map as it read it).

**Android, part g**

- 183: ask `recordDatesOffCalendar(collection, data)` on the stored fields of every record a pay figure is worked out from, and `employmentTypeChangeUnread(person)` on the parsed person; true means the read failed. A loaded sheet carries `datesUnread: true` when one of its days is such a date: show it without figures, do not sign or export it. `documentInstantMs` and `bookingDateMs` give null and `holidayDocumentDayKey` gives '' for a date no calendar has; `timesheetTimestampMs` gives the calendar's last instant for one past it (signed stays signed); `deadlineListSavePlan` saves the new deadline and leaves the other as stored. No change of shape.
- 184: `jobReadIds(viewer, context)` with the viewer of `jobAccess` and the context of `visibleJobs`. `OrganizationData.kt` `jobPlan` passes only the bookings' jobs today; it needs tasks, deadlines and own manager days too.
- P836: `siteAuditEditError` now refuses `next.items` left empty when the audit had items. Give it the items as they stand.
- `variationMaterialSuggestions` can replace `MaterialSuggestions.rank` in `VariationEditorController.kt`.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.190.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
