## Summary

Rulebook 1.149.0 builds the owner's answers of 23 Dec to the questions left by 1.144.0 and 1.147.0. Pay first: on the website, a booking saved without changing its hours now keeps its slot, times, "No unpaid break" and overtime rate, so the pay cannot change. Every rule is in the shared rulebook; the website calls it and its own copies are deleted.

Example day: 07:30–16:00, 30 minutes unpaid break, £20 an hour. The person opens the booking and presses Save.

| Booking | Pay before saving | Website before | Website now |
|---|---|---|---|
| Full day with "No unpaid break" | £170 | £160 | £170 |
| Full day stored as 07:30–18:00 | £220 | £160 | £220 |
| Evening 18:00–22:00 (Scheduling, My Schedule) | £120 | £160 | £120 |
| Overtime 16:00–18:00 (Scheduling, My Schedule) | £60 | £160 | £60 |

Changes that must count: a Full day stored as 07:30–18:00 whose finish is changed to 16:00 under Custom, then Full day chosen again, goes from £220 to £160. "No unpaid break" switched off the same way goes from £170 to £160.

A sub contractor booking opened and saved, in days on the Weekly report:

| Booking | Before saving | Website before | Website now |
|---|---|---|---|
| Full day | 1.00 | 1.06 | 1.00 |
| AM | 0.5 | 1.06 | 0.5 |

A material email: a fourth typed address was left out and the email went to the other three without saying so. It now says the limit and sends nothing.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | Edit booking keeps unchanged hours; Active users lists everyone once; sub contractor names kept; leave counts and order; no trade for an admin; shared name rule | `components/daily-overview/DailyOverviewBookingSheet.tsx`, `components/schedule/BookingEditSheet.tsx`, `components/projects/**`, `components/annual-leave/**`, `components/users/AddUserScreen.tsx` |
| iOS | Not in this PR. Exact files and lines in the hand-off. First: My Schedule's Edit booking still saves an unchanged booking as custom hours | `docs/ios-handoff/notes/v1.149.0.md` (iOS and Android) |
| Shared rule | `editSlotSave`, `editSlotHoursChanged`, `editHoursOnlySave`, `jobActiveUsers`, `findJobActiveUser`, `canViewJobActiveUsers`, `jobTileBadges`, `subcontractorBookingPeopleWriteFields`, `leaveRowsForPerson`, `materialOneOffRecipientsWith`, `inviteNeedsTrade`, `inviteTradeFields`, `personSignatureName` | `lib/canonical/*`, `docs/RULEBOOK.md` |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 23 Dec | 1. Saving a booking with unchanged hours keeps them | ✓ |
| 23 Dec | 2. Evening and Overtime kept in Scheduling's Edit booking | ✓ |
| 23 Dec | 3. Active users: hours of each booking's own day, rate and weekend rule | ✓ |
| 23 Dec | 4. Active users: unknown and former people shown | ✓ |
| 23 Dec | 5. Active users: one row for one person; tile agrees | ✓ |
| 23 Dec | 6. Active users: any manager of the job may open it | ✓ |
| 23 Dec | 7. Sub contractor names kept while the firm loads | ✓ |
| 23 Dec | 8. One row per leave record, requests newest first, no bank holidays in the day count | ✓ |
| 23 Dec | 9. A one-off address typed again replaces the old one | ✓ (already so on web; now the shared rule) |
| 23 Dec | 10. A send record stores the sender's name only | ✓ (already so on web; now stated) |
| 23 Dec | 11. "Safe to press Send again" on the website | ✗ after launch, as decided; recorded only |
| 23 Dec | 12. No trade for an admin | ✓ |
| 23 Dec | 13. One rule for a person's name | ✓ |

Owner confirmed 23 Dec:
1. Choosing another slot and coming back changes nothing. Times typed or a break switched on the way do count.
2. A one-off address typed but not added also replaces the listed one on Send, and Add works for a correction when three are listed.
3. An admin invitation sent before this version may still hold a trade; the person made from it gets none.

