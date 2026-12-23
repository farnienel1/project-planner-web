More Android launch work (23 Dec). Thank you for 1.140.0 to 1.147.0.

1.147.0's note calls itself "the last Android launch rules". It finished docs/android-launch/WEB_PROMPT_LAUNCH_21DEC.md, but that file was not the whole list. Android's core flows still wait on the four releases below. Please do them in this order. If a release is already in progress, finish it first.

Android's launch core flows (Home, schedule, warnings, H&S signing, annual leave, timesheets) wait on these. They matter most by the end of 24 Dec. Small releases, most urgent first. If time runs short, stop after a finished release and say what is left. Never half-ship an item.

HOW TO WORK
- The same process, limits and merge steps as your 21 Dec releases. Behaviour stays as it is today unless an item says otherwise.
- Read project-planner-ios and project-planner-android only; change neither. Write the iOS hand-off as usual.
- No production data, Firebase rules, indexes, Cloud Functions, billing or Firebase settings. If an item needs one, stop and give me numbered steps.
- Plain JSON in and out. Days YYYY-MM-DD, moments ISO-8601 UTC or epoch ms, the organisation's zone, never the device's.
- Before adding a function, search lib/canonical for one that already does it. Reuse it and say so. The names below are suggestions.
- Where web and the iPhone differ, stop and ask me in plain English: one question per difference, what each choice means for real people, and your recommendation. Don't pick for me. Build the rest while you wait.
- Cite the P number in the RULEBOOK.md changelog.

Checked against web main bad8424 (1.147.0): none of the function names asked for below is in the packed manifest.


==================== RELEASE A: Warnings' leave rows, and an operative's own deadlines ====================

A1. P166, the part that is left: annual-leave rows.
    Part (b) is done: unbookedLabourInputFromRecords shipped in 1.143.0 and Android is using it. Please don't redo it.
    Still not packed, all in lib/canonical/dailyOverviewPeople.ts: leavePeopleFrom, leaveCoverageRowsForDays, managerSiteBookingDisplayTitle.
    Ask: export the three from bundleEntry.ts. managerSiteBookingDisplayTitle takes a Map as its second argument; the packed one needs plain JSON (for example the projects array). leaveCoverageRowsForDays filters labour bookings by status but manager site bookings only by person and date. Keep that as it is, and tell me if it is not intended.
    Tests: a confirmed and a cancelled booking on a leave day; a half-day leave; a bank holiday; a manager office day; two accounts with the same email.
    Unblocks: annual leave on Android's Warnings, and a real count on Home (it shows "–" today).

A2. P21 and P26 item 37: which deadlines an operative sees, and a deadline's created date.
    Today: web lib/deadlines/logic.ts scopedDeadlines, and iOS Views/DLModels.swift scopedItems. Both keep the deadlines assigned to the person under any id they go by, ignoring letter case. Both also take the created date from the deadline's "created" history entry before calling deadlineDisplay (web logic.ts, about line 69).
    Ask: move scopedDeadlines into lib/canonical, taking the viewer and roster or the viewer's ids. Add deadlineCreatedAt(history) -> ISO-8601 UTC or null.
    Tests: only assigned deadlines; one assigned to a former id; a manager's list unchanged; a deadline with no start date gets its pace from the created date; no "created" entry gives null.
    Unblocks: operatives see their deadlines on Android (today: "Your deadlines aren't on Android yet").


==================== RELEASE B: signing your own timesheet ====================

This is the one core flow Android can't do at all. timesheetSavePlan and the write fields shipped in 1.139.0. What is missing is how the sheet passed in as `next` is built, which web and iOS still decide in their own code. Record golden tests before the move, as you did for P234.

B1. P490: what a person's signature puts on the sheet.
    Today: web components/timesheets/TimesheetPeriodPage.tsx handleOperativeSign and lib/timesheets/timesheetApprovalPolicy.ts; iOS Views/InvoicingView.swift (applySelfApprovalIfNoLineManager and the sign action).
    Ask: timesheetOwnerSignNext({ sheet, signedAtMs, signedByName, signatureImageBase64, liveLines, liveBookings, selfSigned }) -> the `next` sheet for timesheetSavePlan. It covers the signature fields, the signed-bookings record with its pending server time, and clearing a stored line manager signature for a self-signed person.

B2. P491: the signed copy step of every save.
    Today: web lib/timesheets/weeklyReportOverride.ts applyWeeklyReportOverride and TimesheetPeriodPage.tsx persist; iOS saveToCloud.
    Ask: timesheetSnapshotStep({ sheet, action: 'save' | 'ownerSign' | 'counterSign', bookingsReopened, selfSigned, fullyApproved, exportedAtStored }) -> { collectLines, rebuildSnapshot, refreshSignedMoney }. Also say inside the rule that "none" from timesheetSignedSnapshot means clear the stored copy.

B3. P492: the price work and expense entry forms.
    Today: the entry dialog in TimesheetPeriodPage.tsx; the iPhone's entry sheets.
    Ask: timesheetEntryDraft({ kind, title, details, amount, dateKey, endDateKey, includeEndDate, jobNumber, evidence, id }) -> { entry, error }, with "Untitled price work" and "Untitled expense" as constants, the date and end date checks, and the line manager suggestions as a rule.

