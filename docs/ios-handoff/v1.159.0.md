# iOS follow-on — rulebook 1.159.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.158.0 → 1.159.0
Packed hash: d134c45a4eb46d0725fbdacab389c995aae677ab9d566fe86c8166f78bfd21eb
Rulebook sha256: 8943bc7572bd113201b3a9d341f3974ab8e36fc91511af1537fe8e2fde07a18f
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: c6d4c6a0a0ed8c90997a44656db9014ec57a3eebdbc2f61231cd91efee9134a6
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: BOOKING_TIME_STEP_MINUTES, BOOKING_WHEEL_LATEST, clashBookingDayKey, clashCardEntry, managerClashCards, operativeClashCards, profileSaveStepFailedText
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/clashCardEntries.test.ts, lib/canonical/clashCardEntries.ts, lib/canonical/clashRows.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/launchR4.test.ts, lib/canonical/linkedRosterRow.test.ts, lib/canonical/linkedRosterRow.ts, lib/canonical/payeOvertime.ts, lib/canonical/weeklyReportData.ts
Done when:
- [ ] Packed hash in iOS equals d134c45a4eb46d0725fbdacab389c995aae677ab9d566fe86c8166f78bfd21eb
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 8943bc7572bd113201b3a9d341f3974ab8e36fc91511af1537fe8e2fde07a18f)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.159.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.159.0

- **A clash card's rows, card and Dismiss question from the bookings** (§5; Android P544; new `lib/canonical/clashCardEntries.ts`, moved from the website unchanged): `operativeClashCards`, `managerClashCards` (one call for a period: each clash of `operativeClashRows` / `managerClashRows` with its `entries`, `card` and `dismiss`) and `clashCardEntry` (one booking's row). They work from what `parseBookingDocument` and `parseManagerSiteBookingDocument` return, plus the jobs. The website's two builders are deleted.
- `operativeClashRows`, `managerClashRows` and their cards also take a booking's day as `dateMs` or `dayKey` (`clashBookingDayKey`), so a phone passes what the reader gave it. A booking whose day cannot be read is in no clash.
- **No double-booking warning about an erased person** (§5; Android P598; owner 23 Dec). `operativeClashRows`, `managerClashRows` and their cards leave the person out themselves; the copies of that check in the website's Warnings and in the weekly report are deleted, and nothing changes on either. The phones still show such a warning until they read these rows.
- **What the screen says when a profile was saved but a later step failed** (§11; Android P585): `profileSaveStepFailedText`, the website's words, moved unchanged.
- **The step of every start and finish picker** (§37; Android P583): `BOOKING_TIME_STEP_MINUTES` (15) and `BOOKING_WHEEL_LATEST` ("23:45"), exported from `bookingWheelTimes`; the website's own two numbers are deleted. No gap is kept between start and finish: `customHoursTimesError` alone refuses. Book labour's clock page follows the same step.
- **The overtime reopen notice's row id** (§25; Android P573): `overtimeReopenedNotifications` takes `changeId`, one id for the change, and then gives each row its document `id` (`overtimeReopened|{changeId}|{booking id}|{recipient}`), so a second replay of the same change writes no second notice. Without it nothing changes; the website passes none.
- **Book labour's quick button is "Full day" only** (§5; Android P580): confirmed, no change. AM and PM are not offered for a new booking since 1.20.0.
- **Figures and words are never cut off with "…" on the timesheet, overtime, price work and expenses PDFs** (§8, §25, §26; Android P597; website drawing only, no rulebook function, figure or saved field changes). On the timesheet PDF a wide amount ("CA$12,345.67", "Rate not set") keeps its right edge and starts further left, smaller only when there is no room; a long company name, person or revision note takes a second line; notes and job numbers take as many lines as they need. On the overtime and claims reports the values under the labels wrap, an amount wider than its column is drawn smaller, and a long word is split over lines instead of being cut or running off the page. Before, an ordinary price work evidence page printed its dates as "Wed 4 Nov – Mon …".
- On the timesheet PDF, a row that ends just after a page break no longer touches the row under it.
- Timesheets whose figures and names already fitted print exactly as before.

## iOS work for 1.159.0

# Phone work for 1.159.0 (letter L)

Line numbers are from `project-planner-ios` `origin/main` (cd9b924), 23 Dec. Keep today's behaviour wherever an owner question in `decisions.md` is still open.

## iPhone

