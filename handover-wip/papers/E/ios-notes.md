# iPhone and Android work for P430, "Add this week to Calendar"

Line numbers are iOS origin/main today.

## iPhone

1. `Project Planner/Views/MyScheduleView.swift`
   - `weekExportEvents` :2180 (manager view) and :3245 (operative week): replace both bodies with one call to `scheduleCalendarEvents` through `CanonicalBusinessEngine`. Pass the week's labour rows and manager schedule rows in the reader's shape (`dateMs`, stored slot, clocks, `isBreakRemoved`, `status`), `places` = loaded projects and small works, `policyState` = the working-hours state, the organisation zone, `weekDayKey` = the shown Monday. Never pass notes.
   - The two `guard let project … else { continue }` (:2193, :3249) go: a booking whose job is not loaded is now exported as "Scheduled work – …".
   - :2209 and :3274 "No bookings this week to add.", :2214 and :3279 the button: read `SCHEDULE_CALENDAR_COPY`. Show `leftOutMessage` with the result message, and when nothing could be exported.
   - Sheets :1302 and :3023: pass the rulebook events.
2. `Project Planner/Views/ScheduleCalendarExport.swift`
   - `ScheduleCalendarEvent`: carry the rulebook event (`startIso`, `endIso`, `title`, `timeZone`).
   - `packedEvent` :288 → `scheduleCalendarPackedEvent`. `googleCreateURLs` :177 (`TimeZone.current` :180), `googleStamp` :217 (:220), `outlookStamp` :278 (:281) and `googleWeekURL` :209 (`Calendar.current` :210) use the phone's zone. Use the packed event's `startIso` / `endIso` as UTC and `ctz` = its `timeZone`.
   - Picker title, subtitles, access message and result messages → `SCHEDULE_CALENDAR_COPY`, `scheduleCalendarResultMessage`.
   - `save` :379: `EKEvent` start / end from the ISO instants. Keep it writing to the phone's calendar.
3. `Project Planner/Models/OperativeBookingInterval.swift` `calendarBlock` :144 and `Models/ManagerScheduleInterval.swift` :126: the midnight–08:00 (and 4h) fallback must no longer reach the calendar. They are still used for the clock text of rows with no stored times (`MyScheduleView.swift` :140, :163), so keep them until those are looked at. `scheduleLabel` :58 is used by other rows; keep.
4. `ProjectPlannerTests/RulebookBypassGuardTests.swift` :39: remove the `ScheduleCalendarExport.swift` allow-list entry once no device zone is left.
5. `CrossPlatformContractTests` runs the new `ruleCalls` cases after the sync.

What an iPhone user sees change: Google and Outlook times right when the phone is abroad; bookings with an unloaded job no longer missing; "21 Sept" in the packed title, not "21 Sep" (the rulebook's month word).

## Android

- My Schedule calendar export (parity row A27, known issue #331): `scheduleCalendarEvents` → `scheduleCalendarIcs({ events, calendarName: scheduleCalendarName(org), stampIso: now })`, write to cache as `scheduleCalendarFileName(weekDayKey)`, share as `text/calendar`.
- No events: `scheduleCalendarIcs` returns ''. Show `SCHEDULE_CALENDAR_COPY.noBookings` (and `leftOutMessage` when not blank); share nothing.
- Words: `button`, `noBookings`, `leftOutMessage`. The `destinations` subtitles say "on this iPhone"; do not use them on Android.
