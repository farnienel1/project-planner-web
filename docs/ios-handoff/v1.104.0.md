# iOS follow-on — rulebook 1.104.0

Generated 2026-12-04 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.103.1 → 1.104.0
Packed hash: 5e427ce63985d9d311bc6beca82fdec5459ccdcd199dc2695a6058a10e9122bc
Rulebook sha256: 80f56a72b8540d143278ef62f3a87a21c6ea6aa565a781b6079ecc793654490c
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
Exports added: personEmailSet
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingLeaveConflicts.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/notificationRecipients.ts, lib/canonical/personIds.ts
Done when:
- [ ] Packed hash in iOS equals 5e427ce63985d9d311bc6beca82fdec5459ccdcd199dc2695a6058a10e9122bc
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 80f56a72b8540d143278ef62f3a87a21c6ea6aa565a781b6079ecc793654490c)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.104.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.104.0

- **Booking leave check matches leave stored under the person's email** (§5, owner 4 Dec: fix all leftovers). `bookingLeaveConflicts` also matches a record whose `userId` (or `operativeId`) is an email the person goes by — the person's own email and the email of every roster row that is them — trimmed and without case, the way `leaveRecordsForAccount` (§10) already reads leave older iOS builds stored under the account's email. New `personEmailSet(person, roster)` (`personIds.ts`; `personIdSet` and it share one roster walk). Web callers already pass the person's email and the roster (`leaveConflictsForBooking`). Guardrail 3: more purple leave rows can appear in booking flows (My Schedule self-booking, Book labour, the Schedule wizard, Daily Overview sheet, scheduling week, Schedule) — never fewer.

## iOS work for 1.104.0

Mirror sync, then check every Swift caller of `bookingLeaveConflicts` (through `CanonicalBusinessEngine`) passes what the new email match needs:

- Each person's `email` (or a `roster` with the people's emails, `formerUserIds` and `sameEmailUserIds`). With neither, leave stored under the account email (older iOS builds) still will not show as a purple row.
- Places to check: Select Operatives / Scheduling wizard (`ScheduleOperativeView.swift`, `SelectOperativesView.swift`), Quick Add, Book labour, My Schedule self-booking, and the booking edit sheets that list leave conflicts.
- Add a test: a person whose leave record has `userId` = their email (another letter case) gets the leave conflict row; a stranger's email does not.

Guardrail 3: more leave rows can appear in iOS booking flows, never fewer. No Firebase field changes.

## New rulebook sections

- 1.104.0 — 2026-12-04

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
