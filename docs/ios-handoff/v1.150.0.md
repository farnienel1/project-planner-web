# iOS follow-on — rulebook 1.150.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.149.0 → 1.150.0
Packed hash: 946c291b183c847dce413af65973e95a5281546e1cf6da02df257661e442c612
Rulebook sha256: b8ff61d7d18c80d7c9fce73d8eeda2809b2007bd9cd247fc53286218b29b4210
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: efa8c6a95797c058c9ec48a0e10b1f17b82728f30878e992e3d0fe83257c24c0
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: WEEKLY_REPORT_TIMESHEET_LIMIT, payRunsOverlapping, reportChangeFields, reportReadsCheck, timesheetLoadedSheet, timesheetLoadedSignedCopy, weeklyReportTimesheetInputs, weeklyReportTimesheetReads
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/timesheetLoadedSheet.ts, lib/canonical/weeklyReportSections.ts, lib/canonical/weeklyReportTimesheets.test.ts, lib/canonical/weeklyReportTimesheets.ts
Done when:
- [ ] Packed hash in iOS equals 946c291b183c847dce413af65973e95a5281546e1cf6da02df257661e442c612
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b8ff61d7d18c80d7c9fce73d8eeda2809b2007bd9cd247fc53286218b29b4210)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.150.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.150.0

- **Which timesheets the Weekly report counts is one rulebook rule** (§7, §8; Android P542). New `lib/canonical/weeklyReportTimesheets.ts`: `weeklyReportTimesheetReads` (whose timesheets to read: everyone who submits timesheets for a pay run overlapping the report, asked pay run by pay run, at most 80 each) and `weeklyReportTimesheetInputs` (given the stored timesheet documents as they are: the approved weeks and the check lines, ready for `weeklyReportFigures`). Only a pay run's **latest version** counts: with an original and REV 1, REV 1 only. Also `payRunsOverlapping` and `reportChangeFields`. New `timesheetLoadedSheet.ts`: `timesheetLoadedSheet`, `timesheetLoadedSignedCopy`, the one reader of a stored timesheet; every stored date in it is read with `documentInstantMs`, so a date held as `{ seconds, nanoseconds }` is never lost. Moved from web unchanged; web's own copies are deleted. Reuses `timesheetParticipant`, `timesheetVersionsForPeriod`, `timesheetLatestVersion`, `signedTimesheetBookingChanges`, `timesheetChangesWithLateExtras`, `signedTimesheetChangeForReports`, `timesheetSignedSnapshot`, `timesheetPayrollLines`, `timesheetEntryFingerprintMap`. No figure on web's report changes.
- **A report is never built from half the data** (§7; owner decision 23 Dec). New `reportReadsCheck`: when anyone's timesheets, the pay-rate history, the approved clashes or (Payrun Snapshot) the overtime, price work and expense records cannot be loaded, the report stops, names the people and offers Retry. Before, web left the person's timesheets out and built the report from their bookings without saying so. A person with no timesheet is not a failure. On for web's Weekly report. The Payrun Snapshot stops the same way when someone's timesheets or the overtime, price work or expense records cannot be loaded; it does not read the pay-rate history or the approved clashes itself. Changing the period (or the company) while a report is loading drops the late answer, so it never opens under the new period.

## iOS work for 1.150.0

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

## New rulebook sections

- 1.150.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
