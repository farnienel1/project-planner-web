## Summary

My Schedule's "Add this week to Calendar" (Android P430) becomes one rulebook rule, `lib/canonical/scheduleCalendar.ts`. Web calls it. Web's own slot table, titles, week filter and browser-zone times are deleted. Rulebook section 10 describes it. iPhone and Android follow through the hand-off.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | The button calls the rule. Times are the company's in any browser zone, night shifts end on the next day, titles are the iPhone's, notes and cancelled labour bookings are not exported, labour bookings are included for people who book themselves | `components/schedule/AddWeekToCalendarButton.tsx`, `components/schedule/ScheduleScreen.tsx`, `components/schedule/MyScheduleReadOnlyScreen.tsx`, `components/schedule/MyScheduleSelfBookingScreen.tsx`, `app/dashboard/my-schedule/page.tsx`, `lib/scheduling/bookingCalendarExport.ts` |
| iOS | Not changed here. Hand-off: both `weekExportEvents`, the packed Google / Outlook event and its phone-zone stamps | `Views/MyScheduleView.swift`, `Views/ScheduleCalendarExport.swift` |
| Shared rule | New `scheduleCalendarEvents`, `scheduleCalendarIcs`, `scheduleCalendarPackedEvent`, `scheduleCalendarLeftOutMessage`, `scheduleCalendarName`, `scheduleCalendarFileName`, `scheduleCalendarResultMessage`, `scheduleCalendarFileMessage`, `SCHEDULE_CALENDAR_COPY`; 41 contract cases | `lib/canonical/scheduleCalendar.ts`, `docs/RULEBOOK.md` section 10 |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 23 Dec | No usable times: leave the booking out and tell the person | ✓ |
| 23 Dec | Job not loaded: include it | ✓ ("Scheduled work") |
| 23 Dec | Never put booking notes in the calendar | ✓ |
| 23 Dec | Android shares an .ics file | ✓ rule; ✗ Android app (hand-off) |
| 23 Dec | The iPhone's wording everywhere | ✓ |
| 23 Dec | Always the company's time zone; overnight ends the next day | ✓ web; ✗ iPhone Google / Outlook links (hand-off) |
| 23 Dec | Judgement calls: several bookings stay a file on web for Google / Outlook; web's own words for the file and links; custom hours with a clock missing export the full day; cancelled labour bookings not exported (manager schedule bookings store no status); labour bookings included for self-bookers | to confirm |

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| `components/schedule/AddWeekToCalendarButton.tsx` | `scheduleCalendarEvents`, `scheduleCalendarIcs`, `scheduleCalendarPackedEvent` ✓ |
| `lib/scheduling/bookingCalendarExport.ts` | own slot table and browser zone ✗ fixed here (deleted; download and links stay) |
| iOS `Views/MyScheduleView.swift` :2180, :3245 | own events ✗ follow-up (hand-off) |
| iOS `Views/ScheduleCalendarExport.swift` :177–:315 | own packed event, phone zone ✗ follow-up (hand-off) |
| iOS `calendarBlock` in `OperativeBookingInterval.swift` :144, `ManagerScheduleInterval.swift` :126 | `slotInterval` with a midnight–08:00 fallback ✗ follow-up |

## Ways in checked

The button on the self-booking My Schedule and on the read-only My Schedule: the only two places that show it (searched). Both now pass the same labour and manager schedule rows. No notification, Home tile or deep link opens the export.

## Screen map rows updated

"Export to calendar" (it said iOS only; web has had it).

## Deploy needed

Nothing to deploy besides the normal web release. No Firestore rules, Storage rules, indexes or Cloud Functions change.

## minimumIosBuild needed

No. Nothing is stored and no pay or hours change; an older iPhone keeps its own export.

## Not done / follow-ups

- iPhone and Android work (hand-off).
- iPhone My Schedule rows with no stored times still use the midnight–08:00 fallback for their clock text (`MyScheduleView.swift` :140, :163).

- A manager schedule booking added to a calendar from web before this release is added once more if the week is added again (its `UID` now ends `-manager`).

## What I did NOT check

- [Certain] The file was not imported into Google Calendar, Apple Calendar or Outlook. It was read back by a separate parser in the tests.
- [Certain] No signed-in browser run and no device build.
- [Certain] No production data was read.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [x] Every way in opened and matched (list them)
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
