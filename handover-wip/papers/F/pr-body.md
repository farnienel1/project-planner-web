## Summary

The next open Android requests: Payrun Snapshot booking changes (P84), overtime and PAYE range pages' words (P277), saved overtime reports newest first (P276), what needs a connection (P91), the claim evidence heading (P92) and claim report words (P94). Each rule moves from the website into the rulebook unchanged and the website calls it.

Two things change on the website, both to match settled rules:

1. **Bug fixed.** On the Payrun Snapshot, a draft revision the line manager still holds read "REV 1 · waiting for Sam". It now reads "REV 1 · waiting for line manager" (rulebook 1.90.0).
2. A saved report's time is the company's, not the browser's: "24/11/2026, 14:05:33" reads "24 Nov 2026, 14:05"; "made 24/11/2026" reads "made 24 Nov 2026".

No pay figure or hours change. [Certain]: over 3,000 random companies the Snapshot rows were the same old and new, except 18 rows with a draft revision, where only that label changed.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | Calls the rulebook; two old files deleted; draft revision label; saved report times | `components/weekly-report/PayrunSnapshot.tsx`, `lib/weekly-report/payrunSnapshotData.ts`, `lib/weekly-report/loadTimesheetFeed.ts`, `lib/timesheets/timesheetQueue.ts`, `components/overtime/OvertimeScreen.tsx`, `components/overtime/PayeClaimsScreen.tsx`, `components/overtime/overtimeUi.tsx`, `components/claims/ClaimEvidencePicker.tsx`, `lib/overtime/overtimeData.ts`, `lib/payeClaims/payeClaimReportPdf.ts`, `lib/pdf/invoiceFamilyPdf.ts` |
| iOS | Not in this PR; exact spots in the hand-off | `PayrunSnapshotView.swift`, `OvertimeViews.swift`, `PayeClaimsViews.swift`, `PayeClaimReportPDF.swift`, `ClaimEvidenceEditor.swift`, `OfflinePolicy.swift` |
| Shared rule | §2, §7, §25, §26 | `lib/canonical/payrunSnapshotChanges.ts` (new), `payePages.ts` (new), `offlinePolicy.ts`, `claimEvidence.ts`, `payeClaims.ts`, `payeOvertime.ts` |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 24 Nov | Draft revisions stay with the line manager until sent (1.90.0) | ✓ now also on the website's Payrun Snapshot |
| 4 Nov | Guardrail 2: the organisation's time zone only | ✓ saved report times on the website |
| 20 Dec | Row 13: each app keeps its own first words after a claim report | ✓ `payeClaimReportNotice` `delivery` |
| 20 Dec | Row 12: claim photo size and stamp | ✓ unchanged (`CLAIM_EVIDENCE_PHOTO_SPEC`) |
| 23 Dec | Judgement call: a saved overtime report's time drops the seconds | owner to confirm |
| 23 Dec | Five differences between the website and iPhone (F-Q2, Q3, Q4, Q6, Q7) | ✗ waiting for the owner; each app stays as today |

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| web `components/weekly-report/PayrunSnapshot.tsx` | `payrunSnapshotChangeReader`, `payrunSnapshotRowHasUnreadSheet` ✓ (fixed here) |
| web `lib/weekly-report/payrunSnapshotData.ts` | `payrunSnapshotSheetWithChange` ✓ (fixed here) |
| web `lib/weekly-report/loadTimesheetFeed.ts` | `timesheetReportChangeFields` ✓ (fixed here) |
| web `lib/timesheets/timesheetQueue.ts` | `timesheetOwnerIdResolver` ✓ (fixed here) |
| web `lib/overtime/overtimeData.ts` | `overtimeReportsNewestFirst` ✓ (fixed here) |
| web `components/overtime/OvertimeScreen.tsx`, `PayeClaimsScreen.tsx`, `overtimeUi.tsx` | `PAYE_PAGES_COPY`, `payeRangeText`, `savedReportTimeText` ✓ (fixed here) |
| web `components/claims/ClaimEvidencePicker.tsx` | `claimEvidenceHeadingText` ✓ (fixed here); also shown on the timesheet page |
| web `lib/payeClaims/payeClaimReportPdf.ts`, `lib/pdf/invoiceFamilyPdf.ts` | `PAYE_CLAIM_REPORT_CAPTIONS`, `payeClaimEvidencePagesText`, `siteAuditReportPageLabel` ✓ (fixed here) |
| web `components/timesheets/TimesheetPeriodPage.tsx` ("piece(s) of evidence could not be shown…") | ✗ its own sentence about a timesheet, not a claim report; left alone because another change is open on that page (follow-up) |
| iOS `PayrunSnapshotView.swift`, `Rulebook+SignedTimesheetChanges.swift` | ✗ own loop over the sheets (hand-off) |
| iOS `OvertimeViews.swift`, `PayeClaimsViews.swift`, `PayeClaimReportPDF.swift`, `ClaimEvidenceEditor.swift`, `FirebaseBackend+Overtime.swift` | ✗ own words and sort (hand-off) |
| iOS `OfflinePolicy.swift` | ✗ 11 names to add (hand-off) |

## Ways in checked

By reading the code, not in a browser: Weekly report → Payrun Snapshot (button and sidebar entry); Timesheets → Overtime, Expenses & Price Work (own page and Users'); the evidence picker on Add Price Work, Add Expense and the timesheet forms. All reach the components above.

## Screen map rows updated

Weekly report; Overtime hub / users / person / lines; Overtime ranges; Price work & expenses.

## Deploy needed

Nothing to deploy.

## minimumIosBuild needed

No: no pay, hours or write change.

## Not done / follow-ups

- iPhone work: in the hand-off.
- The five owner questions above.
- `TimesheetPeriodPage.tsx` sentence about evidence not drawn.
- P167 left out of this release. P22, P87 and P93 needed no new function.

## What I did NOT check

- No browser run and no device build; no production data.
- The iPhone and Android code was read, not run.
- The Snapshot page was not rendered in a test. Its rows go through `payrunSnapshotSheetWithChange`, which is tested.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [x] Every way in opened and matched (list them)
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
