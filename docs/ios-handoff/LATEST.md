# iOS follow-on — rulebook 1.125.0

Generated 2026-12-16 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.124.0 → 1.125.0
Packed hash: 6adf436647eac3a8dc467b3e24759459341e2a41eb38d21f3fc1f7663fee41d8
Rulebook sha256: 6fb1d142bbe69358f3c16afb768535c8904212601bb920fc5d6505d8564ef49c
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 31955500fa9f258ef3bbcc0b49010daf763388f20726fcd6be0f0ca46c538835
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: BOOKING_ALL_DROPPED_MESSAGE, BOOKING_ALREADY_BOOKED_LABEL, BOOKING_CLASH_LINES_MAX, BOOKING_CLASH_OTHER_JOB_LABEL, BOOKING_CLASH_OVERLAP_TEXT, BOOKING_CONFIRMED_MESSAGE, BOOKING_CONFIRMED_TITLE, BOOKING_CREATED_NOTICE_TYPE, BOOKING_EDIT_SAVED_MESSAGE, BOOKING_NOTHING_TO_SAVE_MESSAGE, BOOKING_NOT_SAVED_MESSAGE, BOOKING_ORGANIZATION_CHANGED_MESSAGE, BOOKING_PERSON_UNRESOLVED_MESSAGE, BOOKING_REPLACE_ALREADY_GONE_MESSAGE, BOOKING_REPLACE_CHANGED_MESSAGE, BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE, BOOKING_REPLACE_NOT_SAVED_MESSAGE, BOOKING_REPLACE_NOT_SHOWN_MESSAGE, BOOKING_REPLACE_REFUSED_MESSAGE, CUSTOM_HOURS_MISSING_MESSAGE, CUSTOM_HOURS_ORDER_MESSAGE, PENDING_SYNC_MESSAGE, bookingClashPlaceText, bookingClashRowText, bookingClashTimeText, bookingCreatedNotices, bookingSaveOutcome, canBookStandardDayWindow, customHoursBookingFields, leavePicksSummary, leaveRequesterName, notificationCreateDocument, schedulablePeople, schedulablePersonKind, scheduleBookingHoursTotals, staffTradeLabel, timesheetListHoursText, timesheetRowFigures
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingLeaveNotices.ts, lib/canonical/bookingSavePlan.ts, lib/canonical/bookingSaveText.ts, lib/canonical/bookingSlots.ts, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/createWrites.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/leaveRequestCheck.ts, lib/canonical/offlinePolicy.ts, lib/canonical/staffTrade.ts, lib/canonical/timesheetTotals.ts, lib/canonical/warningRows.ts, lib/canonical/writeRules.ts
Done when:
- [ ] Packed hash in iOS equals 6adf436647eac3a8dc467b3e24759459341e2a41eb38d21f3fc1f7663fee41d8
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 6fb1d142bbe69358f3c16afb768535c8904212601bb920fc5d6505d8564ef49c)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.125.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.125.0

- **Booking and leave rules for every app** (new §37; Android chat P183–P200; owner decisions 16 Dec). Added: `notificationCreateDocument`, `bookingCreatedNotices`, `BOOKING_CREATED_NOTICE_TYPE`, `leaveRequesterName`; `bookingClashRowText`, `bookingClashPlaceText`, `bookingClashTimeText`, `BOOKING_ALREADY_BOOKED_LABEL`, `BOOKING_CLASH_*`; `bookingSaveOutcome`, `BOOKING_CONFIRMED_TITLE`, `BOOKING_CONFIRMED_MESSAGE`, `BOOKING_NOTHING_TO_SAVE_MESSAGE`, `BOOKING_ALL_DROPPED_MESSAGE`, `BOOKING_NOT_SAVED_MESSAGE`, `BOOKING_EDIT_SAVED_MESSAGE`; `BOOKING_REPLACE_*_MESSAGE`, `BOOKING_ORGANIZATION_CHANGED_MESSAGE`, `BOOKING_PERSON_UNRESOLVED_MESSAGE`; `PENDING_SYNC_MESSAGE`; `schedulablePeople`, `schedulablePersonKind`, `canBookStandardDayWindow`, `customHoursBookingFields`, `CUSTOM_HOURS_*_MESSAGE`, `scheduleBookingHoursTotals`; `staffTradeLabel`; `leavePicksSummary`; `timesheetRowFigures`, `timesheetListHoursText`.
- Changed: `bookingSavePlan` requests carry `otMultiplierOverride` and `notes` and the plan returns `everyClashingDayDropped`; `isSameBookingRequest` / `bookingRequestIdentity` compare the overtime rate when one is given (callers that pass none are unchanged); `OFFLINE_ACTIONS` names `booking.create_subcontractor` and `annual_leave.book_for_other`, both online only as before.
- Web: the Schedule wizard, Book labour and My Schedule no longer skip a booking whose overtime rate differs (they ask); the Schedule wizard's people are `schedulablePeople` — Operatives rows with no email now show (unless the person has an account), inactive rows never do, and managers and admins by role alone, with no switch stored, now show; Book labour books a person as an operative or a manager by the same rule; "You've Been Booked" is one notice for a person booked under two ids; the leave notice names the person as the Operatives list does.
- The hand-off generator compares with the previous release (P183); the 1.123.0 and 1.124.0 hand-offs are corrected.
- Contract: `ruleCalls` fixtures for every new function.

