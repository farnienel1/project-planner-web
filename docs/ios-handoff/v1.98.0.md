# iOS follow-on — rulebook 1.98.0

Generated 2026-12-01 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.97.0 → 1.98.0
Packed hash: 097dcaa302f6bb177647ee6be17833ee172cd85c4d76fc77c85c62a68472cf72
Rulebook sha256: 35a3fb64552452c4c4ecf2860e07bc6ee79886f95daf715c41cf7918d26bf6e5
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 713114761ecf204c48aba9480e004c0e725c00286dc2c9818f2574d36c98cf92
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: BOOKING_RESTORED_FROM_FIELD, SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE, TIMESHEET_LATE_EXTRA_CHANGED_WAITING_LABEL, TIMESHEET_PAY_CHANGED_NOTICE_TITLE, TIMESHEET_PAY_CHANGED_REVIEWER_NOTICE_TITLE, TIMESHEET_REVISION_CANCEL_KEPT_MESSAGE, TIMESHEET_SIGNED_PAY_CHANGED_NOTICE_MESSAGE, operativeRowBookingRelink, timesheetLateExtraSignedAmount, timesheetPayChangedNoticeId, timesheetPayChangedReviewerNoticeText, timesheetPayRateChangeNotice, timesheetRevisionCancelOutcome
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookings.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/payrunSnapshot.ts, lib/canonical/timesheet154.test.ts, lib/canonical/timesheetBookingChanges.ts, lib/canonical/timesheetBookingNotice.ts, lib/canonical/timesheetLateExtras.ts, lib/canonical/timesheetReviewBookingWrites.ts, lib/canonical/timesheetReviewerUndo.ts, lib/canonical/timesheetRevisionDraft.ts, lib/canonical/weeklyReportPay.ts, lib/canonical/operativeRowRelink.ts
Done when:
- [ ] Packed hash in iOS equals 097dcaa302f6bb177647ee6be17833ee172cd85c4d76fc77c85c62a68472cf72
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 35a3fb64552452c4c4ecf2860e07bc6ee79886f95daf715c41cf7918d26bf6e5)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.98.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.98.0

- **A pay change after sign-off goes back to the line manager** (§8, owner decision 1 Dec, item 1): `signedTimesheetBookingChanges` compares a counter-signed, unexported sheet's live booking pay with its signed copy (`payLoaded`, a 1.97.0+ record, no line review); `waitingFor: 'lineManager'`, `payChangedBookingIds`, new `SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE`; `SignedTimesheetSheet.payrollLineReviews`; `timesheetSignedNoticeText` takes `payChanged` (`TIMESHEET_SIGNED_PAY_CHANGED_NOTICE_MESSAGE`). Exported sheets unchanged.
- **Pay-change notice** (§8, §13, item 2): new `timesheetPayRateChangeNotice`, `timesheetPayChangedNoticeId`, `timesheetPayChangedReviewerNoticeText`, `TIMESHEET_PAY_CHANGED_NOTICE_TITLE`, `TIMESHEET_PAY_CHANGED_REVIEWER_NOTICE_TITLE`; new Cloud Function `timesheetPayRateChangedNotice` (`operativeDayRateHistory` create). Working-hours changes and the lists / hub triangle: not yet (listed).
- **Weekly report check line and Payrun Snapshot** (§7, items 3, 4): a waiting label replaces the bucket word; "Invoice" → "Timesheet" on the check line.
- **Cancel revision** (§8, items 5, 6): `BOOKING_RESTORED_FROM_FIELD` (`restoredFrom` on a re-created booking, read by `parseBookingDocument` / `parseManagerSiteBookingDocument` / `timesheetReviewBookingDocument`, `SignedTimesheetBookingDocument.restoredFrom`) — the exported version no longer reads "Revision due" after a cancelled ✕; `timesheetRevisionCancelOutcome`, `TIMESHEET_REVISION_CANCEL_KEPT_MESSAGE` — the draft is kept when anything could not be undone; `timesheetRevisionCancelConfirmMessage` wording.
- **Late extras edited after approval** (§8, item 7): `timesheetSnapshotMoneyRowsCurrent` keeps the signed row while a `stale-review` late extra waits; `TIMESHEET_LATE_EXTRA_CHANGED_WAITING_LABEL`, `timesheetLateExtraSignedAmount`; `timesheetLateExtraLabel` returns it for a stale review.
- **Relinking bookings filed under an operatives row** (item 8): new `operativeRowBookingRelink` (`lib/canonical/operativeRowRelink.ts`) and the owner script `scripts/relink-operative-row-bookings.mjs` (dry run by default); a test proves the move never reopens a signed sheet or makes a revision due.
- Owner decision recorded (item 9): Tentative bookings keep being paid like Confirmed — no change.

## iOS work for 1.98.0

## iOS work for 1.98.0 (owner decisions 1 Dec)

1. **Pay change after sign-off (item 1).** No new call: `signedTimesheetBookingChanges` now also reads a counter-signed, unexported sheet whose live booking pay differs from the signed copy's `weeklyReportOverride.lines[].amount` — `waitingFor: 'lineManager'`, `payChangedBookingIds`, `reviewerMessage` `SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE`. It needs what 1.97.0 already asked for: `amount` on the live lines, `payLoaded: true` once the pay inputs have loaded, and the sheet's `payrollLineReviews` passed in the sheet dictionary (a reviewed booking is never compared). Make sure the snapshot lines iOS passes carry `amount`. The review screen then treats it like any reopened sheet waiting for the line manager (counter-sign again rebuilds the signed copy; no export, no invoice). When the line manager counter-signs it, pass `payChanged: true` to `timesheetSignedNoticeText` (when `payChangedBookingIds` was not empty and `waitingFor` was `lineManager`).
2. **Pay-change notice (item 2).** Server only (`timesheetPayRateChangedNotice`). iOS already routes `timesheet_bookings_changed` (person) and `timesheet_pending_manager_signoff` (line manager) — check the line manager's push opens that person's sheet for `dayKey`.
3. **Weekly report / Payrun Snapshot (items 3, 4).** Labels come from the rulebook (`weeklyReportPayRows`, `payrunSnapshotRows`); check no Swift code builds "Invoice …" or prefixes the bucket word itself.
4. **Restored bookings (item 5).** iOS's booking readers / the document builder for `signedTimesheetBookingChanges` must pass `restoredFrom` (read by `parseBookingDocument` / `parseManagerSiteBookingDocument`, `BOOKING_RESTORED_FROM_FIELD`) into each `SignedTimesheetBookingDocument`; and iOS Cancel changes must write the plan's `recreate.data` as given (it now carries `restoredFrom`). Then a cancelled ✕ no longer reads "Revision due".
5. **Cancel revision keeps the draft (item 6).** iOS already keeps the draft on a refusal; use `timesheetRevisionCancelOutcome({ refusedCount })` and `TIMESHEET_REVISION_CANCEL_KEPT_MESSAGE` for the decision and text.
6. **Late extras edited after approval (item 7).** In the person's late-extras list, when `timesheetLateExtraLabel` returns `TIMESHEET_LATE_EXTRA_CHANGED_WAITING_LABEL`, show the amount from `timesheetLateExtraSignedAmount(sheet, id)` beside it (not £0). Totals follow `timesheetSnapshotMoneyRowsCurrent` (unchanged call).
7. **Relink script (item 8).** Web-only owner script; nothing for iOS.

`minimumIosBuild`: recommended, not required (an older iPhone does not send a signed-off sheet back after a pay change and shows a cancelled ✕ as "Revision due").

## New rulebook sections

- 1.98.0 — 2026-12-01

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
