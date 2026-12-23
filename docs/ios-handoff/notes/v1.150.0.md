# iPhone work for Release D (read at origin/main cd9b924f; nothing changed there)

Not needed to raise `minimumIosBuild`. Until done, the iPhone's Weekly report can differ from web in the cases listed below.

## 1. Which timesheets count: call the rulebook
Replace `Project Planner/Core/WeeklyReportTimesheetFeed.swift` `load` (193–371), `sheetEntry` (378) and `mergeApprovedWeeks` (421) with:
1. `weeklyReportTimesheetReads({ users, range: { startDayKey, endDayKey }, invoicing, timeZone })` → `[{ personId, userIds, limit }]`. Read each id's stored timesheet documents (`settings` where `userId ==` the id), raw: `FirebaseBackend.swift:12127` `listTimesheetStates` decodes and collapses versions, so add a read that returns `{ id, data }` with dates as ISO-8601 text.
2. `weeklyReportTimesheetInputs({ users, operatives, storedSheets: [{ id, data }], bookings, managerSiteBookings, jobs, payRateHistory, policyState, invoicing, range, timeZone, bookingsCoverFromDayKey, nowMs })` → `{ weeks, sheets }`. Pass them to `weeklyReportFigures` as `timesheetWeeks` and `timesheetSheets`. The weeks are already merged, one per person; do not merge them again.
   - `bookingsCoverFromDayKey` is the first day the loaded bookings cover (null when unknown).
3. Delete the Swift copies: `payPeriodsOverlapping` (`Core/TimesheetPayrollPolicy.swift:265`, used at `WeeklyReportTimesheetFeed.swift:206`) → `payRunsOverlapping`; the "latest version" pick; the missing signed copy build (`TimesheetWeeklyReportOverrideBuilder.applyIfFullyApproved` call in this file only; its other callers stay).

What changes on the phone:
- **D-Q2 bug fix**: line 212 asks `participatesInTimesheets()` once per person for today. Someone who changed to or from PAYE has a signed timesheet left out, and the report prices bookings instead. The rule asks per pay run.
- **Phone-only copies**: `TimesheetDraftStore.load` / `refreshFromCloud` can feed a timesheet that was never saved. The rule takes stored documents only.
- **Names and roles** of approved weeks come from the rule ("Admin User" / "Operative" are the phone's own words; two accounts on one email take one name and trade there).
- **Evidence counts** on price work and expenses are filled in (the phone gives none).
- **Runs with no timesheet**: the phone passes no live lines for the check line; the rule returns what web shows.
- **80 per person**: the rule returns web's limit; the phone reads all today.

## 2. Stop when something could not be loaded (D-Q1)
`reportReadsCheck({ timesheetsFailedNames, payRateHistoryFailed, clashApprovalsFailed, payrunRecordsFailed })` → `{ ready, failedNames, message }`. When not ready: no report, show `message` and a Retry button.
- `WeeklyReportTimesheetFeed.swift:218` `try? … listTimesheetStates` hides a failed read. Collect the person's name instead. An empty list is not a failure. Read from the server, so a phone with no signal does not answer "none".
- `Views/WeeklyReportView.swift` `generateReports` (882; feed at about 912): call the check before building. Pay history already stops (`Core/PayInputsLoad.swift:28`); pass it into the same check so the words match.
- Approved clashes: `Core/WarningResolutionStore.swift:136` and `:162` listeners only print an error. The report must know when either has no server answer and pass `clashApprovalsFailed: true`.
- `Views/PayrunSnapshotView.swift` `load()` (220): the catch at 251 shows the raw error; show `message`, name the people, add Retry. `FirebaseBackend+PayeClaims.swift:507` `loadPayrunSnapshotSheetsWithDrafts` does not throw: it must report which people failed.

## 3. After the sync
Replay the new contract calls (`weeklyReportTimesheetReads`, `weeklyReportTimesheetInputs`, `payRunsOverlapping`, `reportReadsCheck`). Nobody has built or run this on a phone.

# Android
`core/data/.../WeeklyReportData.kt` has only the launch page's date ranges; no timesheet loading exists. Build it on the two functions above plus `reportReadsCheck`. Raw documents go in as stored, with dates as ISO-8601 text and ids in their stored case. There is no Kotlin copy to replace.
