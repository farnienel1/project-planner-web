# iOS follow-on — rulebook 1.103.1

Generated 2026-12-02 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.103.0 → 1.103.1
Packed hash: e96c595ef736a4755a4a7c75a9ab464e2861441137315a0136078b360f52a727
Rulebook sha256: 73679cbd802b04bf9b4e32786da72098db06627335edbce898f7808f1309121a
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
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md
Done when:
- [ ] Packed hash in iOS equals e96c595ef736a4755a4a7c75a9ab464e2861441137315a0136078b360f52a727
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 73679cbd802b04bf9b4e32786da72098db06627335edbce898f7808f1309121a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.103.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.103.1

- **The working-hours check finds sheets with a text end** (§8, wording; follow-up to 1.99.0's known limit): the `timesheetWorkingHoursChangedNotice` Cloud Function reads the organisation's timesheets by a Timestamp `weekEnd`, a text `weekEnd` (an ISO instant or a day key) and `weekEndKey`, each bounded, merged by id; a text day key is read as that day. No rulebook function changes; the packed script changes only in its stamp.

## iOS work for 1.103.1

Only the mirror sync is required for the rulebook. Two web follow-ups (PR "1.103.1 follow-ups") with an iOS side:

- **Pending person in a group edit** (rulebook 1.102.0 `personSignUpPending` / `isBookablePerson`): web has no group-edit flow (the Schedule wizard only creates), so nothing changed on web. iOS does — `Project Planner/Views/ScheduleOperativeView.swift` (`ScheduleEditPrefill.personId(for:in: bookablePeople)`, ~line 609) matches each existing booking's person against `bookablePeople`, which leaves out pending people. Check that a pending person already in the edited group is shown and kept as is (never silently dropped from the edit or re-booked), and is not offered for a new add. Add a test.
- **Export skip reasons** (web `lib/timesheets/exportSkipReasons.ts`): web Export now names why it skipped each sheet — bookings changed (with the person, or with the line manager to counter-sign again), pay changed (same split), late extras waiting, signed price work / expenses changed — using the rulebook messages. iOS Email and export may follow with the same rulebook messages (optional).

## New rulebook sections

- 1.103.1 — 2026-12-02

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