## iOS work for 1.125.0

Checked against iOS 9ca3b11. iOS has not synced 1.123.0 or 1.124.0 yet when this was written: do those hand-offs first. Each row: the new export → the Swift it replaces.

| Export | Replace in iOS |
|---|---|
| `bookingSavePlan` `otMultiplierOverride`, `notes`, `everyClashingDayDropped` | `Views/ScheduleOperativeView.swift` `duplicateExists` (~2055) and `proceedWithBooking`. Pass the rate on both sides everywhere `isSameBookingRequest` is called: `Views/BookLabourFlowView.swift` `duplicateManagerBooking` (~2424), `Views/MyScheduleView.swift` |
| `bookingCreatedNotices`, `BOOKING_CREATED_NOTICE_TYPE` | the per-booked-id loop that writes "You've Been Booked" (one row per id today) |
| `notificationCreateDocument(input, stored)` | hand-built `notificationCreateFields` writes in `NotificationService` / `FirebaseBackend`. `stored: "unreadable"` when the read fails offline. Booking notices at Save; leave request notices stay after the server confirms (`Core/DeferredLeaveNotices.swift`) |
| `leaveRequesterName` | `Views/HolidayView.swift` ~1816–1825 and ~1878 (owner 16 Dec: the Operatives list name first for everyone, not only in operative mode; last resort "Someone") |
| `bookingClashRowText`, `BOOKING_ALREADY_BOOKED_LABEL`, `BOOKING_CLASH_*` | `Core/ScheduleBookingConflictSupport.swift` ~540–566 (`conflictDetail`), `Views/ScheduleOverlapWarningViews.swift` ~92–101, `Views/BookLabourFlowView.swift` ~2007, ~2036, ~2291, ~2419, `Views/MyScheduleView.swift` ~1522, `Views/ProjectDetailView.swift` ~1736, legend `Views/BookingConflictRowsView.swift` ~165. "Another booking" becomes "Another job"; at most three lines everywhere |
| `bookingSaveOutcome`, `BOOKING_CONFIRMED_TITLE`, `BOOKING_CONFIRMED_MESSAGE` | `Core/ScheduleBookingSaveOutcome.swift` (`decide`, titles, `clearsSelection`, `closesScreen`, `forEdit`), `Views/BookingConfirmationView.swift` |
| `PENDING_SYNC_MESSAGE` | `BookingStore.pendingSyncMessage` (its words change) |
| `offlineAvailability("booking.create_subcontractor")`, `("annual_leave.book_for_other")` | subcontractor booking create (`FirebaseBackend.saveSubcontractorBooking` has no offline check I could find: disable Save offline); `Core/HolidayStore.swift` ~642 already refuses |
| `BOOKING_REPLACE_*_MESSAGE` | `BookingReplaceMessages` in `Core/Rulebook+BookingReplace.swift` ~188 |
| `BOOKING_ORGANIZATION_CHANGED_MESSAGE`, `BOOKING_PERSON_UNRESOLVED_MESSAGE` | `BookingStore.organizationChangedMessage`, `unresolvedMessage` in `Core/Offline/BookingWritePatch.swift` ~161 |
| `schedulablePeople`, `schedulablePersonKind` | `ScheduleBookablePersonBuilder` (`operativesForScheduling`, `build`, `labourKind`; `labourKind`'s Book labour caller too). Pass rows with `linkedUserId` and users with `formerUserIds`, `sameEmailUserIds`, `updatedAt`. Changes: an operative-role person with the Manager switch on, and a manager-role person in operative mode, show as Operative; the list is by name |
| `canBookStandardDayWindow` | `Views/ScheduleOperativeView.swift` ~100 |
| `customHoursBookingFields`, `CUSTOM_HOURS_*_MESSAGE` | the checks in `Views/ScheduleQuickAddSheet.swift` ~333, `Views/BookingHoursEditSheet.swift` ~1837, `Views/MyScheduleView.swift` ~2689 (edits of a stored overnight booking keep working as today) |
| `scheduleBookingHoursTotals` | `Views/ScheduleOperativeView.swift` `totalPlannedHours`, `totalEffectiveBookingDays`, `paidHoursPerDay`, `paidHoursPerDayText` (~789–905) |
| `staffTradeLabel` | `StaffTradeType.displayLabel` |
| no export (rule text §37, P198) | `ScheduleGridTapGate` (`Core/ScheduleWeekGrid.swift` ~570): with no answer from the script the button is off for admins too |
| `leavePicksSummary` | `Views/HolidayView.swift` ~1920 (total, "day" / "days", "Remaining after", the −0.001 test) |
| `timesheetRowFigures`, `timesheetListHoursText` | `Views/InvoicingView.swift` ~5247 line and both `formatHours` (~6198, ~8552). The figures stay `timesheetTotals` |

## New rulebook sections

- 37. Booking and leave: notices, the save, the wizard and list lines (1.125.0)
- 1.125.0 — 2026-12-16

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
