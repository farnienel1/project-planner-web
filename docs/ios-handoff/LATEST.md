# iOS follow-on — rulebook 1.138.1

Generated 2026-12-22 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.137.0 → 1.138.1
Packed hash: 28d465e212310d1ced0b27b90c92b2ff70989577927c11e88318e61570a4c4b7
Rulebook sha256: b1ff6b9dbe4b64fd970349b2d0fc81124eb3cd739f1e5259781e9046dbc4ef40
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: ebff20134d5c18fc07c1cbecfb9a9a4aae4c5f8e0f435036495e7bc6ef49fe31
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: BOOKING_CANCELLED_NOTICE_TITLE, BOOKING_CANCELLED_NOTICE_TYPE, bookingCancelledNotices, bookingCancelledRecipients
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingCancelledNotice.test.ts, lib/canonical/bookingCancelledNotice.ts, lib/canonical/bookings.ts, lib/canonical/bundleEntry.ts, lib/canonical/createWrites.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/notificationPreferences.ts, lib/canonical/notificationRecipients.ts, lib/canonical/recordsDocuments.ts, lib/canonical/workDocumentReaders.ts
Done when:
- [ ] Packed hash in iOS equals 28d465e212310d1ced0b27b90c92b2ff70989577927c11e88318e61570a4c4b7
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b1ff6b9dbe4b64fd970349b2d0fc81124eb3cd739f1e5259781e9046dbc4ef40)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.138.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.138.1

- **Review of #581 (1.138.0 was not shipped; a patch).** `bookingCancelledRecipients`: an active account whose id is exactly the stored `bookedByUserId` (or an id in `bookedBy`), or a signed-up one in the job's `managerUserIds`, wins over another users document on the same email; each person is told once; apps pass every users document of the organisation, not one per email (web passed the list folded by email, so someone with a leftover admin copy was missed). The name fallback counts inactive people (a shared name tells nobody) and ignores ghosts. Web loads the people, operatives and managers lists a screen had not loaded, after the delete. Rule wording corrected: older web labour bookings may hold an id or an email in `bookedBy`, and manager schedule bookings made before 1.138.0 stored nobody. Input shape and exports unchanged; contract `ruleCalls` added.

## iOS work for 1.138.1

## iOS work (booking cancelled notice, rulebook §13)

A booking is "cancelled" when a live booking is deleted. The rule decides who is told, the words and the row id; Swift only passes inputs and writes the rows.

1. **Type:** add `bookingCancelled = "booking_cancelled"` to the notification type enum (`Models/NotificationModel.swift:12`, beside `bookingCreated`) and route it exactly as `booking_created` (`notificationDestination` gives the same answer).
2. **Toggle:** add the stored key `bookingCancelled` (missing = on) to the notification preferences model. The row itself comes from `visibleNotificationPreferenceKeys` / `notificationPreferenceCopy` ("Booking cancelled"; admins and managers only). It stops the push, never the inbox row.
3. **Who booked it:** pass `bookedByUserId` = the signed-in Auth uid to `bookingCreateDocument` / `managerSiteBookingCreateDocument` (or the older `bookingWriteFields`) on every new labour and manager schedule booking. Add an optional field to `Models/BookingModels.swift` and `ManagerSiteBooking`, read it back, never write it on an edit, and keep the original's on a move between the two collections. The live security rules accept the key.
4. **Write the notice:** capture the booking and its job BEFORE deleting; once the server has confirmed the delete call `CanonicalBusinessEngine.bookingCancelledNotices({ booking, job, actor, roster, operatives, managers, todayDayKey, alreadyNotifiedUserIds })` and write each row with `notificationCreateDocument` at the row's `id` (created once; an existing row is left alone). `actor` is the signed-in roster person; `todayDayKey` is today in the organisation zone. Best effort: it never holds up or fails the delete. `roster` is EVERY users document of the organisation (not one per email); `operatives` rows carry `id`, `email`, `linkedUserId`, names and `isActive`; load a list the screen does not hold after the delete, and pass it empty if that fails. `stored` is the second argument of `notificationCreateDocument` (`missing` / `exists` / `unreadable`).

   | Delete | Where (iOS) | Notice |
   |---|---|---|
   | Labour booking, any screen (job week, My Schedule, Warnings) | `Core/BookingStore.swift` `deleteBooking` / `deleteBookingReportingRefusal` → `FirebaseBackend.deleteBooking` | yes |
   | Manager schedule booking | `Core/ManagerScheduleStore.swift` `deleteBooking` → `FirebaseBackend.deleteManagerSiteBooking` | yes |
   | Replace | the `bookingReplaceWrites` commit in `FirebaseBackend.swift` | yes, each replaced booking |
   | Timesheet review ✕ (whole booking) | `Core/FirebaseBackend+TimesheetReviewBooking.swift` `deleteTimesheetReviewBooking` | yes |
   | Overtime Return, and a direct overtime delete | `Core/FirebaseBackend+Overtime.swift` | yes, with `alreadyNotifiedUserIds` = the person whose request was returned / everyone "Hours changed" went to |
   | A person or a job deleted (`removeFutureBookingsOfDeletedJob`) | `FirebaseBackend.swift` | no |
   | Reviewer's undo, a move between collections, subcontractor bookings, clean-ups | — | no |

5. **Offline:** nothing is written when the delete is queued. When the replay is applied (`offlineDeleteReplayDecision` → `apply`; an offline Replace → `apply`) write the notice then, from the live booking read in that transaction. `alreadyGone`, `refusePermission`, `refuseChanged`, `dropLocal` and `createOnly` write nothing. Undo before sync writes nothing.
6. **Tests:** the new `ruleCalls` in `CrossPlatformContract.json` (`bookingCancelledNotices`, and the two create documents with `bookedByUserId`), a saved preferences document without the key reading as on, and one replay test (applied → rows; refused → none).

## New rulebook sections

- 1.138.1 — 2026-12-22
- 1.138.0 — 2026-12-22

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
