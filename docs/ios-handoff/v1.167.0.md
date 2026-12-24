# iOS follow-on — rulebook 1.167.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.166.0 → 1.167.0
Packed hash: e12ddc2fe52ee8c85ee3815b7286d1f8e464ad31373c0ba1182287c6a8aee15c
Rulebook sha256: b1c45134cee6e4b42967574d5df3ead2842d9910e1429ecaeb4cce67f83683c6
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: a787b0d41a3eca7a8a317b766f23415e1abc1d4f6c8b6a218b829c168ed3dc5a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: OVERTIME_QUARTER_HOUR_MESSAGE, OVERTIME_TIME_STEP_MINUTES, TIMESHEET_ENTRY_DECLINED_WAITING_LABEL, TIMESHEET_SIGN_CHANGED_MESSAGE, overtimeCogStart, signedTimesheetBookingRecordsDiffer, timesheetEntryDeclinedWaiting, timesheetKeepDeclinedEntries
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/overtimeChoices.ts, lib/canonical/payeOvertime.ts, lib/canonical/reportPay.ts, lib/canonical/timesheetBookingChanges.ts, lib/canonical/timesheetEntryReviews.ts, lib/canonical/timesheetManagerChanges.ts, lib/canonical/timesheetOwnerSign.ts, lib/canonical/timesheetPayrollLines.ts, lib/canonical/timesheetSavePlan.ts, lib/canonical/timesheetSignChanged.test.ts, lib/canonical/weeklyReportPay.ts, lib/canonical/weeklyReportTimesheets.ts
Done when:
- [ ] Packed hash in iOS equals e12ddc2fe52ee8c85ee3815b7286d1f8e464ad31373c0ba1182287c6a8aee15c
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b1c45134cee6e4b42967574d5df3ead2842d9910e1429ecaeb4cce67f83683c6)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.167.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.167.0

- **A person signs the figures they saw** (§8, owner decision 24 Dec, P601): `timesheetSavePlan` refuses the person's new signature with `TIMESHEET_SIGN_CHANGED_MESSAGE` when a price work entry, an expense, a late extra, a decision or a booking changed after they opened the sheet; the app loads it again and the next Sign signs the new figures. New input `bookingsShown` (`signedTimesheetBookingRecord` of the lines on the page when they opened it to sign), compared by the new `signedTimesheetBookingRecordsDiffer`. Their own change just before Sign, one that waited offline and a signature sent again still sign. The line manager's decisions on price work, expenses and booking lines count before anybody signs too: the person's page, the invoice, the PDF, the list, the totals and the Weekly report of a sheet that is not exported all give the figure its signed copy will hold (`timesheetInvoiceRows`: `applyLabourReviews` missing). An exported timesheet keeps its figures in every one of them.
- **Overtime times go in quarter hours** (§25, owner decision 24 Dec): `overtimeEditValidationError(change, kept)` refuses a changed start or finish off 00, 15, 30 or 45 minutes (`OVERTIME_QUARTER_HOUR_MESSAGE`). An end left as the booking or the waiting request had it passes, so the rate of an old booking at 07:40 can be changed and an old request approved. The ⚙ event of `overtimeChoiceAfter` takes the `booking`, and for whoever decides a request its `requestLine`, as `overtimeCogPreview` does; the new `overtimeCogStart` opens the ⚙ at the times and rate asked for.
- **Pay: a declined item the person changes stays at £0 until it is approved** (§8, owner decision 24 Dec, T10): `timesheetEntryDecision` reads it as `pending` with a revised amount of 0, on sheets with a review map and on older ones, for self-signed people too; `timesheetSavePlan` and `timesheetOwnerEntriesNext` (new `timesheetKeepDeclinedEntries`) write and show it so. New `timesheetEntryDeclinedWaiting`, `TIMESHEET_ENTRY_DECLINED_WAITING_LABEL`. A declined entry is left out of a `raw` invoice too. Timesheets signed off, exported, or whose signed copy already pays the entry do not change, nor does a revision of an exported one: what was paid stays paid.

## iOS work for 1.167.0

Three answers of the owner on timesheets (24 Dec, "Yes to all"). They change what a person is paid or signs, so all three go into the same iPhone build.

**1. A person signs the figures they saw.** `timesheetSavePlan` refuses a new signature with `TIMESHEET_SIGN_CHANGED_MESSAGE` when something changed after they opened the sheet. Pass `loaded` (the sheet as it was on the page; null only when nothing was stored then) and `bookingsShown`: `signedTimesheetBookingRecord` of the live lines when they opened the sheet to sign. Read the bookings again just before signing. On a refusal show the message, load the sheet again and close the signature box; the next Sign signs the new figures. A signature that waited offline and is refused is dropped with the message, never sent again by itself. Show the line manager's decided amounts (price work, expenses and booking lines), and the total with them, before the person signs too: `timesheetTotals` and the invoice (`timesheetDocumentLines`) in `decided` mode, leaving `applyLabourReviews` out: the rule then counts the labour reviews on every sheet that is not exported. An exported sheet must keep the figures it had: give the rule its `exportedAt`, and use the mode you used before. Wait for your own earlier saves of the sheet before you send the signature.

**2. Overtime times go in quarter hours.** The ⚙ event of `overtimeChoiceAfter` takes the `booking`; `overtimeEditValidationError(change, kept)` gives `OVERTIME_QUARTER_HOUR_MESSAGE`. An end left as the booking or the waiting request had it passes. The ⚙ opens at `overtimeCogStart({ booking, requestLine })`; whoever decides a request gives its `requestLine` there, to `overtimeCogPreview` and to the ⚙ event.

**3. A declined item the person changes stays at £0 until it is approved.** It reads as `pending` with a revised amount of 0 (`timesheetEntryDeclinedWaiting`), so `effectiveAmount` has to be 0 for it. A sheet given to the rulebook from the app's own copy carries `exportedAt` and `revision` (above 0 on a revision): a revision keeps what the exported sheet paid. Write the entries the plan of a person's signature returns, with or without a line manager. Never set a declined entry back to `approved` or to a plain `pending` in the app. The words are `TIMESHEET_ENTRY_DECLINED_WAITING_LABEL`. A reviewer has ✓ ✕ ⚙ on it, on the sheet of a person who signs their own timesheet too.

`minimumIosBuild` needed: yes, the build that carries these three. An older build can still pay a declined item again after an edit, and signs without the check. The owner raises it when that build is out.

## New rulebook sections

- 1.167.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
