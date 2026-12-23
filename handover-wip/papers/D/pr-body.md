## Summary

Changes to the Weekly report (Android P542):

1. Which timesheets the report counts moves from web into the rulebook, so the iPhone and Android can call it: `weeklyReportTimesheetReads` and `weeklyReportTimesheetInputs`. Only a pay run's latest version counts. No figure on web's report changes.
2. A report that could not load someone's timesheets, the pay-rate history or the approved clashes now stops, names the people and shows Retry (`reportReadsCheck`). Before, web built the report without them and said nothing.
3. The Payrun Snapshot stops with the same kind of message when someone's timesheets, or the overtime, price work or expense records, cannot be loaded. It does not read the pay-rate history or the approved clashes itself. It uses the pay history the Weekly report last loaded, and shows no pay.
4. Changing the period or the company while a report is loading drops the late answer, so it never opens under the new period.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | Calls the rulebook; its own copies are deleted. Both screens stop with a message and Retry when a read fails. | `lib/weekly-report/loadTimesheetFeed.ts`, `reportReads.ts`, `loadPayrunSnapshot.ts`, `latestReport.ts`, `app/dashboard/weekly-report/page.tsx`, `components/weekly-report/WeeklyReportScreen.tsx`, `PayrunSnapshot.tsx`, `lib/timesheets/timesheetStorage.ts` |
| iOS | Not in this PR. Hand-off: replace the timesheet load with the rulebook, and stop on a failed read. | `Core/WeeklyReportTimesheetFeed.swift`, `Core/TimesheetPayrollPolicy.swift`, `Views/WeeklyReportView.swift`, `Views/PayrunSnapshotView.swift` |
| Shared rule | New `weeklyReportTimesheetReads`, `weeklyReportTimesheetInputs`, `payRunsOverlapping`, `reportChangeFields`, `timesheetLoadedSheet`, `timesheetLoadedSignedCopy`, `reportReadsCheck`. RULEBOOK §7. | `lib/canonical/weeklyReportTimesheets.ts`, `timesheetLoadedSheet.ts`, `weeklyReportSections.ts` |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 23 Dec | D-Q1 (a): a report that could not load everything stops, names who and shows Retry; the Payrun Snapshot too, for what it reads itself (timesheets, overtime, price work, expenses) | ✓ web and rulebook; ✗ iPhone (hand-off) |
| 23 Dec | D-Q2: whose timesheets count is asked pay run by pay run | ✓ web already; ✗ iPhone (hand-off) |
| 23 Dec | D-Q3: timesheets under an old id stay left out; count them first | ✓ kept; the rule returns a list of ids; counting script is a follow-up |

Judgement calls for the owner to confirm:

1. The Payrun Snapshot also stops when overtime, price work or expense records fail to load.
2. If the approved clashes cannot be read again after un-approving one, the open report closes with the message and Retry.
3. Reports ask the server directly, so with no connection they stop.
4. If the payment runs have not loaded, Generate says it failed instead of building a report with no timesheets.
5. The limit of 80 timesheets per person stays.

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| web `lib/weekly-report/loadTimesheetFeed.ts` | `weeklyReportTimesheetReads`, `weeklyReportTimesheetInputs`, `reportReadsCheck` ✓ (own rule ✗ fixed here) |
| web `lib/timesheets/timesheetStorage.ts` | `timesheetLoadedSheet`, `timesheetLoadedSignedCopy` ✓ (own reader ✗ fixed here) |
| web `lib/timesheets/timesheetPayrollPolicy.ts` | `payRunsOverlapping` ✓ (own copy ✗ deleted) |
| web `lib/weekly-report/loadPayrunSnapshot.ts` | `reportReadsCheck` ✓ |
| web `components/weekly-report/WeeklyReportScreen.tsx`, `PayrunSnapshot.tsx` | show the answer ✓ |
| web `lib/timesheets/weeklyReportOverride.ts` | `timesheetSignedSnapshot` ✓ (unchanged) |
| iOS `Core/WeeklyReportTimesheetFeed.swift` `load`, `sheetEntry`, `mergeApprovedWeeks` | ✗ own rule (hand-off) |
| iOS `Core/TimesheetPayrollPolicy.swift` `payPeriodsOverlapping` | ✗ own copy (hand-off) |
| iOS `Views/WeeklyReportView.swift`, `Views/PayrunSnapshotView.swift` | ✗ no shared stop message (hand-off) |

## Ways in checked

By reading the code: the Weekly report page (menu, Home tile, quick action) and the Payrun Snapshot (its sidebar entry and the report's button). Each opens one of the two screens changed here. The PDF, Excel and HTML downloads are drawn from the same built report, so a stopped report has none.

## Screen map rows updated

Weekly report.

## Deploy needed

Nothing to deploy.

## minimumIosBuild needed

No. Web's figures do not change and nothing an older iPhone writes is refused. Until the iPhone hand-off is done, its report can still differ from web for someone who changed to or from PAYE inside the report's dates, or when a timesheet could not be loaded.

## Not done / follow-ups

- **Owner question:** web's Weekly report still says nothing if the bookings, manager schedule bookings, jobs, annual leave or subcontractor bookings fail to load. The iPhone already stops for bookings. Recommended next.
- iPhone: the hand-off above.
- A read-only script that counts timesheets filed under an old id (D-Q3).
- Former people's names and the bank holidays can still fail quietly on the report. The owner chose on 8 Dec to leave bank holidays as they are.
- Edit User still reads "Previous rates" quietly when the history fails.

## What I did NOT check

- No browser run: the message and the Retry button were tested in code, not seen.
- No phone build. The phones were read, not run.
- No production data. The comparison used made-up companies.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [x] Every way in opened and matched (list them) — read in code, not opened in a browser
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
