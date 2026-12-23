# Phone work for x.y.z (letter F)

Every item swaps a Swift copy for the rulebook call; no figure changes. Line numbers are approximate, on `project-planner-ios` `main`, 23 Dec.

## iPhone

| Item | Where | Replace with |
|---|---|---|
| P84 | `Views/PayrunSnapshotView.swift` 256–321 (`recompute`), `Core/Rulebook+SignedTimesheetChanges.swift` 690–850 (`SignedTimesheetChangeContext.change`), `Core/TimesheetPayrollPolicy.swift` 68 (the pay run of a sheet) | `payrunSnapshotBookingChanges` with every parsed sheet (`parsePayrunSnapshotSheet` plus the document exactly as stored as `sheet`, `invoiceGeneratedAt` and `approvedAt` included; dates as ISO text or epoch ms). Do not resolve `exportedAt` or read the entries first, and pass no `entryFingerprints`: the call does it. Each roster person needs `organizationSuperAdmin` (`isOrganizationSuperAdmin`), or a founder's own sheet reads as waiting for a line manager. Pass its `sheets` to `payrunSnapshotRows`. `bookingsLoadedFrom` is `"all"` or the first day the loaded bookings hold, null while they load. Keep waiting for the operatives list first, as today. While private pay is on, lay each pay record over its person before the call. |
| P84 note | same screen | The iPhone shows no "could not be checked" note. Keep it that way until the owner answers; the text is `PAYRUN_SNAPSHOT_SHEET_UNREAD_NOTE`. Log `unread`. |
| P276 | `Core/FirebaseBackend+Overtime.swift` 118–130 (`loadOvertimeReports`) | `overtimeReportsNewestFirst` |
| P277 | `Views/Overtime/OvertimeViews.swift` 428–451, 507–529, 536–545, 579–592, 936–975; `Views/Overtime/PayeClaimsViews.swift` 107–124, 145, 179–226, 261–276 | `PAYE_PAGES_COPY`, `payeRangeText`, `payePayrunPaidText`, `overtimeRequestTitle`. The rows already use the company zone (`reportGeneratedText`); keep them. Keep the button words that differ per section. |
| P91 | `Core/Offline/OfflinePolicy.swift` (`OfflineAction`): add the 11 ids; the parity test `OfflineBookingTombstoneTests.swift` ~102 walks `allCases`. Then ask the table at `OvertimeViews.swift` 711, 748, 762, 774, 886, 898, 1037, 1054; `PayeClaimsViews.swift` 139, 144; `InvoicingView.swift` 3139, 5301, 6940 | `offlineAvailability(id)` |
| P91 | `Views/WeeklyReportView.swift` Generate | Has no offline check today. Do not add one until the owner answers. |
| P92 | `Views/Overtime/ClaimEvidenceEditor.swift` 40 | `claimEvidenceHeadingText({ kind })` |
| P94 | `Views/Overtime/PayeClaimReportPDF.swift` 82 (page number), 337–344 (`notice`), 404 and 502 (approver captions), 645 (pages line), and the header captions | `siteAuditReportPageLabel`, `payeClaimReportNotice({ delivery: "shared" })`, `PAYE_CLAIM_REPORT_CAPTIONS` in capitals, `payeClaimEvidencePagesText` |
| P22 | `Views/InvoicingView.swift` 83, 2345, 2481, 4922, 8930–8942, 9734, 10872 | In the rulebook before this release: `timesheetsLandingIsAdmin`, `jobNumberSuggestions`, `timesheetExportFileName`, `timesheetGeneratedFileName`, `timesheetExportEmailData`, `TIMESHEET_LOOKBACK_PERIODS` |

## Android

- P84: `PayrunSnapshotBuilder.kt` ~160 can drop its known gap (issue #70) and call `payrunSnapshotBookingChanges`, with the stored document and `organizationSuperAdmin` on each person as above. Add a test for a draft revision.
- P91, P92, P94, P276, P277 (issues #71, #72, #76, #78, #186): call the functions above. An offline id with no answer is online only, never allowed.
- P87: `overtimeDirectWrites`, `canEditOwnBookingOvertime`, `bookingHoursChangedNotice`, `bookingHoursChangedRecipients`, `bookingCancelledNotices` exist; nothing new to wait for.
- P93: `reportPayCheck` (1.143.0) gives the Snapshot's sentence. The words about one person's own pay differ per app and stay in each app.
- P167 is left out of this release.

## Fixtures

`cross-platform-contract.json` `ruleCalls` has cases for every new JSON function, the 11 offline ids included.
