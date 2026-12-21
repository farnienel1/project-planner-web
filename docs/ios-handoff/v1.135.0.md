# iOS follow-on — rulebook 1.135.0

Generated 2026-12-21 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.134.0 → 1.135.0
Packed hash: 826199bbfa15ea1f192383d16f68a2723bb99b9decba5f6dc988f2d95792346f
Rulebook sha256: 0565ced3cbb530eb9db93dd9edfc312f074afbb86179f801dabe53b3a43b74d3
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 9d4f70d1e58b5d6e00c4ec1e24b5b2d39d8dbd9fd295902ec4d753805536491a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TIMESHEET_CHANGE_SCAN_RUNS, TIMESHEET_LINES_FAILED_MESSAGE, TIMESHEET_OVERTIME_LINE_MIN_HOURS, TimesheetPayrollLinesError, formatTimesheetHours, personRateHistoryIds, signedTimesheetChangeForPeriod, timesheetBookingDocuments, timesheetLinkedOperative, timesheetPayrollLines, timesheetPayrollLinesOrThrow, timesheetScheduleLabel, timesheetSignedCopyStoredFields, timesheetSignedLiveLines, timesheetSignedSnapshot
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/timesheetPayrollLines.ts
Done when:
- [ ] Packed hash in iOS equals 826199bbfa15ea1f192383d16f68a2723bb99b9decba5f6dc988f2d95792346f
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0565ced3cbb530eb9db93dd9edfc312f074afbb86179f801dabe53b3a43b74d3)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.135.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.135.0

- **A timesheet's labour lines, its change state for one pay run and its signed snapshot move into the rulebook** (§8; P232, Android launch item 9). New: `timesheetPayrollLines`, `timesheetPayrollLinesOrThrow`, `TimesheetPayrollLinesError`, `TIMESHEET_LINES_FAILED_MESSAGE`, `signedTimesheetChangeForPeriod`, `timesheetSignedSnapshot`, `timesheetSignedCopyStoredFields`, `timesheetBookingDocuments`, `timesheetSignedLiveLines`, `timesheetLinkedOperative`, `TIMESHEET_CHANGE_SCAN_RUNS` (6); moved from web unchanged: `personRateHistoryIds`, `timesheetScheduleLabel`, `formatTimesheetHours`, `TIMESHEET_OVERTIME_LINE_MIN_HOURS`. Web `collectTimesheetPayroll`, `periodBookingChanges` and `applyWeeklyReportOverride` are thin wrappers; web output locked by golden tests recorded before the move (`lib/timesheets/p232Golden.test.ts`). No figure changes. Where the iPhone's own collector differs, listed in the iOS hand-off as owner questions.

## iOS work for 1.135.0

Timesheet lines, change state and signed snapshot (P232, Android launch item 9), `lib/canonical/timesheetPayrollLines.ts`. A move from web; no web figure changed. Nothing on iOS has to change now: the iPhone keeps `TimesheetPayrollCollector` and `TimesheetWeeklyReportOverrideBuilder` until it chooses to call these through `CanonicalBusinessEngine`.
- Lines: `timesheetPayrollLines({ person, payProfile?, aliasUserIds?, bookings, managerSiteBookings, operatives, jobs, payRateHistory, policyState, period: { startDayKey, endDayKey }, timeZone })` → `{ lines, shiftCount, totalHours, overtimeHours, baseAmount, overtimeAmount, calculationFailed }` (instants as ISO or epoch ms; lines carry `dateMs` and `dayKey`).
- Change state for one pay run: `signedTimesheetChangeForPeriod({ sheet, ...inputs, liveLoaded, payLoaded, selfSigned })`; lists check `TIMESHEET_CHANGE_SCAN_RUNS` (6) recent runs. It throws `TimesheetPayrollLinesError` when the bookings have loaded but the lines cannot be worked out; show the error, never "changed".
- Signed snapshot: `timesheetSignedSnapshot({ sheet, lines, approver, person, approvedAtMs, selfSigned, policyState, timeZone, rebuildSnapshot?, refreshSignedMoney? })` → `{ override, timestampFields, signedCopy, unchanged }` or null; write each path in `timestampFields` as a Firestore Timestamp.

Where the iPhone's collector differs from the rule today (owner questions; nothing changes until the iPhone calls the rule):
1. PAYE days: the iPhone puts a PAYE-day booking on the sheet as a £0 line and adds its hours to the sheet's total hours; the rule (web) leaves PAYE days off the sheet (§8 1.11.0). Consequence once the iPhone calls the rule: a person who switched between PAYE and self-employed inside a pay run sees fewer lines and fewer hours on the iPhone, matching web.
2. A line's date: the iPhone dates each line at midnight of its day; the rule keeps the booking's stored instant (sort order within a day can differ when two bookings start the same day).
3. The live-rate fallback row: with several `operatives` rows on one email the iPhone uses the first matching row; the rule uses the preferred row (active, most qualifications, newest). Consequence: only for someone with no rate history and two rows with different live rates, the iPhone could price at the other row's rate.
4. Overlap flags: with no organisation document passed the iPhone reads named slots under one policy, not each day's working hours.
5. A failed script call: the iPhone keeps the lines that did work and marks the summary failed; the rule gives no lines at all when it fails.
6. Display fields: the iPhone sets `otClockHours` on every overtime line and calls the base rate `otBaseDayRate`; the rule sets `otClockHours` only when an unpaid break came off and names the base rate `otBaseRate` (display only, amounts equal). A line built with a paid day below 1 hour divides by 0.01 on the iPhone and pays 0 in the rule (§8 1.12.0).
7. Snapshot: the iPhone refuses to write the snapshot when the writer is not a reviewer of a sheet that needs a counter-signature, and repairs an empty snapshot only once its inputs are ready; web decides those before calling the rule (the rule does not check who writes).

## New rulebook sections

- 1.135.0 — 2026-12-21

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
