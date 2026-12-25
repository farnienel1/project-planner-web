# iOS follow-on — rulebook 1.180.0

Generated 2026-12-25 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.179.0 → 1.180.0
Packed hash: 193b265530549acf0a7569d01ebe0cd0c303ada237ec0ba11f90cb182316bf05
Rulebook sha256: 57af38aab37f5cbc0ffbab2dd456ae3553752267c104fb2580737412eed518d7
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: c0b93459f0bd8de7051738ea128725ee681b1ecc1bbc92e714ca4bc1e367e2fb
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ownTimesheetManagerBookings
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/index.ts, lib/canonical/ownTimesheetManagerBookings.test.ts, lib/canonical/ownTimesheetManagerBookings.ts, lib/canonical/readsAndSettings.samples.ts, lib/canonical/staffAccess.ts
Done when:
- [ ] Packed hash in iOS equals 193b265530549acf0a7569d01ebe0cd0c303ada237ec0ba11f90cb182316bf05
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 57af38aab37f5cbc0ffbab2dd456ae3553752267c104fb2580737412eed518d7)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.180.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.180.0

Two faults the owner decided on 24 Dec. No screen, button or step changes.
- **Fixed. The days booked while somebody was a manager are on the timesheet they sign after they became an operative** (§8, §10, §16, §17, fault 94): new `ownTimesheetManagerBookings`; `bookingQueryPlan` takes `ownManagerBookingIds`; the security rules let a person read their own manager site bookings and nobody else's. My Schedule, "Up next" on Home and their Overtime page show those days too. Before, only their line manager saw them, and a sheet signed with such a day asked the person to sign it again.
- A timesheet signed before this version keeps its days and its amount, and changes only when the person signs it again. A day on another signed or exported timesheet of theirs is not added. Nothing changes for somebody who was never a manager, or in what line managers and admins see, sign off, export and invoice.
- **Fixed. The server takes a change to a job's deadlines from the people who have the button only** (§16, fault 17).
- Rules: `payProfiles` create and update are one rule with the same conditions, to stay inside the size limit. Published rules 156,521 bytes and static compile cost 219,723; this version 155,804 and 218,212.
- **Deploy:** Firestore rules, by the Firebase rules deploy workflow, after the merge. The website may go first: until then a refused read of these bookings counts as none, as before. iPhone and Android: only once the rules are published. No Storage rules, index or function. No minimumIosBuild change.

## iOS work for 1.180.0

The days booked while somebody was a manager, on the timesheet they sign after they became an operative (fault 94), and who may change a job's deadlines (fault 17). No screen, button, step or way in changes.

**Take points 2 to 5 only once the Firestore rules of 1.180.0 are published.** With the old rules the new manager bookings query is refused, which the phones read as a failed load. The sync alone (point 1) is safe at any time: it changes no query and no figure.

1. `scripts/sync-rulebook-from-web.sh`.
2. **The query** (§17): `bookingQueryPlan` in `Core/Rulebook+JobAccess.swift` also takes `ownManagerBookingIds`. Give it for the signed-in person, the ids of `ownReadIdsForAccount` with the email left empty and no `operatives` rows; an empty list is enough to ask for their account id. The answer then holds queries on `managerSiteBookings` with the field `userId`; `bookingReadSources` (`Core/FirebaseBackend+ReadPlans.swift`) reads `field` and must not expect `operativeId`. Without the option the answer is as before.
3. **The timesheet, in the same build as point 2** (§8): the person's own timesheet page (`Views/InvoicingView.swift`) gives `Core/TimesheetPayrollCollector.swift` the manager site bookings that `ownTimesheetManagerBookings({ personId, sheet, change, otherSheets, managerSiteBookings })` answers, only when the person does not read every booking (`readsEveryBooking`) and is on their own sheet.
   - `sheet`: the timesheet they have open, with `operativeSignedAt`, `managerSignedAt`, `exportedAt` (or the names with `Ms`), `operativeSignedBookings`, `reviewerBookingEdits` and `weeklyReportOverride`; null when none is stored.
   - `change`: the answer of `signedTimesheetChangeForPeriod`, worked out first from every booking, never from the shorter list.
   - `otherSheets`: the person's other stored timesheets, whatever the pay run (`settings` where `userId` is their account), without the open one and its other versions (`parseTimesheetRevisionDocId`). null when they could not be read. Read them only when the pay run holds a manager site booking, and let Sign wait until they are read or have failed.
   - The lines on the screen, the totals, `operativeSignedBookings` at signing and the invoice are made from that list. The check for changes stays on every booking.
   - A line manager's or an admin's page, the sign-off, the export and the Weekly report do not use it.
4. **Overtime** (§25, `Core/FirebaseBackend+Overtime.swift`): the page of somebody at operative level also listens to their `managerSiteBookings`; a refused read counts as none, never an error.
5. My Schedule shows these days by itself once point 2 is in.
6. **Deadlines** (§16): nothing to do. `canManageDeadlines()` is already the only way in, and the server now refuses the same people.

Work prepared for bookings on a person's second record (`otherRecordIds`, the `secondRecord…` functions) is not in this version: leave it out. It waits for the owner.

`minimumIosBuild` not needed: an older build keeps leaving these days off for the person themselves, as today, and nothing is refused mid-save.

For Android, the same rules, also only once the rules are published:

- `OrganizationData.kt`: give `bookingQueryPlan` `ownManagerBookingIds` as in point 2 (`ReadPlanRules.kt` passes it on). `ownBookingIds` stays as it is.
- The person's own timesheet (`OwnTimesheetLabour.kt`, `OwnTimesheetSaver.kt`): `managerSiteBookings` is the answer of `ownTimesheetManagerBookings`, as in point 3, in the same build. The check for changes stays on every booking.
- Overtime: as in point 4.
- `DeadlineRulesEmulatorTest.kt`: the server now refuses an operative's deadline write; the note and the test can say so.

## New rulebook sections

- 1.180.0 — 2026-12-25

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