B4. P493: clearing signatures. ASK ME BEFORE BUILDING THIS ONE.
    Today they differ. Web clearSignatures (timesheetApprovalPolicy.ts) leaves approvedAt alone; the iPhone (InvoicingView.swift clearSignatures) sets it to nil.
    The Android chat recommends clearing it, as the iPhone does: the rulebook (§8) and firestore.rules both treat approvedAt, the older field, as a line manager's signature. So a cleared sheet that keeps it may still count as signed off, and the person could be locked out of it.
    Before you ask me, check on the emulator: (1) can a sheet that is being cleared still hold approvedAt; (2) if it does, can the person edit and sign it again; (3) do today's security rules allow each role that clears signatures to clear approvedAt too? If (3) needs a rules change, stop and tell me.
    Ask: timesheetClearedSignatures(sheet) -> the sheet with its signatures cleared.

B5. P494: showing the line manager's changes to the person.
    Today: iOS TimesheetAdjustedAmountText.showsAdjustment (a different amount that is not approved or pending, or a declined line; a declined line is struck through once signed; "Includes line manager adjustments" when the totals differ by half a penny or more).
    Ask: one rule per line and one for the totals, with the words as constants. Tell me if web shows something different.

B6. Two small ones for the same page.
    P495: which payProfiles document counts for a person with former ids. Android reads only the current id today, so such a person's lines can say "rate not set".
    P496: a constant for the collection name operativeDayRateHistory.

    Release B unblocks: My Timesheets on Android (sign, save, add price work and expenses).


==================== RELEASE C: booking and warnings gaps ====================

C1 and C2 are done: 1.146.0 shipped them (P214, P215, P216 and P72). Start at C3.
C3. P73: Edit booking's PAYE note.
    Today: iOS LabourBookingEditOptions.isPaye (BookingHoursEditSheet.swift). A booking saved under a users id is that account; otherwise its operatives row is matched to an account by email; then the pay type on that day.
    Ask: bookingPersonIsPayeOnDay({ booking, operatives, users, dayKey, timeZone }) -> boolean or null.
C4. P64 and P63: Warnings cards and Dismiss.
    Today: iOS Views/WarningsDetailView.swift, Core/WarningResolutionStore.swift and NotificationService.notifyWarningRemoved; web lib/warnings (WARNING_DISMISS_TYPE_LABELS and warningRemovedNotice in warningDismissRequest.ts, and dismissedWarningStorage.ts).
    Ask: (a) each warning type's card title and words (severity already shipped with P380); (b) one unbooked card per organisation day, whose Dismiss clears that day's rows; (c) qualificationDismissWriteFields; (d) the keys one Dismiss writes for a clash; (e) warningRemovedNotice -> { type, title, message, relatedId, dedupeKey }.
    Known difference to ask me about: the notice's relatedId (web sends the card's first key, iOS sends none).
C5. P157: a job's scheduling day list and group bookings.
    Today: iOS ProjectDetailView.swift schedulingDayCard, schedulingGroupedOperativeRows and detachBookingFromGroupAndEdit. Web shows no groups.
    Ask: jobScheduleDayList({ dayKeys, bookings, managerSiteBookings, subcontractorBookings, settings, timeZone }) -> per day, the ordered rows with their group and header text, "N booked", the overtime text, and a firm booking's paid hours text. Also bookingLeaveGroupWriteFields(booking).
    Ask me first: should a job's Scheduling page show group bookings as the iPhone does? The Android chat recommends yes.


==================== RELEASE D: producing the Weekly report ====================

1.143.0 gives the figures and sections. One part is still outside the rulebook: which timesheet figures go into the report. Drawing the PDF and writing the Excel file stay in each app, as docs/CANONICAL_ARCHITECTURE.md says for 1.143.0, so nothing is asked for there.

D1. P542: the report's timesheet inputs.
    Today: web lib/weekly-report/loadTimesheetFeed.ts, which is not canonical; iOS has its own copy in Swift. It decides which pay runs the range touches (payPeriodsOverlapping), who takes part (participatesInPeriod), which stored sheet belongs to a run, a person's other accounts, the booking-change state, the live lines, each sheet's fields, whether it is fully approved (isTimesheetFullyApproved), the signed copy when none is stored, and which late extras still count.
    It also relies on listTimesheetStates (lib/timesheets/timesheetStorage.ts), which keeps only each run's latest revision (collapseVersionRows). The rule must do that itself, or an original sheet's figures could be used in place of its revision. p236Golden does not read stored sheets, so it would not catch this: please add a test with an original and a REV 1.
    Ask: (a) weeklyReportTimesheetReads({ users, range, invoicing, timeZone }) -> which people's sheets to read, under which ids and how many. (b) weeklyReportTimesheetInputs({ users, operatives, storedSheets, bookings, managerSiteBookings, jobs, payRateHistory, policyState, invoicing, scheduleOptions, range, timeZone, bookingsCoverFromDayKey }) -> { weeks, sheets }, exactly what weeklyReportFigures takes. Web's loader becomes a thin wrapper, and the p236Golden record must still match.
    ASK ME: today, if a person's timesheets can't be read, listTimesheetStates returns an empty list, so the report carries on without that person's signed figures and says nothing. The Android chat recommends that the report says it couldn't load them instead.


==================== AFTER THESE ====================

1. Item 8 of the 21 Dec file: P430, My Schedule's "Add this week to Calendar". Your changelog doesn't cite it. If it has shipped, tell me the function names; if not, do it next.
2. Then docs/reports/WEB_ASKS_FOR_LAUNCH.md on main in project-planner-android (read only): every open Android request, in order, each with where its full text is. Skip any P number your changelog already cites.

REPORT BACK after each release:
- The PR link and rulebook version.
- Each new function's name, input and output, and anything you reused instead.
- Every question you asked me and my answer.
- Anything left over, and why.
- One line for me to copy into the Android chat: rulebook X.Y.Z merged
