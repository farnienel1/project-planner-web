# iOS follow-on — rulebook 1.143.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.142.0 → 1.143.0
Packed hash: 18accd80cea00495512cd7f8c7b35ec6f9c0d9a821bdd6f4e47685515b70b32b
Rulebook sha256: dd26d7b5b9c831fd41bd9ff37279e4c5a6abb86be0f25d8156342a03684a8d48
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: fd2a8c11cccd0d24d0e802ccf780d07e159386698be755a92e7b8e2ca1501363
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: APPROVED_CLASH_HEADERS, REPORT_PAY_FAILED_MESSAGE, WEEKLY_REPORT_BRAND, WEEKLY_REPORT_BUILD_FAILED_MESSAGE, WEEKLY_REPORT_CHOOSE_PERIOD_TEXT, WEEKLY_REPORT_EXCEL_FAILED_MESSAGE, WEEKLY_REPORT_GENERATED_LABEL, WEEKLY_REPORT_GENERATE_FAILED_MESSAGE, WEEKLY_REPORT_INVOICING_PERIOD_LABEL, WEEKLY_REPORT_PDF_FAILED_MESSAGE, WEEKLY_REPORT_PERIOD_LABEL, WEEKLY_REPORT_PRINT_FAILED_MESSAGE, WEEKLY_REPORT_SECTION_ICONS, WEEKLY_REPORT_TITLE, clashBookingPeople, clashClockText, clashJobPlaceLabel, clashManagerIdsFromUsers, clashTimeText, managerClashRows, operativeClashRows, reportPayCheck, unbookedLabourInputFromRecords, weeklyReportFeedKeepsSignedWeek, weeklyReportFeedWeeks, weeklyReportFigures, weeklyReportFileName, weeklyReportGenerateCheck, weeklyReportGeneratedLabel, weeklyReportIsAdditionalPlace, weeklyReportIsProjectPlace, weeklyReportLeavePeople, weeklyReportOrganization, weeklyReportPeriodText, weeklyReportPersonName, weeklyReportPersonRole, weeklyReportPersonTrade, weeklyReportSections, weeklyReportSheetRows, weeklyReportUserAndOperative
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/clashRows.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/timesheetPayrollLines.ts, lib/canonical/unbookedLabourInput.ts, lib/canonical/weeklyReport.test.ts, lib/canonical/weeklyReportData.ts, lib/canonical/weeklyReportFeed.ts, lib/canonical/weeklyReportPeople.ts, lib/canonical/weeklyReportSections.ts
Done when:
- [ ] Packed hash in iOS equals 18accd80cea00495512cd7f8c7b35ec6f9c0d9a821bdd6f4e47685515b70b32b
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 dd26d7b5b9c831fd41bd9ff37279e4c5a6abb86be0f25d8156342a03684a8d48)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.143.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.143.0

- **The Weekly report's figures, sections and words are rulebook rules** (§7; Android launch P236; owner decision 20 Dec, row 17), moved from web unchanged and locked by a golden record taken before the move (`lib/weekly-report/p236Golden.test.ts`: GB, US and New Zealand companies, signed, reopened, revised and live timesheets, five kinds of viewer, clash decisions, settings; each with its sections and the sha256 of the PDF, print page and Excel file). New `weeklyReportFigures`, `weeklyReportOrganization`, `weeklyReportLeavePeople`, `weeklyReportSections`, `weeklyReportSheetRows`, `weeklyReportPeriodText`, `weeklyReportGeneratedLabel`, `weeklyReportFileName`, `weeklyReportGenerateCheck`, `reportPayCheck`, `weeklyReportFeedKeepsSignedWeek`, `weeklyReportFeedWeeks`, `operativeClashRows`, `managerClashRows`, `clashTimeText`, `unbookedLabourInputFromRecords` and the report's messages (`WEEKLY_REPORT_*`, `REPORT_PAY_FAILED_MESSAGE`).
- 1.142.0's note on a timesheet line with no date is corrected (below).
- Contract: `ruleCalls` for the report.

## iOS work for 1.143.0

## iOS work (the Weekly report's "Generate Report", rulebook §7)

**Nothing breaks if you wait**, but owner decision 20 Dec row 17 is still owed on the iPhone, and calling these delivers it: approved operative clashes, one section per project plus "All Project Work", the file name, dates in the company's time zone, and the People column.

| Swift copy | Rulebook function |
|---|---|
| `Project Planner/Views/WeeklyReportView.swift` `buildExportSections`, `projectBreakdownSection`, `paySummarySection`, `subcontractorRows`, `clashExportCells`, `payeOvertimeRows`, `timesheetMoneyRows` | `weeklyReportFigures(input)`, then `weeklyReportSections(figures)` |
| `WeeklyReportView.swift` `generateReports` checks and `reportPayGate` | `weeklyReportGenerateCheck({ viewer, periodChosen, organizationPayStatus, bankHolidaysLoaded, buildFailed, people })`; `people` are `figures.pricedUserIds` and `pricedCatalogueOperativeIds` with each one's pay status |
| `Project Planner/Core/WeeklyReportExportBuilder.swift` `makeExports` file names (`WeeklyReport-<seconds>`) | `weeklyReportFileName({ periodStartDayKey, extension })` |
| `WeeklyReportExportBuilder.swift` `formatPeriod` (the phone's time zone) and the missing "Generated" line | `figures.periodText`, `figures.invoicingPeriodLabel`, `weeklyReportGeneratedLabel({ atMs, timeZone })` |
| `WeeklyReportExportBuilder.swift` `workbookEntries` rows | `weeklyReportSheetRows(...)`; keep making formula cells safe |
| `Project Planner/Core/WeeklyReportTimesheetFeed.swift` which signed weeks stay, and their order | `weeklyReportFeedKeepsSignedWeek`, `weeklyReportFeedWeeks` |

Keep in Swift: drawing the PDF, writing the .xlsx, section icons.

**The input** (both phones):
- `organization`: `weeklyReportOrganization(storedOrganisationDocument, nowMs)`.
- Records as the rulebook readers return them; a date may be an ISO instant or epoch ms.
- `timesheetSheets`: one per self-employed person per payment run in the range. `payrollLines` from `timesheetPayrollLines`; `change` from `signedTimesheetChangeForPeriod`, only when every booking of that run is loaded; `sheet` null when none is stored.
- `timesheetWeeks`: each fully signed sheet that `weeklyReportFeedKeepsSignedWeek` keeps, with its signed copy (`timesheetSignedSnapshot` when none is stored; never write it back), through `weeklyReportFeedWeeks`. `weekStart` and `weekEnd` are **instants** (the organisation's midnight), never bare day keys: a bare key is read a day late in New Zealand.
- `viewer`: always pass it. Without one, pay is hidden.
- Admins only, and the report never writes.

**Waiting for the owner** (`docs/OWNER_DECISIONS.md`, 23 Dec P236): waiting for bank holidays, the message when bookings did not load, the total rows, the order of people in a project. The rule holds web's way today; keep your own "bookings did not load" refusal until then.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync. `PaySummarySpacingTests` and `WeeklyReportBoldTotalsTests` test the Swift sections and go with them.

## New rulebook sections

- 1.143.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
