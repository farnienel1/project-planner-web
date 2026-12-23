# iOS follow-on — rulebook 1.142.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.141.0 → 1.142.0
Packed hash: 20fe1d4a9977c7ce5173f92c81987f260d6e6772ea863754d2f12ffe9f1fecf2
Rulebook sha256: 78ed590dd79717786b5c0f21464ad4298b7442c6c7dad4918d517d4154736533
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: c41bdbb42f6cc129d4a0aae31f8707217ea4d641ebaf9318e86714536e9b31e3
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TIMESHEET_DOCUMENT_BRAND, TIMESHEET_DOCUMENT_COLUMNS, TIMESHEET_DOCUMENT_EMPTY_MESSAGE, TIMESHEET_DOCUMENT_NOTES_TITLE, TIMESHEET_DOCUMENT_NO_RATE_TEXT, TIMESHEET_DOCUMENT_PAYMENT_RUN_LABEL, TIMESHEET_DOCUMENT_PERIOD_LABEL, TIMESHEET_EXPORT_MAX_ATTACHMENTS, TIMESHEET_EXPORT_MAX_ATTACHMENT_BASE64_CHARS, TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES, TIMESHEET_EXPORT_NO_SIGN_IN_EMAIL_MESSAGE, TIMESHEET_EXPORT_PAY_UNKNOWN_MESSAGE, TIMESHEET_EXPORT_REBUILT_CONFIRM, TIMESHEET_EXPORT_RECIPIENT_REFUSED_MESSAGE, TIMESHEET_EXPORT_RECOVER_HINT, TIMESHEET_EXPORT_SKIP_MESSAGES, TIMESHEET_EXPORT_TOO_LARGE_REASON, TIMESHEET_EXPORT_TYPED_RECIPIENTS_MAX, isClockSpanLabel, payLineDisplay, payLineQuantityText, signedLabourSlice, signedTimesheetLineDetails, timesheetDocument, timesheetDocumentLines, timesheetDocumentTotal, timesheetExportEmailData, timesheetExportFileName, timesheetExportIsRebuilt, timesheetExportPayRefusal, timesheetExportRebuiltNote, timesheetExportRecipientCheck, timesheetExportRunGroups, timesheetExportSkipLines, timesheetExportSkipReason, timesheetExportStampDecision, timesheetExportSummaryMessage, timesheetExtraDetails, timesheetGeneratedFileName, timesheetHoursRateLine, timesheetLabourDetails, timesheetPaymentRunStamp, timesheetRateAnnotation, timesheetRateChangeNotes, timesheetRevisionCopy, timesheetSignatureNotes
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidLaunchR2.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/companyLogo.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/englishText.ts, lib/canonical/index.ts, lib/canonical/timesheetDocument.ts, lib/canonical/timesheetExport.test.ts, lib/canonical/timesheetExport.ts, lib/canonical/timesheetPayLineText.ts
Done when:
- [ ] Packed hash in iOS equals 20fe1d4a9977c7ce5173f92c81987f260d6e6772ea863754d2f12ffe9f1fecf2
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 78ed590dd79717786b5c0f21464ad4298b7442c6c7dad4918d517d4154736533)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.142.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.142.0

- **Exporting timesheets by email, and the timesheet PDF, are rulebook rules** (§8; Android launch P235), moved from web unchanged and locked by a golden record taken before the move (`lib/timesheets/p235Golden.test.ts`: 20 named documents and every collected timesheet both ways, each with its rows, total, the sha256 of the whole PDF and print page, and the PDF's text; notes, file names, skip reasons, the message after an export and the email of each run). New `timesheetExportStampDecision`, `timesheetExportRunGroups`, `timesheetPaymentRunStamp`, `timesheetExportFileName`, `timesheetGeneratedFileName`, `timesheetExportEmailData`, `timesheetExportRecipientCheck`, `timesheetExportSkipReason`, `timesheetExportSkipLines`, `timesheetExportPayRefusal`, `timesheetExportSummaryMessage`, `timesheetExportRebuiltNote`, `timesheetExportIsRebuilt`; `timesheetDocumentLines`, `timesheetDocumentTotal`, `timesheetDocument`, `timesheetSignatureNotes`, `timesheetRateChangeNotes`, `timesheetRevisionCopy`; the line text `payLineDisplay`, `timesheetLabourDetails`, `signedTimesheetLineDetails`.
- New date style "Tue 17 Nov" (`englishText.ts`, `shortWeekdayDayShortMonth`), web's old text on every day of 2025 to 2029 in four zones. A row stored with no date prints none.
- **`companyLogoStoragePath` refuses an organisation id of "." or ".."** (review of 1.141.0).
- Contract: `ruleCalls` for each.

## iOS work for 1.142.0

## iOS work (exporting timesheets by email, and the timesheet PDF, rulebook §8)

**Nothing has to change for this release.** Web's export and PDF moved into the rulebook unchanged; the iPhone's own keep working.

Wait for the owner's answers (`docs/OWNER_DECISIONS.md`, 23 Dec P235) before replacing the rows marked "after the answers": the two apps differ there and the rule holds web's way today.

| Swift copy (`Project Planner/Views/InvoicingView.swift` unless named) | Rulebook function | When |
|---|---|---|
| `Project Planner/FirebaseBackend.swift` export stamp (missing, already exported, `superseded`, late extras) | `timesheetExportStampDecision({ stored, nextVersionExists, weeklyReportOverride, sheetDocId })`; keep passing `nextVersionExists` | any time |
| `exportSignedTimesheets` (runs, counts, links only when the files are too big) | `timesheetExportRunGroups(sheets)`, `timesheetExportEmailData({ run, files })`; follow `delivery` | any time |
| the payment run stamp and `timesheetPDFFileName` | `timesheetPaymentRunStamp(startDayKey, endDayKey)`, `timesheetExportFileName` | after the answers (dates) |
| `TimesheetExportHelper.signatureNotes`, `InvoicePDFGenerationSupport.rateChangeNotes` | `timesheetSignatureNotes`, `timesheetRateChangeNotes` | after the answers (dates) |
| `InvoicePDFGenerationSupport.invoiceLineItems` | `timesheetDocumentLines`, `timesheetDocumentTotal` | after the answers (the sum on a line) |
| the words in `InvoicePDFBuilder.makePDF` | `timesheetDocument`; keep the drawing | after the answers |
| the one message for a skipped sheet | `timesheetExportSkipReason`, `timesheetExportSkipLines` | after the answers |

**The email goes only to the exporter's own sign-in email.** Keep that; `timesheetExportRecipientCheck` is the rule.

**When adopting the rows:** pass the stored sheet, the lines of `timesheetPayrollLines`, `policyState` and `timesheetDaysForPerson`; `extrasMode` is `decided` for an export.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync; no Swift test changes.

## New rulebook sections

- 1.142.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
