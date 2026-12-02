# iOS follow-on — rulebook 1.103.0

Generated 2026-12-02 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.102.0 → 1.103.0
Packed hash: 795d38958c332807e37a09f8d5b28df3e0c7818f5417a89b182d29fc8ed87698
Rulebook sha256: 7a69e1d3a34fcd5af2c94bb14f4d0cab7a98e1e737e33b95303851b7d6d962d3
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
Exports added: timesheetPayChangeKeepsSignedFigures
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/payrunSnapshot.ts, lib/canonical/timesheetBookingChanges.ts, lib/canonical/timesheetClarity.ts, lib/canonical/weeklyReportPay.ts
Done when:
- [ ] Packed hash in iOS equals 795d38958c332807e37a09f8d5b28df3e0c7818f5417a89b182d29fc8ed87698
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 7a69e1d3a34fcd5af2c94bb14f4d0cab7a98e1e737e33b95303851b7d6d962d3)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.103.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.103.0

- **A pay change waiting for the line manager keeps the last signed figures in reports** (§7, owner decision 2 Dec, (d) = yes): new `timesheetPayChangeKeepsSignedFigures` (reopened, not exported, waiting for the line manager, `timesheetChangeIsPayOnly`) and type `TimesheetReportChange`; `signedTimesheetChangeForReports` returns such a change with `bookingsChanged: false` (the weekly report feed keeps the signed week; `weeklyReportPayRows` and `payrunSnapshotRows` read the signed state), and `timesheetReportKeepsSignedFigures` / `timesheetReportWaiting` label it "Awaiting line manager approval — showing last signed figures" (Payrun Snapshot cell "Awaiting line manager approval"). The late-extras convention (1.54.0, 1.77.0 point 6). A pay change waiting for the person, and one combined with a booking change, are unchanged. `timesheetChangeIsPayOnly` moves to `timesheetBookingChanges.ts` (still exported from `timesheetClarity.ts`). `WeeklyReportPaySheet.change` and `PayrunSnapshotSheet.bookingsChange` take the booking-change ids and pay signals; web passes them (`reportChangeFields`). No figure in a report changes until the line manager signs off again.

## New rulebook sections

- 1.103.0 — 2026-12-02

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
