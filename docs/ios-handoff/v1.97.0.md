# iOS follow-on — rulebook 1.97.0

Generated 2026-11-29 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.96.0 → 1.97.0
Packed hash: c76883cffd1e9337938d454c4e77ce15da2ae66b3d8c34dfc0ceda755aee1070
Rulebook sha256: 24aa6f08713305e65d244ec10f099ccf4a525bb2fb91a12611ef981993642101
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
Exports added: SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE, SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/timesheetBookingChanges.ts, lib/canonical/timesheetClarity.ts, lib/canonical/timesheetLateExtras.ts
Done when:
- [ ] Packed hash in iOS equals c76883cffd1e9337938d454c4e77ce15da2ae66b3d8c34dfc0ceda755aee1070
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 24aa6f08713305e65d244ec10f099ccf4a525bb2fb91a12611ef981993642101)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.97.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.97.0

- **A pay change before the counter-signature sends the timesheet back to the person** (§8, owner decision 29 Nov, (b)): `operativeSignedBookings[].amountPence` (new, `signedTimesheetBookingRecord` from lines with `amount`); `signedTimesheetBookingChanges` input `payLoaded` and result `payChangedBookingIds`; `SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE`, `SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE`; `signedTimesheetChangeDetails` passes `payLoaded`. Only between the person's signature and the counter-signature; never counter-signed, exported or self-signed sheets, reviewer-edited bookings, or records written before 1.97.0. Web: the timesheet page passes `payLoaded` and the lines' amounts; storage keeps `amountPence`. No rules change.
- Tests: a rate change effective mid-run sends back only the days from that date; Cancel revision leaves no revision due after an undone ⚙ and a revision due after an undone ✕ (owner 24 Nov, the re-created booking has a new id).
- Script: `scripts/report-timesheet-exportedat-text.mjs` (read only) counts timesheets whose `exportedAt` is stored as text.

## iOS work for 1.97.0

## iOS work for 1.97.0

1. **What the person signs carries pay.** Where iOS builds `operativeSignedBookings` with `signedTimesheetBookingRecord(liveLines, liveBookings)`, pass each live line's `amount` (the collector's line amount, money) in the line dictionaries, so each row gets `amountPence`. Keep `amountPence` when reading and writing the record (Codable model / dictionary), never drop it.
2. **Pass `payLoaded`.** Where the timesheet review / My Timesheet screen calls `signedTimesheetBookingChanges` (and `signedTimesheetChangeDetails`), pass `amount` on the live lines and `payLoaded: true` only once the pay inputs (pay profile, rate history, working hours) have loaded — the same gate as signing. Lists, landing counts and the hub triangle pass nothing (pay not compared).
3. **Show the message.** When `payChangedBookingIds` is not empty and nothing else changed, `message` / `reviewerMessage` are the new pay texts (`SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE`, `SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE`); show them as the existing changed-sheet texts are shown. The line manager cannot counter-sign until the person signs again (`signedTimesheetActions`, unchanged).
4. **Cancel revision (check only).** The rulebook text deletes the draft after the undo even when an undo was refused; iOS keeps the draft and shows the refusal. Say which behaviour iOS should keep (owner question in OWNER_DECISIONS, 29 Nov).

An older iPhone that signs writes no `amountPence`: its signatures never reopen for pay (harmless). `minimumIosBuild` not required.

## New rulebook sections

- 1.97.0 — 2026-11-29

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
