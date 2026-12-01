# iOS follow-on — rulebook 1.99.0

Generated 2026-12-01 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.98.0 → 1.99.0
Packed hash: 754748797fa95eb2ddd72fd067ef4a138762760980fe83f7ba464e1096de5238
Rulebook sha256: ed5c3567d699c4ae85f7588624ce70a1304429d1954f054e32dbe585032d1717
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
Exports added: TIMESHEET_PAY_CHANGE_MARKER_FIELD, payrollTimePolicyChangedFrom, signedTimesheetChangesWithPayMarker, timesheetPayChangeMarker, timesheetPayChangeMarkerFields, timesheetWorkingHoursChangeNotice
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/payrollPolicySchedule.ts, lib/canonical/timesheetBookingChanges.ts, lib/canonical/timesheetBookingNotice.ts, lib/canonical/timesheetEntryReviews.ts, lib/canonical/userTimesheetQueue.test.ts, lib/canonical/userTimesheetQueue.ts, lib/canonical/timesheetPayChangeMarker.ts
Done when:
- [ ] Packed hash in iOS equals 754748797fa95eb2ddd72fd067ef4a138762760980fe83f7ba464e1096de5238
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 ed5c3567d699c4ae85f7588624ce70a1304429d1954f054e32dbe585032d1717)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.99.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.99.0

- **The server's pay-change marker** (§8, §16, owner decision 1 Dec, A): new `lib/canonical/timesheetPayChangeMarker.ts` — `TIMESHEET_PAY_CHANGE_MARKER_FIELD` (`payChangeMarker`), `timesheetPayChangeMarker`, `timesheetPayChangeMarkerFields`, type `TimesheetPayChangeMarker`; new `signedTimesheetChangesWithPayMarker`. `signedTimesheetBookingChanges` and `userTimesheetQueue` read a current marker as a pay change (`payChangeMarked`, `payChangeMarkerDayKeys` on the result; `SignedTimesheetSheet.payChangeMarker`), so lists, counts, the triangle and Export see it with no rate loading. **Reverses "the changed state is derived, never written" for this server-written marker only.** `timesheetChangedFields` ignores the field and `timesheetOwnerWriteFields` drops it. The `timesheetPayRateChangedNotice` Cloud Function now writes the marker (a transaction) before its rows.
- **Working-hours changes notify and mark** (§8, §13, decision B): new `payrollTimePolicyChangedFrom`, `timesheetWorkingHoursChangeNotice` (reason `no-bookings` added to the decision type); new Cloud Function `timesheetWorkingHoursChangedNotice` (organisation document update; bounded reads, logged caps).
- **Security rules** (§16): no app writes `payChangeMarker` on a timesheet; redundant parentheses removed around `orgAdminEither(orgId) || isPlatformOwner()` (no allow / deny change). New emulator suite `tests/timesheetPayChangeMarker.rules.test.ts`.
- Web: the draft reads the marker (`TimesheetDraft.payChangeMarker`, read only); the list path with no bookings loaded (`periodBookingChanges`) folds it.

## iOS work for 1.99.0

## iOS work for 1.99.0 (owner decisions 1 Dec, A and B)

1. **Read the server's pay marker on every list — no rate loading.** The server now writes `payChangeMarker` on a signed, not-exported timesheet when a rate or working-hours change alters its pay. The iOS timesheet draft / stored-sheet dictionary must keep the `payChangeMarker` map exactly as stored (read only) and pass it in the sheet dictionary to the rulebook:
   - `signedTimesheetBookingChanges` already folds a current marker in (whatever `liveLoaded` says) — no new call where iOS already uses it (opened sheet, recent runs on the landing cards and lists, the hub / menu triangle).
   - The Awaiting sign-off / Signed off lists and landing counts (`userTimesheetQueue`) must pass each sheet's stored `data` (with `payChangeMarker`) as they do for late extras; the rule folds the marker in (`signedTimesheetChangesWithPayMarker`). Where iOS builds a list change itself with `timesheetChangesWithLateExtras(nil, …)` (an old run with no bookings loaded), wrap it with `signedTimesheetChangesWithPayMarker(change, sheet, { selfSigned })`.
   - Export (Email and export) must re-check each sheet with the stored marker before it stamps: `signedTimesheetActions(change).mayExport` is false for a marked sheet; skip it and name it, as for a booking change.
   - The triangle on the My Timesheets entry / row and the line manager's "counter-sign again" state follow `waitingFor` (person before the counter-signature, line manager after); the pay messages are the 1.97.0 / 1.98.0 constants.
2. **Never write the marker.** iOS saves are partial updates of the fields that changed (`timesheetChangedFields` now ignores `payChangeMarker`; `timesheetOwnerWriteFields` drops it). Check no iOS save rewrites the whole sheet (a set without merge would remove it, and the rules now refuse any app write that touches `payChangeMarker`).
3. **Notices.** Working-hours changes now send the same rows as rate changes (`timesheet_bookings_changed` to the person, `timesheet_pending_manager_signoff` to the line managers / admins); nothing new to route.

`minimumIosBuild`: recommended before the functions deploy — an older iPhone ignores the marker, so a marked sheet still looks signed off there and its line manager can export it at the old figures (web refuses).

## New rulebook sections

- 1.99.0 — 2026-12-01

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
