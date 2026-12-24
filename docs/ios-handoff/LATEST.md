# iOS follow-on — rulebook 1.176.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.175.0 → 1.176.0
Packed hash: 48cf6f15f09da1cfb776342c11633c0a3732c2e5ee2da46670387c1e8e8face7
Rulebook sha256: 9682dc86980c51368f89eec3a498b1279e5c6aafd0ca0b0d6f6bdab21607c2cf
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: e8484abea88495b846cc223ce1e3645e4b48409a472518d0de95e7ea33257e4b
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: bankHolidayServiceAnswer, organizationPayPerson, weeklyReportUnreadNames, weeklyReportUnreadNotice
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bankHolidayRegionDays.test.ts, lib/canonical/bankHolidayRegions.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/payProfile.ts, lib/canonical/weeklyReportData.ts, lib/canonical/weeklyReportSections.ts, lib/canonical/weeklyReportTimesheets.test.ts, lib/canonical/weeklyReportUnread.test.ts, lib/canonical/weeklyReportUnread.ts
Done when:
- [ ] Packed hash in iOS equals 48cf6f15f09da1cfb776342c11633c0a3732c2e5ee2da46670387c1e8e8face7
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 9682dc86980c51368f89eec3a498b1279e5c6aafd0ca0b0d6f6bdab21607c2cf)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.176.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.176.0

- **An exported timesheet is the timesheet as it now stands** (§8, item 6). Website: something added, changed or removed while the export ran is in the signed copy, on the PDF and in the email; before, the PDF came from the copy read when the export began, so a £40 parking item could be missing from it. A sheet that may no longer be exported (late extras waiting, bookings changed, signature taken off) is left out and not marked exported.
- **A replaced timesheet is never exported** (§8, item 7). The website now looks for the newer version, as the iPhone and Android do, and names the person with the sheets already exported.
- **The Weekly report stops when anything is missing** (§7, item 8): bookings, jobs, leave, sub contractor bookings, bank holidays, as well as what stopped it before, all named in one message with Retry. `reportReadsCheck` gains `leaveFailed`, `bankHolidaysFailed` and `payFailedNames`; old callers read as before.
- **A country with no bank holiday list counts as none** (§4.1, `bankHolidayServiceAnswer`). The website's `/api/bank-holidays` answers an empty list for it, where it answered an error.
- **Only this company's rate in the Weekly report** (§8, item 9, `organizationPayPerson`). Somebody whose details could not be read is named: the report stops with Retry when trying again can help (`weeklyReportUnreadNames`), and is made with a line naming them, on the page and in every export, when the server refuses them (`weeklyReportUnreadNotice`). Before, it was made without a word. A PDF note longer than one line goes on to the next instead of being cut.
- Unchanged, compared with 1.172.0: 3,000 random ordinary exports and 1,500 random ordinary reports gave identical results.
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.176.0

Exports and the Weekly report. No new screen, button or step on the iPhone; Retry and its place stay as they are.

6. `FirebaseBackend.stampTimesheetExport` / `runTimesheetExportStamp`: today it writes the `weeklyReportOverride` built from the copy read at prepare, and `InvoicingView` (about line 6212) then saves and draws `row.draft`, that same older copy. Build the signed copy from `stored`, the sheet read inside the transaction (the same questions as at prepare: signed, `signedTimesheetActions(...).mayExport`, then `applyIfFullyApproved`), pass that copy to `timesheetExportStampDecision`, write it, and return the sheet as stamped; `TimesheetDraftStore.save`, `rememberLoadedCopy` and the PDF use the returned sheet. A sheet that no longer passes goes to `skippedLateExtras` / `skippedChanged` as at prepare. The transaction block is not on the main actor, so gather bookings, people and policy before it starts.
7. Already right (`superseded` → `skippedElsewhere`). No change.
8. `Core/ReportReads.swift` `check`: pass `leaveFailed`, `bankHolidaysFailed`, `payFailedNames`. `WeeklyReportView.generateReports`: `bookingsFailed` also covers jobs and sub contractor bookings; read again once what failed, as `ReportReads.bookingsFailed` does. `Core/BankHolidayService.swift` `fetchYear`: ask `bankHolidayServiceAnswer(http.statusCode)`; `none` is an empty, loaded year (`yearHasUsableCachedHolidays` treats an empty year as not loaded today), `failed` with no saved copy of that year is `bankHolidaysFailed`. The report must ask for the years of its own range before it reads `OrganizationBankHolidays.dayKeys` (line 1150).
9. Before the report prices anybody, put each person through `organizationPayPerson` with this company's pay profile. People in `members` who could not be read go to `weeklyReportUnreadNames` (its names to `payFailedNames`) and `weeklyReportUnreadNotice`, with `refused` true for `FirestoreErrorCode.permissionDenied` only. The line goes where `message` is shown, with no button, and under the Warnings Summary in `buildExportSections`.

`minimumIosBuild` not needed.

For Android, the same rules:

6. Already right. 7. Already right (`TimesheetExporter.kt`, `superseded`).
8. `WeeklyReportGenerator.bankHolidays`: a year that is missing or still loading when the wait ends now sets `bankHolidaysFailed`. `HttpNagerDateSource` already keeps 404 / 204 apart (`Fetch.NoData`) but answers null for both: answer an empty list for no data, and use `bankHolidayServiceAnswer`. Bookings, jobs and leave already stop the report, with the general message; pass them to `reportReadsCheck` (`bookingsFailed`, `leaveFailed`) so it says what is missing.
9. `WeeklyReportBuilder.people`: after `laid`, put each person through `organizationPayPerson`. `AnchoredPeople`: one the server refuses is left out without a word (known issue #594); for the report, pass refused and failed ids to `weeklyReportUnreadNames` (names to `payFailedNames`) and `weeklyReportUnreadNotice`; show the line where the generator's messages are and give it to `weeklyReportFigures` as `unreadNotice` (`weeklyReportSections` then prints it). The refused person is still left out of the roster.

## New rulebook sections

- 1.176.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
