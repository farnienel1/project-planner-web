Owner's task, verbatim (21 Dec): one rulebook release with six proposals from the Android chat: P330, P370, P380, P381, P410, P411. Keep the iPhone's behaviour exactly as it is today; where web's own page differs, say so in the hand-off rather than changing it.

CONTEXT
- Android runs the packed rulebook through RulebookEngine (twin of iOS CanonicalBusinessEngine.swift); it may not decide business rules in Kotlin. Android and iOS are read only from here; write the iOS hand-off with npm run rulebook:handoff.
- Own branch, one minor version bump, changelog in docs/RULEBOOK.md, build:canonical, manifest, fixtures in cross-platform-contract.json, tests in canonical.test.ts, independent review before merge.

P380 — Warnings priorities
iOS decides each warning's priority in Swift (Warning.priority in WarningModels.swift; WarningsService.highCount / mediumCount / lowCount). The rulebook gives `severity` on some rows only.
(a) A `severity` ("high" | "medium" | "low") on every row of operativeClashGroups (operative booking clash = high), managerClashGroups (manager / admin overlap = medium), unbookedLabourRows (unbooked labour = high) and unverifiedOperativeRows (low, under Qualifications), matching the iPhone's Warning.priority today.
(b) warningSeverityCounts(rows) → { high, medium, low } over the active rows.
(c) WARNINGS_PRIORITY_LEGEND_TEXT for the hero legend ("High: operative booking clashes, unbooked labour, and bookings during annual leave (approve clashes for the weekly report) · Medium: manager/admin overlaps and half-day unbooked · Low: materials and qualifications", built with LEAVE_COVER_WARNING_TITLE as iOS does), and the empty state's line ("High: operative booking clashes and unbooked labour. Medium: manager/admin overlaps (tick for weekly report). Low: materials and qualifications.").

P381 — More sheet row details
iOS MainMenuCatalog.subtitle / toolBadge (MainMenuCatalog.swift :409–530) shows "N on file" (Clients), "N in progress" (Projects), "N open" (Small Works), "N team members" (Operatives), "N active" (Managers), "N expiring" (Qualifications).
Ask: mainMenuRowDetails({ clients, jobs, people, qualifications, viewer, referenceIso, timeZone }) → { [rowId]: text|null } for row ids "clients", "projects", "small_works", "operatives", "managers", "qualifications", with exactly the iPhone's counts and words (projects / small works through worksTabCounts(visibleJobs(worksListMembership(...), viewer)).active; qualifications expiring soon, null when 0).

P370 — My Schedule "Another booking this day"
iOS MyScheduleView.swift runBookingFlow (:1598–1611, secondBookingMessage :1443–1447) asks before a manager or admin books themself a second booking on a day that already holds one (and no orange clash row was found):
  title "Another booking this day"; message "You already have:\n• <slot label> — <place>\n…\n\nAdd: <new slot label>?"; buttons "Add booking" / "Cancel".
Ask: SECOND_BOOKING_TITLE, SECOND_BOOKING_ADD_LABEL, and secondBookingPrompt({ existing, request, day, places }) → { ask, title, message } | null (existing = the person's own bookings that day, as bookingSavePlan's `existing`; request in BookingSaveRequest shape; ask is false when the day holds nothing else or bookingSavePlan already lists it as an orange row). Say whether web's My Schedule self-booking asks the same.

P330 — "Jobs couldn't be matched to you"
iOS ProjectsView / SmallWorksView (isUnmatchedOperativeWithJobs) show "Jobs couldn't be matched to you" / "Your account isn't matched to an operative record yet, so assigned jobs can't be listed. Pull to refresh, or ask an admin to check the email on your operative profile." with Retry, when the list is empty, the person is in operative mode, no operatives row has their email (trimmed, lower case) and the organisation holds at least one job of that kind. §21 matches by every id and email (worksListPersonIds), never by name.
Ask: worksListUnmatchedOperative({ viewer, operatives, jobCount }) → boolean, using the same match as worksListPersonIds. Fixtures: email matches a row in another case (false); no row and jobs (true); no jobs of the kind (false); a manager (false).

P410 — notices when a manager or admin books, changes or removes someone's leave
iOS NotificationService.notifyAnnualLeaveBookingConfirmation writes holiday_booked_for_you, and notifyAnnualLeaveCancelledByManager writes holiday_cancelled_by_manager. NOTIFICATION_CATALOG names both but no export words the row.
(a) holidayBookedForYouNotice({ holidayId, recipientUserId, bookedByName, startDayKey, endDayKey, timeSlot }) and holidayCancelledByManagerNotice({ holidayId, recipientUserId, managerName, startDayKey, endDayKey, timeSlot }) → { id, type, title, message, userId, relatedId } | null, shaped as holidayDecisionNotice (notificationDocumentId key, holidayDecisionDateText for dates), with iOS's words. Nobody for a ghost (ghostLeaveBooking.notify).
(b) Which Operatives row belongs to an account (iOS AnnualLeavePersonBuilder.candidateRows: by email, else a converted ghost's row by id), so leave booked for someone carries the same operativeId everywhere.

P411 — removing someone else's approved leave
iOS "Remove this annual leave day" (OperativeAnnualLeaveCalendarView.changePanel → removeApprovedBooking → HolidayStore.deleteBooking), shown only when canDecideLeave allows; confirm "Remove annual leave?" / "Are you sure you want to remove this user's annual leave booking? It has already been approved and booked in.", then "Annual leave deleted.".
Ask: an OFFLINE_ACTIONS id for it (online only, as approvals.annual_leave), and the confirmation and success words as exports. Pairs with P300 (a).

When done, report the new rulebook version number.
