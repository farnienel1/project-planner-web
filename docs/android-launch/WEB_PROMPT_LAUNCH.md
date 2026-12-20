Task: the rulebook releases Android still needs before its Google Play submission on Sun 27 Dec 2026. Every item below is a rule the iPhone works out in Swift (and web often in app code) that the Android app may not copy: Android runs the packed rulebook (lib/canonical → dist/canonical-business.js) through RulebookEngine, the twin of iOS CanonicalBusinessEngine.swift, and writes no business rule in Kotlin. Each feature below is built or half-built on Android and stays off until its export ships.

Checked against web main b77b56c (rulebook 1.131.0, manifest 2,755 exports). Anything already in 1.131.0 is left out (list at the end).

HOW TO WORK (web's own process)
- Each release: own branch, one PR, independent review, minor version bump with a changelog entry in docs/RULEBOOK.md, npm run build:canonical, manifest updated, ruleCalls fixtures in cross-platform-contract.json, tests in canonical.test.ts, the 4-factor table in the PR body, iOS hand-off with npm run rulebook:handoff. Do not merge without the owner. Do not change project-planner-ios or project-planner-android.
- iOS must keep working: add exports; change an existing export only where an item says so, keep every old input working, and put any iPhone behaviour change in the hand-off.
- Plain JSON in and out. Days YYYY-MM-DD, moments ISO-8601 UTC (or epoch ms), the organisation's IANA zone (organizationTimeZone(country)), never the device's. No Intl / toLocale: words through englishText.ts. Write builders follow the §1 convention (set / update, timestampFields, serverTimeFields, withWriteMetadata). Notice builders follow holidayDecisionNotice / bookingCreatedNotices (type, title, message, relatedId, dedupeKey, recipients; row id from notificationDocumentId). Offline ids go in OFFLINE_ACTIONS.
- Before adding a function, search lib/canonical for one that already answers it; reuse it and say so.
- Where web and the iPhone differ, follow the iPhone (owner ruling 14 Dec: Android matches the iPhone), except that dates are always in the organisation's zone. Items marked OWNER need his answer: ask all of them in ONE plain-English message at the start, each with the recommended answer, and build the rest while you wait.
- Ship in this order, one release per group at least: GROUP 1 first (target: merged by Tue 22 Dec), GROUP 2 next, GROUP 3 as time allows. If a group is too big, split it, keep its order, and report what is left.
- Full background for each older P number (line numbers, all fixtures) is in project-planner-android docs/reports/ on main (read only), file named in brackets.
- Report back per release: PR link, new version, exports added (by P number), exports reused, owner answers, anything left over and why.

==================================================================
GROUP 1 — screens operatives and managers use every day
==================================================================

--- Timesheets and pay (Android: own timesheet, Review Timesheet, User timesheets, Weekly report are read only) ---

P232 — Timesheet labour lines and the signed copy (was P84, P86) [WEB_PROMPT_P84_P94.md]
Add:
(a) timesheetPayrollLines({ person, personIds, bookings, managerSiteBookings, operatives, roster, jobs, payProfile, payRateHistory, policyState, scheduleOptions, period: { startDayKey, endDayKey }, timeZone, leave }) → { lines: [{ id, bookingId, bookingCollection, dayKey, jobNumber, projectName, details, paidHours, payrollBasis, dayRate, hourlyRate, amount, isPayeDay, isOvertimeLine, isOverlapping, otMultiplier, otClockHours, otBaseDayRate, bookingPaidHours, bookingOvertimeHours, standardDayHours, bookingStartTime, bookingEndTime, bookingBreakRemoved, bookingFingerprint, bookingHasOvertimeLine, bookingOtMultiplierOverride, bookingCreatedAtMs, bookingUpdatedAtMs, scheduleOptionPlace }], shiftCount, totalHours, overtimeHours, baseAmount, overtimeAmount, calculationFailed }, plus TIMESHEET_OVERTIME_LINE_MIN_HOURS (0.05). Which bookings are the person's (labour ids + same-email operatives) is decided inside. Reuse payrollHoursResult, payrollMultipliedHours, payrollLineClockRanges, payrollDayRateHours, timesheetLeaveLines, overlappingBookingIds, overtimeBookingFingerprint. (timesheetLiveLinesFromBookings carries no hours or pay, so it is not this.)
(b) signedTimesheetChangeForPeriod({ sheet, person, roster, period, timeZone, liveLoaded, payLoaded, ...(a)'s inputs }) → signedTimesheetBookingChanges folded with timesheetChangesWithLateExtras and signedTimesheetChangesWithPayMarker, or null for an unsigned sheet; and TIMESHEET_CHANGE_SCAN_RUNS = 6. Android uses it to lift its hold on ✓ / ✕ for sheets with operativeSignedBookings.
(c) timesheetSignedSnapshot({ sheet, lines, reviews, approver: { userId, name }, approvedAtMs, selfSigned, policy, timeZone }) → { override (the stored weeklyReportOverride map), timestampFields } or null when not fully approved; used by self-sign, counter-sign and export.
iOS: Core/TimesheetPayrollCollector.swift, Core/Rulebook+TimesheetLineEdit.swift, Core/Rulebook+SignedTimesheetChanges.swift (SignedTimesheetChangeContext), Core/TimesheetWeeklyReportOverrideBuilder.swift. Web today: lib/timesheets/timesheetPayrollCollector.ts, timesheetBookingChanges.ts, weeklyReportOverride.ts.
Fixtures: a PAYE and a self-employed person over one pay run with a day-rate booking with overtime, an hourly booking, a manager site booking, a booking under a former id, two overlapping bookings, a PAYE day, overtime under 0.05 h, annual leave, a mid-period rate change and a working-hours change (lines as iOS gives them; run web's collector on the same input and stop on any difference); (b) a signed sheet whose booking moved, late extras only, bookings not loaded; (c) self-signed, counter-signed with a struck line and a revised expense, a re-applied review.

P234 — Your own timesheet: save, money entry, sign (was P85, P87, P90 timesheet part, P22 items 19–21) [WEB_PROMPT_P84_P94.md, MORNING_PROMPT_P20_P35.md]
Add:
(a) timesheetDocumentWriteFields(sheet) → the stored map with timestampFields (signatures, entry dates, approvedAt, exportedAt).
(b) timesheetSavePlan({ stored, loaded, next, writerUserId, writerIsReviewer, subjectHasLineManager, organizationId, timeZone }) → { update, deleteKeys, serverTimestampFields, timestampFields, refusal }: owner / reviewer key split, the freeze after the line manager signs (late extras only until export), the late-extras rows the reader skipped, the reviewer's entry rows (id, amount, managerDecision, managerRevisedAmount, reviewFingerprint), operativeSignedBookingsAt as server time, signature keys stored as Timestamps (operativeSignedAt / managerSignedAt), and the refusal sentence.
(c) timesheetSignOffWriteFields, timesheetStatusWriteFields, timesheetExportWriteFields and timesheetRevisionCreateFields also name their serverTimestampFields / timestampFields (revisionCreatedAt is server time: firestore.rules requires request.time).
(d) Notices: timesheetSubmittedNotice({ subject, recipientId, periodStartDayKey, timeZone, revision, signedAtMs }) ("Timesheet needs sign-off" / "{name} submitted a timesheet that needs your signature."), bookingHoursChangedNotice({ owner, booking: { id, dayKey, jobNumber }, removed }) ("Hours changed" …), timesheetPeerSummaryText({ subject, periodStartDayKey, periodEndDayKey, timeZone }), and personSignatureName(user) (first name + surname, else the email; the one name rule for these and P235/P79).
(e) timesheetsLandingIsAdmin(user), jobNumberSuggestions(jobs, query) (up to 6, money entry's job number field), TIMESHEET_LOOKBACK_PERIODS = 24.
iOS: Views/InvoicingView.swift (saveToCloud, asFirestoreMap, baseFirestoreMap, applySignOff, TimesheetMoneyEntrySheet, L83 / L4922 admin check, L8930 job numbers, L2345 look-back), Core/Rulebook+TimesheetLateExtras.swift (lateExtrasForWrite), Core/NotificationService.swift (notifyTimesheetSubmitted, notifyBookingHoursChangedByOwner), Core/TimesheetSignatureNotices.swift. Web today: lib/timesheets/timesheetStorage.ts, timesheetNotifications.ts, lib/overtime/overtimeData.ts.
Fixtures: owner's first save; owner's save after signing; reviewer's save with decisions; owner's save after the line manager signed (late extras only); a no-change save (empty update); each notice for a named person and one with no names, with and without a job number; a peer summary inside one month and across two. Check the plans against the timesheet block of firestore.rules in the rules tests.
OWNER (recommended answer in brackets): Q54 sign/export time from the device clock or the server [device, as today]; Q55 "Hours changed" name with no first name [email]; Q56 pay-run dates in notices and export email ["1 – 15 Nov 2026", organisation zone].

P233 — Review Timesheet ⚙: a manager changing an amount
Add timesheetReviewAmountEdit({ sheet, entryId, newAmount, reviewer, stored }) (name your choice) → the entry's review write (managerRevisedAmount, managerDecision, reviewFingerprint, extraEntryReviews fields) and what follows the save (re-review needed, notice, signed-copy re-apply), i.e. web's extraReviewAfterSave as one rule.
iOS: Views/InvoicingView.swift (OperativeTimesheetReviewView, ManagerTimesheetSignOffView), TimesheetManagerReviewSupport.swift. Web today: lib/timesheets/managerReviewSave.ts.
Fixtures: revise a price-work amount before sign-off; revise an expense after the person signed; revise back to the original amount; a reviewer who is not the line manager (refused).

P235 — Timesheet export by email and the PDF (was P88, P93 export part, P22 items 22–23) [WEB_PROMPT_P84_P94.md]
Add: timesheetExportStampDecision({ stored, nextVersionExists, weeklyReportOverride }) → missing | already-exported | superseded | late-extras-waiting | stamped; timesheetExportRunGroups(sheets) → [{ periodStartDayKey, periodEndDayKey, sheetIds }] in send order; timesheetExportEmailData({ runs, timeZone, files }) → { weekTitle, paymentRunStamp, timesheetCount, downloadLinks }; EMAIL_ATTACHMENT_LIMITS { maxFiles: 80, maxBytes: 10 MB } and the retry rule (one request id reused on retry); timesheetExportSummaryMessage(input), TIMESHEET_EXPORT_RECOVER_HINT, timesheetExportedPdfRebuilt(sheet), TIMESHEET_EXPORT_REBUILT_CONFIRM_MESSAGE, timesheetExportRebuiltNote({ atMs, timeZone }); timesheetRateChangeNotes(input), timesheetPdfFileName and the PDF's ordered fields (meta labels, columns, total label) as data; the export pay-gate line from P236's payInputsGate (use 'export').
iOS: Core/FirebaseBackend.swift (stampTimesheetExport, runTimesheetExportStamp), Views/InvoicingView.swift (TimesheetExportHelper.deliver, exportSignedTimesheets, rateChangeNotes), Core/PayInputsLoad.swift (TimesheetExportMessages), Core/AppEmailClient.swift. Web today: lib/timesheets/timesheetStorage.ts, timesheetExport.ts, timesheetExportRun.ts, exportPayGate.ts.
Fixtures: each stamp answer; two runs sharing a start day grouped apart; summaries "nothing to export", "3 exported, 1 not sent", "stopped part-way"; the rebuilt note at a fixed instant in Europe/London and one other zone; 81 files (links, not attachments).
OWNER: Q58 export of a superseded version [refuse, as iPhone]; Q66 several pay runs [one email per run, as iPhone].

P236 — Weekly report: Generate (Excel + PDF) and the pay gate (was P89, P93) [WEB_PROMPT_P84_P94.md]
Add: weeklyReportSections(input) → [{ key, title, icon, columns, rows, totalRows, empty }] for every section in order (Warnings Summary, Project Breakdown, Sub Contractors, Annual Leave, Manager / Admin Additional Schedule, PAYE overtime, Price Work, Expenses, Pay Summary), built on weeklyReportPayRows / LeaveRows / PayeOvertime / TimesheetFeed and P232's lines; weeklyReportFileName({ periodStartDayKey, extension }); weeklyReportPeriodText({ startDayKey, endDayKey, timeZone }); weeklyReportGeneratedLabel({ atMs, timeZone }); weeklyReportGenerateSteps (the generate checks and their messages, in order); payInputsGate({ switchesKnown, privatePay, organizationStatus, people, use: own | person | report | export }) → { status: ready | loading | failed, message } with its sentences as constants.
iOS: Views/WeeklyReportView.swift (generateReports, buildExportSections and the row builders), Core/WeeklyReportExportBuilder.swift, Core/OwnPayOverlay.swift (PrivatePayOverlayReadiness, reportGate). Web today: lib/weekly-report/weeklyReportData.ts, weeklyReportSections.ts, reportGuard.ts, lib/pay/reportPayGate.ts, components/pay/PayStatusNotice.tsx.
Fixtures: one period with an open clash, an approved operative clash, an approved manager clash, two projects, a sub contractor, leave, a manager schedule day, PAYE overtime, price work and an expense; payInputsGate with switches unread, privatePay off, organisation failed, one person failed and one loading, all ready.
OWNER: Q57 pay-not-loaded words [iPhone's, plus web's "Waiting for pay details for {names}…"]; Q59 approved clashes [own table]; Q60 Project Breakdown [one table, iPhone]; Q61 file name [period's first day]; Q67 header period ["1 – 14 Dec 2026"].

P91 — Pay offline ids
List as onlineOnly: overtime.send, overtime.withdraw, overtime.decide, overtime.report, paye_claims.save, paye_claims.review, paye_claims.report, timesheets.save, timesheets.export, timesheets.revision, weekly_report.generate. iOS greys these in Swift (Views/Overtime/OvertimeViews.swift, PayeClaimsViews.swift, InvoicingView.swift). Fixtures: each id.

P92, P94 — Claims (price work, expenses) [WEB_PROMPT_P84_P94.md]
P92: claimEvidenceHeadingText({ kind }) → "Evidence (optional)" / "Evidence (at least one)"; the photo rule as data, PHOTO_JPEG_FIT { maxPixelDimension 2560, targetBytes 2.5 MB, qualities [0.85, 0.6, 0.45, 0.3, 0.2, 0.12], scaleSteps (0.75 then ×0.7, at most 6), minPixelDimension 480, hardMax 10 MB, stamp false } (or photoJpegFitPlan(kind)), shared with task, site audit and profile photos (P238, P131, P263). iOS: Views/Overtime/ClaimEvidenceEditor.swift, Core/StorageUploadPolicy.swift (jpegDataFittingUploadLimit). OWNER Q62 [iPhone's rule, no stamp].
P94: payeClaimReportNotice({ pdfMade, notDrawn, delivery: downloaded | shared }), payeClaimEvidencePagesText(pages). iOS: Views/Overtime/PayeClaimReportPDF.swift. OWNER Q63 [word per app], Q64 [iPhone's sentence].
Fixtures: both headings; the plan per photo kind; notices with 0 and 2 files not drawn, PDF not made; pages 1 and 3.

P97, P174, P276, P277 — Overtime pages
P97: overtimeLineView(line, look, pendingSend), overtimeEditModeInput(line), overtimePendingRequests(requests, lines, range), overtimeLineDetail(line), overtimeRequestLineText(line, booking), overtimeActionMessage(kind), and the row caption "{hours} overtime · {generated}" inside overtimeReportRows. iOS: Views/Overtime/OvertimeViews.swift.
P174: overtimeCogRateChoices(steps, storedRate | null) → { choices, selectedIndex } with one matching tolerance (iOS: the ⚙ sheet in OvertimeViews.swift).
P276: a saved-overtime-reports order, newest generatedAtMs first, as payeClaimReportsOfKind orders claim reports (iOS: Core/FirebaseBackend+Overtime.swift :126).
P277: constants for "Custom date range", "No past PAYE payruns yet.", "SAVED OVERTIME REPORTS", "Saved reports could not be loaded.", "Start", "End", "View Overtime" / "View Price work" / "View Expenses" (iOS: OvertimeViews.swift :492 / :571, PayeClaimsViews.swift :161 / :252).
Fixtures: a stored rate on a step, between steps, none; three reports out of order; each line state.

--- Annual leave ---

P299 — One reading of a cancellation request (fix to an existing export)
holidayCancellationRequested also returns true for parseHolidayDocument's record with cancellationRequested === true (or the reader keeps cancellationRequestedAt). Today a record stored with only cancellationRequestedAt shows "Cancellation requested" but leaveDecisionActions offers nothing and ownLeaveRowAction offers "Request cancellation" again. Fixtures: a stored record with only cancellationRequestedAt passed through the reader into leaveDecisionActions, ownLeaveRowAction and leaveDecisionQueue.

P300 — What 1.131.0 left in Swift around leave decisions
(a) Removing your own leave (ownLeaveRowAction → remove for a self-booker): an OFFLINE_ACTIONS id (e.g. annual_leave.remove_own; online only unless you decide otherwise), its confirmation words and the toast "Annual leave removed." (iOS HolidayStore.deleteBooking).
(b) lineManagerPeerNotice({ kind, holidayId, recipientUserId, deciderName, requesterName, startDayKey, endDayKey, timeSlot }) → the row ("{decider} approved {name}'s annual leave request. {dates}"), recipients from lineManagerPeerRecipients without the decider (iOS NotificationService.notifyLineManagerPeerAction). Same shape is reused by P234's counter-sign peer notice.
(c) holidayBookedForYouNotice (a manager books leave for someone, annual_leave.book_for_other) and the approver changing the slot of someone's approved day with its allowance check (was P63, P65 (b); iOS HolidayStore.saveBooking / changedFields).
Fixtures: a self-booker removing approved leave; a peer notice for approve, decline and cancellation approved, with two line managers; leave booked for someone.

P20, P159, P160 — Leave display (iOS Views/HolidayView.swift, Views/AnnualLeaveDashboardUI.swift) [MORNING_PROMPT_P20_P35.md items 5–10, WEB_PROMPT_P150_P166.md]
leaveStatusText(record) → { text, tone } ("Cancellation requested" / "Pending approval" / "Approved" / "Rejected"); upcomingLeave(records, todayKey) (not rejected, ends today or later) and leaveRequestsWaiting(records, todayKey) (pending, cancellation requested, or rejected ending today or later); leaveDisplaySpans(records, timeZone) → [{ ids, startKey, endKey, title, dayCount, status }] (iOS displaySpans, bookingTitle, dayCount, singleDay, canMerge); teamLeaveAway({ people, records, todayKey, soonDays: 14 }) → { awayToday, awaySoon, daysBooked }; leaveAlsoOff(request, records, people) → names (matched on assignedApprover); teamCalendarDayStyle({ entries, blockReason }) → manyAway | pending | approvedFull | bankHoliday | weekend | none (two or more away = manyAway); holidayDecisionNoteLine(record) → the "Note: …" line or null (P159, OWNER: label and the pending case [iPhone]); formatLeaveDays(days) and myProfileFigureLabels(summary) over myProfileSummary (P160, iOS MyProfileFigures).
Fixtures: one record per status; a cancellation-requested record; two records that merge into one span; a team with two away today and one in 10 days; a clash with an approved colleague; 0.5, 1, 2.5 days.

P244 — "Remaining after" per leave year: leaveRequestCheck (or leavePicksSummary) answers the remaining days after the request for each leave year the picked days touch, as the iPhone's request sheet shows. Fixture: a request spanning two leave years.

--- Booking, schedule, warnings ---

P214, P215, P216, P166 — Book labour and Warnings' unbooked and leave rows
P166 (a): pack the existing labourPersonFromUser, labourRosterOperative, leavePeopleFrom, leaveCoverageRowsForDays and managerSiteBookingDisplayTitle (lib/canonical/dailyOverviewPeople.ts, left out of bundleEntry.ts). (b) ideally unbookedLabourInput(plain JSON: bookings with status, managerSiteBookings, operatives, users, holidays, warningDetection, payrollPolicy, payrollPolicyState, startDayKey, endDayKey, timeZone, scope, userIdAliases, bankHolidayDayKeys) → unbookedLabourRows' input, so no app rebuilds the booking filter (web's unbookedLabourInputFromStores).
P214: dailyOverviewDay returns the unbooked rows with userId / personKey / operativeId (or a packed bookLabourCandidates), the "Half-day unbooked" line "{leave} annual leave · book the {working half} hh:mm–hh:mm", and warningScopeListsUnbookedLabour(scope).
P215: bookLabourOperativeDraft(…) → the single-operative clock page: quick slots, default draft from the person's existing intervals, "Existing booked / New booking / Total booked".
P216: personRoleChips(person) → the chips iOS shows ("Operative", "Manager", "Admin", "User") from the permission flags, or confirm schedulablePeople's badge is the rule (then iOS changes).
iOS: Views/BookLabourFlowView.swift, Core/WarningsComputation.swift (unbookedRows, leaveRows, unbookedLabourRowsOnDay). Fixtures: a day with one fully unbooked operative, one half-day on leave, one booked; a manager scope that does not list unbooked labour.

P217 — The booking toast
bookingToastNotice({ notifications, seenIds, viewer }) → { message | null, seenIds }: a person in operative mode sees a 3 s banner with the newest unseen unread bookingCreated row; the first inbox load only primes. iOS: ContentView.swift :81–150, NotificationService.processBookingToasts :2227. Fixtures: first load (no toast), one new row, two new rows (newest), a manager viewer (none).

P218, P75 — A subcontractor booking's people
subcontractorBookingPeopleWriteFields(contactIds, subcontractor) → { bookedContactIds, bookedOperativeNames } for a new firm booking and an edit (ids matched exactly; firm not loaded → no names written, stored names kept); export resolveSubcontractorBookingPeople for showing who is booked. iOS: SubcontractorBookingEditSheet, SubcontractorStore.saveBooking (bookedOperativeNames(subcontractor:)), SubcontractorModels.swift. Fixtures: two contacts ticked; a contact renamed; firm not loaded.

P219, P220 — Booking a sub contractor
P219: a firm list filter and sort for the booking screens (iOS ScheduleOperativeView / SelectOperativesView firm list). P220: a sub contractor Custom day through customHoursBookingFields (whether it stores clock times; iOS stores none). Fixtures: three firms with mixed trades; a firm Custom day.

P72, P73, P74, P76 — Edit booking [WEB_PROMPT_P60_P74.md, WEB_PROMPT_P76_P77.md]
P72: overtimeReopenedNotifications({ before, after, organization, timeZone, roster, operatives, users, actorUserId, organizationId, jobNumber, personName, reviews, requests }) → the create input per recipient (booked person overtime_request_reviewed, line manager overtime_request_submitted with deepLinkUserId; only when the person is PAYE; relatedId the booking id plus paymentDayKey). iOS NotificationService.notifyOvertimeLineReopened.
P73: bookingPersonIsPayeOnDay(booking, operatives, users, dayKey, timeZone) (operative row → account by email → employmentTypeOnDay). iOS BookingHoursEditSheet.swift LabourBookingEditOptions.isPaye.
P74: editSlotChoices(storedTimeSlot, dayKey, timeZone) → chips (allowedTimeSlotsOnDay plus the stored slot; none for Evening / Overtime / unknown), the one selected on opening and its times, and the named-slot save (timeSlot, clock times, isBreakRemoved false for a newly picked AM / PM, Full day keeps it; a chipless slot saved on its opening times keeps its word). iOS BookingHoursEditSheet.swift (slotOffered, validateAndSave, openedTimesForChiplessSlot), ScheduleBookingEditSave.
P76: leaveConflictDetail(row) ("Annual leave booked · Full day", bare "AM" / "PM") or a detail field on bookingLeaveConflicts rows; leaveCheckPerson(storedId, input) including the Operatives row's linkedUserId as iOS does. iOS Core/Rulebook+BookingLeaveConflicts.swift, BookingConflictRowsView.swift.
Fixtures: per their briefs (a PAYE and a self-employed reopen; a stored Evening slot; AM → PM; a full-day and an AM leave clash; a person found only by linkedUserId).

P157, P293 — Job week grid
P157: jobScheduleDayList({ dayKeys, bookings, managerSiteBookings, subcontractorBookings, settings, timeZone }) → per day the ordered rows with their group, group header text, bookedText, overtimeText and a firm booking's paid-hours text; bookingLeaveGroupWriteFields(booking) (remove bookingGroupId, with write metadata). iOS ProjectDetailView.swift / ProjectSchedulingV2Support. OWNER Q147 (keep the list while iOS does not show it) [keep].
P293: Quick Add words as constants: "Quick Add", "Slot", "Full day", "AM", "PM", "Custom", "Set times", "Hours breakdown", "Notes", "Start", "End", "Save", "Saving…", "Cancel", "This person cannot be booked from here.", "Working hours are not available." (iOS ScheduleQuickAddSheet).

P26 (item 36) — Operatives see jobs reached through a task or deadline
jobQueryPlan for a non-staff viewer also reads the jobs of their tasks and deadlines (input { taskJobIds, deadlineJobKeys }). iOS has the same gap (Rulebook+JobAccess.swift :538, FirebaseBackend+ReadPlans.swift :148): hand-off. Fixtures: an operative with a task on an unbooked job.

P64 — Warnings dismiss [WEB_PROMPT_P62_P71.md]
(a) card titles, words and severity per warning type (iOS Views/WarningsDetailView.swift warningCard, NotificationService.notifyWarningRemoved type labels) and warningRemovedNotice; (b) one unbooked card per organisation day whose Dismiss clears every unbooked row that day (warningsToDismiss); (c) qualificationDismissWriteFields({ operativeId, qualificationId, expiryDayKey, dismissedByUserId }) for dismissedWarnings/{qualificationDismissKey}; (d) OWNER Q8: deleting a booking from a clash card also writes a permanent dismissal [yes, as iPhone]; (e) dismissResolutionKeys for a clash cluster (iOS WarningResolutionStore). Fixtures: each card type; two unbooked rows on one day; a qualification dismissal.

P60, P150, P152 — Offline booking changes (Android known issue #53)
P60: OFFLINE_REPLACE_OF_UNSENT_REPLACE_MESSAGE ("That booking is still waiting to sync from an earlier Replace. Connect to the internet, or undo the earlier Replace, then try again.") and OFFLINE_REPLACE_WHILE_SENDING_MESSAGE (iOS OfflineOutboxStore).
P150: OFFLINE_RETRY_DELAYS_SECONDS = [60, 120, 300, 600] and offlineRetryPlan({ pass, previousRetryable, retryable, online, syncing }) → { delaySeconds, restart, retryNow, keepRetrying }.
P152: offlinePendingBookingOverlay({ stored, queue, collection, organizationId }) → the documents the schedules show (queued saves shown, queued deletes hidden; which fields win for a queued edit; managerSiteBookings included or not). OWNER Q138 [overlay on Daily Overview and My Schedule as iPhone]. iOS pendingLabourBookings, pendingDeletedBookingIds, overlayingPendingOutbox.

==================================================================
GROUP 2 — admin screens
==================================================================

P284 — Add user's starting line manager (OWNER ANSWERED 18 Dec: copy the iPhone)
Change addUserDefaultLineManagers(viewer, options) so an admin who opens Add user for an operative from Operatives "+" starts as that operative's line manager, as iOS AddUserView.swift L331–336 (managerAddingOperative mode, any adder). Take the opening mode as an option: { level, ghost, mode: "operativeOnly" }. Keep today's answer when mode is absent, so web and older callers are unchanged. Fixtures: an admin adding an operative from Operatives (mode operativeOnly → [admin id]); an admin adding a manager ([]); a manager adding an operative and a ghost ([manager id]). iOS does not change.

P282 — editUserAccess answers targetIsSuperAdmin (isSuperAdminAccount(target) or target is creatorUserId), so Edit user shows the Super Admin card as iOS EditUserView. Fixtures: the creator without isSuperAdmin stored (true); an admin (false).

P283 — Trade suggestions under "Other": decide whether they are a shared rule. If yes: STAFF_TRADE_SUGGESTIONS (iOS's 24 seeded trades) and staffTradeSuggestions(query, extra) (unique, sorted, case-folded; apps pass known custom trades, e.g. the roster's tradeTypeCustom). If no, say so and Android closes it. iOS Models/TradeTypeInventory.swift, Views/StaffTradeTypeFormSection.swift. Fixtures: empty query; "elec" → Electrician; duplicates differing in case.

P285 — inviteNeedsTrade(level) → boolean (manager and operative true, admin false), used by inviteDetailsError itself. iOS AddUserView.swift L922, L1381. Fixtures: admin, manager, operative, unknown level.

P303 — Changing a person's trade on Edit user
(a) a trade section in editUserAccess (shown / editable: operative mode, manager or admin access, as iOS canEditPermissionsMatrix && dayRateEligible); (b) the refusal "Please choose a trade type. If you select Other, enter the trade name." as a constant beside INVITE_TRADE_REQUIRED_MESSAGE; (c) confirm in RULEBOOK that the save is userProfileWriteFields with tradeTypePreset / tradeTypeCustom and the roster copy is linkedRosterRowFor + linkedRosterRowProfileFields (actor staff). iOS EditUserView, UserStore.updateUserStaffTrade, syncStaffTradeFromUserToRoster.

P286, P287 — Jobs
P286: jobSaveFields accepts the parseJobDocument row as stored (Android passes the reader's row).
P287: jobCreatedNotices names the creator itself (from the actor's users row: personSignatureName), as iOS.
Fixtures: an edit from a parsed row with a pin; a create by a person with no names.

P290 — wholesalerFields matches a stored contact without an id by its wholesalerContactId. Fixture: a stored contact with no id edited. (Also in the hand-off: iOS refuses an edit of a deleted firm, P255.)

P295, P296, P82, P68 (b)(c) — Material catalogue and materials
P295: list catalogue.save (editor add / edit / remove and the CSV upload) in OFFLINE_ACTIONS as onlineOnly; name it in §2.
P296: upload words matching materialCatalogueImportPlan: Step 3 "Makes the catalogue exactly this file: matching items are updated, new rows are added, and items not in the file are removed."; Replace confirmation "Every current catalogue item that is not in this file will be removed. Items in the file keep their Catalogue ID. Please download your current catalogue and save it before using this option."; a sentence that with any refused row nothing is removed; words for an upload stopped part way ("{saved} of {total} changes were made…") and one that did not start (not signed in to the organisation yet; another upload running). iOS MaterialsCatalogueFlow.swift.
P82: materialCategorySuggestions(categories, typed) (distinct trimmed, A–Z; first six when blank, else containing the text but not equal, case ignored); MATERIAL_CATALOGUE_CSV_LIMITS_TEXT from MATERIAL_CATALOGUE_CSV_MAX_BYTES / _MAX_ROWS (iOS's "Max 5MB · 5,000 items" is wrong); the creator's name (createdByName via personSignatureName); MATERIAL_CATALOGUE_NOT_ALLOWED_MESSAGE.
P68 (b) materialCatalogueDuplicate({ name, productCode, catalogue }) (iOS Core/MaterialCatalogDuplicateDetection.swift); (c) canManageMaterialLine(viewer, line) (iOS MaterialsModels.swift materialCanBeManagedByCurrentUser).
Fixtures: per item; categories "Pipe", " pipe ", "Cable" with "" and "pi"; a duplicate differing in case and spaces.

P36 — Who sees Clients and Job types: add clients and jobTypes to NAVIGATION_PAGE_KEYS / navigationPages (or canViewClients(viewer), canViewJobTypes(viewer)): Clients hidden in operative mode, Job types admins only (iOS MainMenuCatalog.swift :151, :276). Fixtures: operative, manager, admin.

P21 — People lists (iOS Views/ManageUsersView.swift, OperativesView.swift, ManagersView.swift, ManageOperativesSearch.swift, QualificationsManagementView.swift) [MORNING_PROMPT_P20_P35.md items 12–18]
operativeSearchRank(person, query) / sortByOperativeSearch (AND of tokens over first, surname, full name, email, mobile; rank 0–5, then name); rosterBadges(person, tab); deleteUserBookingSummary({ person, managerBookings, labourBookings }) → { managerCount, labourCount, message }; staffPermissionDefaults(user) (staffMaterialsAlwaysOn); rosterListFilter(people, { text, segment }); qualificationNameTaken(name, existing) ("A qualification with this name already exists."). (Email check: already inviteEmailValid.)

P101 (rest), P103, P104, P105, P107, P108, P110, P115, P165 — Manage Users, firms, clients [WEB_PROMPT_P100_P115.md]
P101: the remaining company-activity notices: operative_deleted, client_created, job_manager_removed (operative_created and project / small works created shipped).
P103: userDeleteReadPlan (the reads before userDeleteWrites: rows by email and link fields, labour bookings by operativeId and manager bookings by userId in chunks of 30; iOS UserStore.deleteUser L2759–2950) and superAdminTransferCandidates (stored, not you, not operative mode, admin, passwordSet, active; by name else email; iOS ManageUsersView.swift L1740).
P104: the contracts of POST /api/users/send-password-reset and the invite_setup email answer for a second client (statuses → outcome and words). OWNER Q45 [Android uses web's route].
P105: operativeRowForAccount(…) (iOS UserStore.ensureOperativeProfileForAppUser, OperativeProfileLinkPolicy.decide).
P107: subcontractorFields({ input, stored }) (firm and contacts, cleared website deleted, contacts' createdAt; iOS FirebaseBackend.saveSubcontractor L11045).
P108: clientFields(input, stored) (iOS clientDocumentPayload L2716) and validateJobTypeName(name, existing) moved into lib/canonical.
P110: insurance share links client contract (create, list, revoke routes; answers and words; dates in the organisation zone).
P115: operativeQualificationSavePlan({ baseline, draft, live, uploaded, viewer, timeZone }) → { update (array field paths), deleteFieldPaths, timestampFields, serverTimestampFields, refusal }.
P165: accountTypeSyncState also reads person.sameEmailUserIds; OWNER: an admin with no members entry when there is no members map [listed, as iPhone].

P23, P111, P112, P113, P116, P29 (part 3) — Organisation settings and the leave report [MORNING_PROMPT_P20_P35.md items 24–29, 54–55; WEB_PROMPT_P100_P115.md; WEB_PROMPT_P130_P142.md]
P23: organisationRoleCounts(users) → { admins, managers, operatives, text }; sanitizePayrollTimePolicy(policy); materialCutOffOptions() (0…23:30 by 30 min); weekendCoverageAutoFill(day, workingHours) (reuse resolveWeekendCoverageDay if it is the rule); parseLeaveDaysText(text) (comma = decimal point). iOS OrganisationSettingsHubView, OrganisationWorkingHoursView, OrganisationMaterialCutOffSettingsView, OrganisationWarningsSettingsView, AnnualLeaveEntitlementDraft.
P111: annualLeaveDefaultsWriteFields (whole annualLeaveDefaults with maxCarryOverDays plus bankHolidayRegionId and settings.bankHolidayRegionId), companyLogoStoragePath, the hub's "Since Oct '26" pill in the organisation zone (OWNER Q86 [none when nothing stored]), invoicingUpdateFields(stored, settings), the map centre rule (iOS CompanyDetailsEditView.resolveMapCenter).
P112: move annualLeaveReportYearTitle ("2026" or "2026/27") and annualLeaveReportDaysText into lib/canonical.
P113: list as onlineOnly: settings.annual_leave, users.delete, users.super_admin, users.ghost_create, users.edit_profile, qualifications.save, qualifications.library, subcontractors.save, subcontractors.documents, clients.save, job_types.save, jobs.save, jobs.visibility, compliance ids (full list in the brief).
P116: pack paymentRunModeChange(settings, nextRunMode) → the whole next settings; validateInvoicingSettings refuses an unpaired pair (count stored unpaired pairs first: give the owner the steps; do not read production).
P29 part 3: leaveReportFirstDayKey(person, operativeRows, leaveRecords) (OWNER: iPhone's operative start date, else createdAt, with the linkedUserId fallback [iPhone]); annualLeaveBalance also returns the allowance including adjustments and the taken-ring fraction.

P118, P122 — Insurance zip and sub contractor document words: orgComplianceZipSelection({ selected, maxDocuments, shareLinksOn }) and ORG_COMPLIANCE_ZIP_TEXT; SUBCONTRACTOR_DOCUMENT_TEXT, subcontractorDocumentUploadTitle(count), subcontractorDocumentNotUploadedText(names), SUBCONTRACTOR_DOCUMENT_LINK_CONFIRM_MS moved from lib/subcontractors. [WEB_PROMPT_P130_P142.md]

P31, P32, P35, P155 — Job and admin page rules
P31: jobHiddenFromOperative(job, userId) and jobHiddenOperativesAfterToggle(job, userId) (iOS ProjectVisibilitySettingsView exact-id tick; visibleJobs ignores case and "user:").
P32: jobActiveUsers(input) (people booked on a job, grouped, days, hours by each day's policy, date range, day rows) and canViewJobActiveUsers(viewer, job) (admin, or a manager on the job).
P35: onboardingTeamCount(users, organization, invites) (roster without the creator, plus pending invites; iOS GettingStartedHomeCard).
P155: NAVIGATION_LABEL_DEFAULTS and navigationLabel(orgSettings, key, fallback) (OWNER: differing defaults [web's]).

==================================================================
GROUP 3 — everything else
==================================================================

--- Store listing (needed for the Play form itself; can go in parallel) [WEB_PROMPT_P143_P149.md] ---
P143: fix PLAY_STORE_URL in lib/marketing/content.ts :5 to id=us.projectplanner.android (still id=us.projectplanner); optional APP_STORE_IDS and appStoreLink(platform).
P144: a public account-deletion page (Play requires a URL) and a statement of what deletion keeps.
P145: processors list and privacy policy name Android (Play Integrity under App Check). Legal text: owner approves.
P146: one data-collection list for both store forms (e.g. lib/legal/appDataCollection.ts).
P148: APP_UPDATE_REQUIRED_TEXT { title, body, storeButton: { ios, android } } beside appUpdateRequired.
P149: APP_CHECK_HEADER and APP_CHECK_PHONE_ROUTES with the enforcement rule in RULEBOOK.
P8: CLIENT_ERROR_PLATFORMS adds 'android' (and firestore.rules clientErrorValid; owner deploys) — Android's only crash signal. [WEB_BRIEFS_P1_P8_P10.md]
P5: androidNotificationChannel(type) (bookings, leave, timesheets, materials, health_safety, general) and an android block in the push send (functions/; owner deploys). [WEB_BRIEFS_P2_P11.md]
P10: 'site_audit.submit': 'allowedOffline' in OFFLINE_ACTIONS (§29). [WEB_BRIEFS_P1_P8_P10.md]

--- Tasks and deadlines (iOS AddProjectTaskView, EditProjectTaskView, TaskCompletionPopupView, ProjectTaskStore, DLModels.swift, ProjectDeadlinesView, WorkAccess.swift) ---
P238 (was P66): taskAttachmentStoragePath({ orgId, taskId, kind: image | file, objectName }) (iOS .../tasks/{id}/images|files/{object}), the too-large words (OWNER Q6 [iPhone's]) and taskProofPhotoStampText(instant, timeZone) (OWNER Q7).
P239 (was P63): taskCreatedNotice / taskCompletedNotice ("New Task Assigned", "Task Completed"; iOS notifyTaskCreated, notifyTaskCompleted).
P245: a writer-name export for createdBy / completedBy (name, else email, else "Unknown User") and taskFields deriving assignedOperativeId / assignedManagerId from the lists.
P246: taskWriteFields takes the opened task as before, so only changed fields are written.
P153: taskSearch(tasks, query, { locations, names }) (+ taskAssigneeFilterOptions). P154: pruneTaskFilters(filters, { locations, options, personKeys }).
P241 (was P67): deadlineItemFields, deadlineChangeFields, the edits as pure functions (rescheduleDeadline, setDeadlineProgress, completeDeadline, reopenDeadline, history), deadlineListMerge({ stored, base, next, ownIds }) (OWNER: merge rule [iPhone's three-way]), canManageDeadlines(viewer, job), deadlineAssignedNotice. P242: attach a file or site audit to a deadline (storage path, history entry).
P243 (was P70): shared reminder plans (material cut-off, qualification expiry 3 m / 1 m / 1 w / 1 d at 09:00, deadline reminder and due) and the timesheet submission reminder audience (iOS LocalNotificationService, NotificationService.refresh*, DeadlineLocalNotifications).
P26 (item 37): deadlinesForOperative(deadlines, viewer) and deadlineCreatedAt(history).

--- Site: audits, variations, H&S, site map [WEB_PROMPT_P130_P142.md] ---
P130: siteAuditFields, SITE_AUDIT_TYPES, siteAuditStoredType, gates, words, personalSiteAuditPdfFileName (P130 (e)). P131: siteAuditPhotoStampText, SITE_AUDIT_PHOTO_SIZES inside P92's photo rule, HEIC refusal. P28: siteAuditsForViewer, canViewSiteAudit, siteAuditListStats, healthSafetyHubStats, siteMapPlacement, siteMapJobShown, the legacy UUID variation parent id, a day-and-time text.
P132 + P247: variationFields, variationStatusChangeFields, the three-document save plan, evidence entry and path (OWNER Q104), newVariationNumberChoice + VARIATION_NUMBER_REQUIRED_MESSAGE, VARIATION_STATUS_CONFIRM_TEXT, variationEditorFooterText; P247 the renumber copy writes (iOS FirebaseBackend+Variations.swift :545–565, :678).
P133 + P248: siteActivityNotice(kind, input) for variation_added, variation_renumbered, toolbox_talk_issued, toolbox_talk_added, hs_toolbox_reminder; P248 variationRenumberedNotices({ parentId, parentName, isSmallWorks, actorName, actorUid, users, managers, jobManagerIds }) ("Variation numbers updated … by {name}", "this job" when no name).
P134–P139: H&S row builders and file path, healthSafetyRecipients / LiveRecipients / RecipientFilters, TOOLBOX_TALK_LIBRARY and toolboxTalkLibrary / Search, PDF layouts, offline signatures and words, site map start region and card words. P140: VARIATION_WORKBOOK_TEXT. P141: offline ids personal_site_audits.save, variations.*, health_safety.*, jobs.pin. P126: upload refusal 'location_not_removed'. P127: uploadExtensionForContentType.

--- Materials, files, warnings rows ---
P69: materialRequestEmailPayload, the retry id rule, materialRequestSendOutcome, the one-wholesaler rule. P79: personSignatureName (if not shipped with P234), the WhatsApp delivery zone (OWNER: default to organizationTimeZone [yes]), the line fields shaper, the line order and first contact. P27: formatMaterialDeliveryRequired from ms / ISO, materialsNearestDayWithLines, materialCatalogueStats, wholesalerOrderStats, parseQualificationDocument, canManageOrganisationQualifications / canAccessWholesalers. P24 rest: formatMissingHours (OWNER: %.1f rounding), wholesalerSearch, wholesalerStats.
P78: storedFileTarget(fileRef) and VIEWER_DOWNLOAD_MAX_BYTES with its sentence. P80: fileReportAllowed({ surface, uploadedBy, uid, pending }). P81: qualificationExpiryRowsForOperatives({ operatives, dismissedKeys, referenceIso, timeZone, scope }).

--- Sign-in, start-up, settings, Home, account ---
P12: loginFormMessages, emailFormMessage (iOS Core/AuthFormValidation.swift). P13: trialLoginBlockMessage, trialAccessBlocked (iOS OrganizationMembershipSupport.swift OrganizationTrialPolicy). P18 rest: rosterFoldFromUserDocuments, dailyOverviewMayPublish. P25: ANDROID_SESSION_ORGANIZATION_STORAGE_KEY accepted by chooseSessionOrganization. P29 parts 1–2: worksCards(jobs, nowMs, timeZone, roster) for a whole list; web's menu passes organizationSuperAdmin to navigationPages. P61: userEmailClaimPath, parseUserEmailClaim.
P77: account.delete in OFFLINE_ACTIONS; the legacy 409 sole_admin wording in accountDeletionOutcome; accountDeleteRequestError; the page's words; what a client clears; one time limit (OWNER Q7 [20 s]).
P257: deviceOwnedWriteAllowed(field) (or the device-owned field list). P258: Home avatar initials = settingsHeaderText().initials. P263: profile photo redraw numbers (P92's rule), square crop or not, profile.photo in OFFLINE_ACTIONS, Remove photo everywhere or not. P270: pushTestNotice(actor) / PUSH_TEST_NOTICE_TITLE / _MESSAGE. P301: homeQuickActionOrderStorageKey / customise-hint key (iOS homeQuickActionOrder.{uid}, homeQuickActionCustomizeHint.{uid}). P302: tile titles from the organisation's navigation labels, second word capitalised, "Add operative" / "Manage operatives" for non-admins (iOS HomeQuickActionRegistry, HomeView).
P261: organizationSwitcherRows decides the trial word's letter case (iOS counts "TRIAL" too). P262: jobLocationText(job) (address, else the pin to 5 decimals) following usesMapPinForLocation, as openMapsForProject does. P15: the staff account role iOS builds in Swift (UserStore.staffAccountRole) as an export, used for taskViewerRole and file-delete rights.
P117: dataParitySummary answers a title when nothing was compared. P147: scheduleCalendarEvents, scheduleCalendarPackedEvent. P158: authClaimsMarkerVersion(markerData). P172: storage.rules isOperativeHere fix (owner deploys) [WEB_PROMPT_P172_P176.md]. P156 (only if the owner answers Q144 yes; rules, owner deploys): writeMetadataKeysValid on the bookings update and the own users/{uid} update, optionally the tombstone on a booking delete [WEB_PROMPT_P150_P166.md]. P175: addCalendarYearsToDayKey / dateOverviewPickerRange(todayKey).
P62, P90 (rest), P114, P142: every remaining write builder names its serverTimestampFields / timestampFields (overtime, PAYE claims, wave 4 and wave 6 builders, personal site audits, variations, H&S signatures).
P63 (rest): materialAddedNotice.
P71 (rest): offline ids for wave 4 (tasks, deadlines, materials).
Tooling, only if time: P2 Android hand-off and android-mirror CI, P3 "as Android writes it" contract samples, P4 SCREEN_MAP Android column, P7 rulebook wording names Android, P9 Android row in the PR checkers, P11 wrapper signatures [WEB_BRIEFS_P2_P11.md]; P171 an Android column in docs/design/feedback/feedback-sounds-haptics-guide.md.

==================================================================
Already shipped in web 1.131.0, so not asked: P1, P14 (canScheduleOperatives), P16, P17, P18 (bank holidays, day label), P19, P24 (a)–(e), P37–P43, P46–P59, P65 (a), P68 (a), P71 (wholesalers), P83, P100 (→ P229), P102 (→ P226), P109 (→ P222), P169 (→ bookingOnSiteHours), P173 (WRITE_TIMINGS), P183–P213, P222–P231, P240 (jobTaskLimitError), P255, P256, P264, P265, P272, P274, P275, P280, P281. Not for web (iOS only): P161, P167, P168, P177–P182. Done elsewhere, withdrawn or never used: P6 (owner), P44, P45, P95, P96, P98, P99, P106 (rest is P283), P151, P162–P164, P170, P176 (closed on Android), P196.
