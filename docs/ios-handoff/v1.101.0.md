# iOS follow-on — rulebook 1.101.0

Generated 2026-12-02 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.100.0 → 1.101.0
Packed hash: 272da77a8d86f3253f5c81ec0acb0e735869fd9e0db0a0358930c809d6bc6d72
Rulebook sha256: e5435658768fef950a152ef866e7e02b0653e18971474ddfd21d0430a02fa1f0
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
Exports added: OPERATIVE_ROW_DUPLICATE_MESSAGE, bookingPersonIdForEdit, bookingPersonIdForWrite, duplicateOperativeRows, operativeRowAccount, operativeRowDuplicateOf
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPersonId.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/operativeRowRelink.ts
Done when:
- [ ] Packed hash in iOS equals 272da77a8d86f3253f5c81ec0acb0e735869fd9e0db0a0358930c809d6bc6d72
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e5435658768fef950a152ef866e7e02b0653e18971474ddfd21d0430a02fa1f0)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.101.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.101.0

- **Bookings filed under the login account** (§11, owner decision 2 Dec): new `operativeRowAccount` (the one row → account rule, now also used by `operativeRowBookingRelink`, same decisions), `bookingPersonIdForWrite`, `bookingPersonIdForEdit`. Web files every new labour booking through them (the booking store's create, Replace and Daily Overview move; an edit keeps the stored id unless the person changed). Figures unchanged (test over schedule, clashes, unbooked labour, leave cover, overtime, the weekly report and signed timesheets).
- **One Operatives row per person**: new `operativeRowDuplicateOf`, `OPERATIVE_ROW_DUPLICATE_MESSAGE`; web refuses a duplicate row in the operatives store's save. Data health: `duplicateOperativeRows` ("People with more than one Operatives row").
- **Review of #485 (same version):** `operativeRowAccount` takes `{ requireEmailJoin }`; filing a booking (`bookingPersonIdForWrite`) and the relink decision (`operativeRowBookingRelink`) use the account only when the users-document email join agrees (a link-only row with another email, or a stale claim, keeps the row id / `conflict`; the relink script moves fewer bookings, never more); duplicate detection still follows the link. Web: the Schedule wizard's "already booked" check matches every id the person goes by (`isExactDuplicateBooking` with the roster, `samePersonBookingIds`), so re-running it never writes a second booking now stored under the account; the duplicate-row check in the operatives store fails open on an unexpected error; the Data health card names each row (name, email) and links to its edit page. Rule text: the limits of filing (loaded rows and roster only) and the claim / users-document difference.

## iOS work for 1.101.0

# iOS notes for 1.101.0 (owner decision 2 Dec)

Bookings for a person who has a login must be filed under their login account id, never one of their Operatives row
ids; and nobody gets a second Operatives row. Call the packed rulebook through `CanonicalBusinessEngine`; keep no
Swift copy.

## Booking writes → `bookingPersonIdForWrite` / `bookingPersonIdForEdit`

Context for both: `{ organizationId, operatives: [{ id, data }], users: [{ id, data }], matchUsersByEmail: true }` from
`OperativeStore` rows (with `linkedUserId` / `userId` / `uid`, `email`, `isActive`) and the organisation's users
documents (`organizationId`, `email`, `ghost`, `passwordSet`, names).

- `Core/BookingStore.swift` — `addBooking`, `addBookingReplacing` (both overloads), `addBookings` /
  `addBookingsReturningResults`, `addBookingsReportingProblem`: set `operativeId = bookingPersonIdForWrite(candidateId:
  operativeId)` once, at the store, before the payload is built (one place covers every screen).
- `Core/BookingStore.swift` — `updateBooking` / `updateBookingReturningResult` / `updateBookingReportingProblem`: when
  the edit carries a person, `operativeId = bookingPersonIdForEdit(storedId:, requestedId:)` (the stored id is kept
  unless the person changed — never rewrite an existing booking's person id).
- `Core/Offline/BookingWritePatch.swift` and `Core/OfflineSyncCoordinator.swift`: the queued create already carries the
  resolved id (resolved at the store); a replayed edit must not resolve again.
- Screens that call the store (no change needed once the store resolves; listed to check): `Views/BookLabourFlowView.swift`
  (`saveOperativeProjectSlot`, `saveOperativeBooking`), `Views/DailyOverviewView.swift` (`saveOperativeBookingEdit`,
  the move into labour), `Views/ProjectDetailView.swift` / Scheduling wizard and Select Operatives, Quick Add,
  `Views/MyScheduleView.swift`.
- Not changed: the reviewer's undo re-create keeps the id the booking was deleted with; manager site bookings
  (`userId`) and subcontractor bookings are not affected.

## Operatives rows → `operativeRowDuplicateOf`

- `Core/OperativeStore.swift` `addOperative(…)` and `FirebaseBackend.saveOperative(_:organizationId:mode:previous:)`
  (create mode, and an edit that changes the email): call `operativeRowDuplicateOf({ …context, draft: { id, email } })`
  first; when it returns a row, refuse with `OPERATIVE_ROW_DUPLICATE_MESSAGE` and name the existing record.
  An edit that keeps its email (reactivate, rename, pay) and a row with no email (ghost) are never refused.
- `Views/SubcontractorsView.swift` `saveOperative()` — check whether it writes an `operatives` row; if so, the same.

## Data health

iOS has no Data health screen; web lists `duplicateOperativeRows`.

## Review of #485 (same version)

- `bookingPersonIdForWrite` now files under the account only when the users-document email join agrees (a link-only
  row keeps its row id). Nothing to change in Swift: call the packed function as above.
- iOS "already booked" checks in the Scheduling wizard / Select Operatives and Quick Add must match an existing booking
  under every id the person goes by (`bookingIdsForPerson` / `personIdSet`), not the one id the screen picked — new
  bookings are now stored under the account while pickers still pass the row id. Check each duplicate check and fix
  any that compares one id.
- The Operatives duplicate-row check must fail open (log, then save) if the context cannot be built.

## New rulebook sections

- 1.101.0 — 2026-12-02

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