Display fix, not a choice: bank holidays never count as leave days, so the day counts on My annual leave and on a person's leave calendar now leave them out too.

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| Web `lib/daily-overview/bookingSheetSlot.ts` (Daily Overview sheet, `BookingEditSheet` in the project week, My Schedule and Schedule) | `editSlotSave` ✓; `BookingEditSheet`'s own slot list deleted |
| Web `lib/projects/activeUsers.ts`, `ProjectActiveUsersSection.tsx`, `ProjectWorkspaceChrome.tsx` | `jobActiveUsers`, `canViewJobActiveUsers`, `jobTileBadges` ✓ |
| Web `SubcontractorBookingEditSheet.tsx`, `ScheduleSubcontractorForm.tsx` | `subcontractorBookingPeopleWriteFields` ✓; own copy deleted. Edit sheet hours: `editHoursOnlySave` ✓; own code deleted |
| Web `PersonalLeave.tsx`, `OperativeAnnualLeaveManagement.tsx`, `OperativeAnnualLeaveCalendar.tsx` | `leaveRowsForPerson`, `leaveDaysInRange` ✓ |
| Web `MaterialsSendListSheet.tsx` (Add and Send) | `materialOneOffRecipientsWith`, `materialOrderRecipientCheck` ✓ |
| Web `AddUserScreen.tsx` | `inviteNeedsTrade`, `inviteTradeFields` ✓ |
| Web `overtimeUi.tsx`, `overtimeData.ts`, `orgHubUtils.ts`, `materialRequestSender.ts` | `personSignatureName` ✓ |
| iOS `MyScheduleView.swift` 1165, 1218; `BookingHoursEditSheet.swift` 2262 | own code ✗, hand-off |
| iOS `ProjectActiveOperativesView.swift`, `SubcontractorStore.swift`, `SubcontractorBookingEditSheet.swift`, `HolidayView.swift`, `MaterialsSendListSheet.swift`, `AddUserView.swift` | own code ✗, hand-off |

## Ways in checked

Read in the code, not clicked. Edit booking: Daily Overview row, project and small works week, My Schedule (self-booking and read-only). Active users: the job tile, the list, an older link to one person. Leave: My annual leave, Team, a person's calendar.

## Screen map rows updated

Job scheduling, Schedule subcontractors, Daily Overview, My annual leave, Operatives' leave, My Schedule, Add user, Active users, Send order to wholesaler.

## Deploy needed

Nothing to deploy: no Firestore rules, Storage rules, index or Functions change. The website deploys from `main`.

## minimumIosBuild needed

Not to publish this. One older iPhone screen pays differently, as it did before this change: My Schedule's Edit booking turns an untouched booking into custom hours (an untouched AM goes from £80 to £160 on the example day). Raise it to the iPhone build that fixes that.

## Not done / follow-ups

- iPhone and Android work: `docs/ios-handoff/notes/v1.149.0.md`.
- Answer 11 (the website remembering an unconfirmed send): after launch.
- Who decided an overtime line shows nothing, not the email, when they have no name (`lib/overtime/overtimeData.ts`).
- Leave dates on the website's cards use the computer's time zone (as before).
- An Evening or Overtime booking with no times moved to the manager schedule still goes there as a Full day: that schedule has no such slot.
- The website's sub contractor Edit booking still opens a stored AM or PM on the whole day's times (as before); saving it untouched keeps the AM.
- The name of a contact who left the firm is left out when others are changed and it cannot be told whose it is.
- The leave calendar question (P430) and the 1.145.0 and 1.146.0 questions are not touched.

## What I did NOT check

- No browser run, no iPhone or Android build, no production data.
- The security rules were read, not run: the website writes the same fields as before, or fewer.
- `xlsx` is missing on this machine, so two test files (`weeklyReportExport`, `variationWorkbook`) could not run here.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [ ] Every way in opened and matched (list them)
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01V4UhkUL3oSddxgVGm4FQhm