| Item | Where | Replace with |
|---|---|---|
| P544 | `Core/WarningsComputation.swift` 1666 (`formatHours`), 1670 (`operativeTimelineEntry`), 1690 (`managerTimelineEntry`), 1627 (`clashPersonKind`); called at 624 and 1759–1767 | One call per scan: `operativeClashCards({ bookings, operatives, users, jobs, day, userIdAliases, timeZone, … })` and `managerClashCards({ …, managerBookings })`, the same input as `operativeClashRows` / `managerClashRows`. Pass the readers' rows as they are (`dateMs`). Each clash has `entries`, `card` (draw it) and `dismiss` (its question and keys). **The texts change on the iPhone in the cases of L-Q1 to L-Q4: ask first.** |
| P544 | `Models/OperativeBookingInterval.swift` 58 (`scheduleLabel`), 169 (`ScheduleCoverageFormat.hours`); `Models/ManagerScheduleInterval.swift` 65, 75 | Stay for their other screens; the clash card stops using them. |
| P585 | `Core/UserStore.swift` 4343 and 4352 (`syncStaffTradeFromUserToRoster`) | A staff save says nothing when the copy onto the Operatives row fails. Show `profileSaveStepFailedText({ step: 'operativesRecord', actor: 'staff', name, reason })`. |
| P585 | `Core/Rulebook+LinkedRosterRow.swift` 65–72 (`LinkedRowCopyResult.errorMessage`) | The same function with `actor: 'self'`; the words are the same. |
| P583 | `Views/BookLabourFlowView.swift` 1322–1340, 1498–1503, 1579 (the clock page's wheels) | Today: half-hour steps, Start kept 30 minutes before End, End up to 24:00. The rule: 15-minute steps (`BOOKING_TIME_STEP_MINUTES`) from 00:00 to `BOOKING_WHEEL_LATEST`, no gap kept, `customHoursTimesError` refuses. Open the wheels with `bookingWheelTimes`: a draft ending at 24:00 shows 23:45 and keeps 24:00 until the wheel is touched (`endMoved`). |
| P580 | `Views/BookLabourFlowView.swift` 1289–1317 (AM and PM buttons) | Nothing to do for users: `offeredSlots` never offers them. The dead buttons can go. |
| P581 | `Views/BookLabourFlowView.swift` 2754 (`BookLabourRectifyTimeline`) | Never used anywhere. Leave until L-Q5 is answered, then delete it or replace it. |
| P573 | `Core/NotificationService.swift` 1707 (`notifyOvertimeLineReopened`), `Core/OvertimeReopenNotice.swift` 51 | It decides the types, the deep link and the PAYE check in Swift. Call `overtimeReopenedNotifications` with `changeId` (the offline queue entry's id, else a new one per change) and write each row under its `id`, so a second replay writes nothing. |
| P572 | `SubcontractorBooking.bookedOperativeNames(subcontractor:)` | Works the names out in Swift, in no fixed order, on every save. Call `subcontractorBookingPeopleWriteFields` (since 1.144.0). |

**Erased people (P598, owner yes 23 Dec).** `WarningsComputation.swift` reads `operativeClashGroups` and `managerClashGroups`, which still list an erased person. Read `operativeClashCards` / `managerClashCards` (or the rows) instead: they leave the person out. This hides rows people see today, as the owner asked; the bookings stay.

## Android

- P544, issue #466 (`WarningsData.kt`, its own `ClashBooking`): `operativeClashCards` / `managerClashCards`; `dismiss` goes straight to the Dismiss question.
- P585, issue #505 (`strings_own_account.xml` 38 `profile_row_copy_failed`): `profileSaveStepFailedText`.
- P573, issues #493 and #72 (`OvertimeReopenNotices.kt` 185–203 on `booking-rules-144`): pass `changeId` and drop the app's own `notificationDocumentId` line. The id is the same one Android makes today, so nothing is told twice across the update.
- P583, issue #503: already as the rule. The step and last time are now exported.
- P580, issue #500: "Full day" only is right; close it.
- P581, issue #501: the iPhone shows no timeline there either; L-Q5.
- P570: `BookingEditRouting.next` already covers it; keep it. Always pass `timesChanged` to `editSlotSave`: without it, a change of the break alone on an Evening booking is lost.
- P569 (a) and (b): in Release G (`annualLeaveTeamPersonRow`, `teamLeaveHero`, `leaveRemainingAfterText`).

**Erased people (P598).** Take the clash rows or cards, not the groups: an erased person is left out for you.

## Fixtures

`cross-platform-contract.json` `ruleCalls`: `clashBookingDayKey`, `clashCardEntry`, `operativeClashCards`, `managerClashCards`, `profileSaveStepFailedText`, and `overtimeReopenedNotifications` with a change id.

## PDFs (P597)

Line numbers are from `project-planner-ios` `origin/main` (cd9b924), 23 Dec. Read in the code; not run on a phone.
File: `Project Planner/Views/InvoicingView.swift`, `InvoicePDFBuilder` (starts at 10409).

| What | Where | Today | Do |
|---|---|---|---|
| Row amount | 10614, 10633–10636 | Drawn in a box 56 wide and 18 high. A wider amount wraps and only its first line shows, with no "…": "kr 12,345.67" can print as "kr" alone. | Draw it right-aligned, on one line. The details end at `middleX + 190`, so there is room from `middleX + 200` to `margin + contentWidth - 8` (about 247 points): no amount needs a smaller size. |
| Total | 10663–10666 | Starts at `boxRect.maxX - 108` in size 20, with no limit: "CA$12,345.67" (about 130 wide) runs out of the box, a larger one off the page. | End it 14 points inside the box and measure it to the left; smaller only if it would reach the label. |
| Notes | 10684–10694 | Each note gets a box 30 high but the next starts 20 lower: a note of two lines prints over the next one, and a third line is lost. | Use `wrappedHeight` and move down by it, with the page check inside the loop. |
| Job number | 10620–10623 | No width limit: longer than 74 points it prints over the project name. | Wrap it in 70 points and let the row grow (`rowHeight`, 10604), as the website does now. |
| Values under a label | 10500–10507 | Two lines fit (30 high); a third is lost. | Fine for normal names. Drawn smaller when two lines do not hold it. |

Price work and expenses report, `Project Planner/Views/Overtime/PayeClaimReportPDF.swift`: the amount column is 66 points of text for price work and 76 for expenses (225–231). A wider amount wraps inside 40 points (256, 296), so all of it shows, but a figure can be split over two lines. Draw it smaller on one line instead. The values under the labels already wrap (193).

Overtime report: no change needed; its figures are short.

Test with "CA$12,345.67", "kr 12,345.67" and a 40-character job number.

## New rulebook sections

- 1.159.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
