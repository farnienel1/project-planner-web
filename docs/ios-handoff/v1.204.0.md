# iOS follow-on — rulebook 1.204.0

Generated 2026-12-30 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.203.3 → 1.204.0
Packed hash: eb858a114a3904d5048eabc613ef7bd10ec0e47a1084722ed9f394788a1a3800
Rulebook sha256: 552524fd7ea45129b705781a304c76de2c96fcf8f0e68130ae72521a8e826342
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 47fcb7d6537141375df0f6b4b7a295640f5e99ed592bd852e4a2a9d849f6e005
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: paymentRunHoldingDay
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/paymentRunTimes.samples.ts, lib/canonical/paymentRunTimes.test.ts, lib/canonical/payrunSnapshot.test.ts, lib/canonical/payrunSnapshot.ts, lib/canonical/reportPaymentRuns.test.ts, lib/canonical/timesheetPeriod.ts, lib/canonical/timesheetSignOffReminder.test.ts, lib/canonical/timesheetSignOffReminder.ts, lib/canonical/weeklyReportData.ts, lib/canonical/weeklyReportTimesheets.ts
Done when:
- [ ] Packed hash in iOS equals eb858a114a3904d5048eabc613ef7bd10ec0e47a1084722ed9f394788a1a3800
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 552524fd7ea45129b705781a304c76de2c96fcf8f0e68130ae72521a8e826342)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.204.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.204.0

- **One day, one timesheet, also when the payment runs are changed** (§4.5; owner decision 30 Dec; `selectableTimesheetPaymentRunPeriods`, `timesheetPaymentRunsInRange`, `payRunsOverlapping`). The first run of a new setting began before the change where one of its days was still free, and took days with it that an ended run of the old setting had: half months made weeks on 10 February put 26–31 January on two timesheets, and both could be signed, counter-signed and exported. More days did where somebody had begun the sheet of the run that was going on. Now a run has only the days no stored sheet and no earlier run holds. No stored sheet changes, and none leaves a list; a run nobody has a sheet for may begin later than before, or be two runs around a stored one. A company that never changed its payment runs sees no difference.
- **The run that holds a day** is one function, `paymentRunHoldingDay` (new): the current pay run of My Timesheets, a link that names a first day no list has, "Invoicing period" on the Weekly report, and the payment run of the Payrun Snapshot (`payrunSnapshotPeriods`). Three of them asked the present setting alone, which reaches back over the ended run. My Timesheets waits for the person's stored sheets before it opens the current pay run, where the payment runs were ever changed.
- **Website:** the line at the foot of the menu names the rules the site runs ("Rules 1.204.0 · Project Planner"), as Settings does, in place of a fixed "v1.0.0".
- **A signed sheet of one day counts** (`timesheetSignOffReminderRecipients`, `timesheetSignOffEscalationRecipients`, `weeklyReportTimesheetInputs`). The reminder to line managers passed over a sheet whose first day is its last, and the Weekly report took it for the whole of a longer run with the same first day. The other way round, a sheet saved with its first day as its last (older saves) is that of the run that begins there, now in the Payrun Snapshot too.
- **Deploy:** the Cloud Functions, for the reminder; until then it passes over a sheet of one day, as before. No Firestore rules, Storage rules or index change.
- **Not changed:** the summary under the payment run settings, the warnings' "Invoicing period" and the period the Weekly report opens with are the setting's own run (§4.5). Two sheets both stored on the same days before this version both stay and can both be signed; the Weekly report counts their days once.

## New rulebook sections

- 1.204.0 — 2026-12-30

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
