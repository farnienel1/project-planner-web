# iOS follow-on — rulebook 1.127.0

Generated 2026-12-17 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.126.0 → 1.127.0
Packed hash: a4021e8dce657a4623cb90ff1e4ecbdd5af40c58125a9d8e30132cc66971724e
Rulebook sha256: 2a280abd0ba3171d5ceb86862bce4418de743cc51f4a292f4335b44bc8d0f81d
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 681ef9c6e67c1c0cd650afe4a2e08f94307d5ad8a7712c4f8c178c5019377df7
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: BOOKING_PERSON_HOURS_VARY_TEXT, BOOKING_WHEEL_FALLBACK, MATERIAL_CATALOGUE_IMPORT_EMPTY_MESSAGE, MATERIAL_CATALOGUE_IMPORT_NOT_LOADED_MESSAGE, bookingOnSiteHours, bookingPersonHoursText, bookingWheelTimes, homeUpNextBookerName, materialCatalogueImportPlan, materialIdentityKey, personDayHours, preferBookableAccount, scheduleEmptyDayLabel, scheduleQuickAddTarget
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/homeCards.ts, lib/canonical/index.ts, lib/canonical/materialCatalogueCsv.ts, lib/canonical/materialCatalogueImport.ts, lib/canonical/operationsDocuments.ts, lib/canonical/scheduleQuickAdd.ts
Done when:
- [ ] Packed hash in iOS equals a4021e8dce657a4623cb90ff1e4ecbdd5af40c58125a9d8e30132cc66971724e
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 2a280abd0ba3171d5ceb86862bce4418de743cc51f4a292f4335b44bc8d0f81d)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.127.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.127.0

- **Quick add on a job's week grid** (§21, P201–P203): `scheduleQuickAddTarget`, `personDayHours`, `scheduleEmptyDayLabel`, `preferBookableAccount` (moved from web). Web decided from the booking on the row, so a manager's row could book either way; both apps now book as the Schedule booking wizard does.
- **Booking wizard** (§37, P210–P212): `bookingPersonHoursText`, `bookingOnSiteHours`, `bookingWheelTimes`.
- **Up next** (§23, P213): `homeUpNextBookerName`.
- **Catalogue upload** (§28, P83): `materialCatalogueImportPlan`, `materialIdentityKey`. Web no longer removes a material whose row could not be read or that shares its name and product code with another, or writes anything when the stored catalogue could not be read.

## iOS work for 1.127.0

Checked against iOS 9ca3b11. Do the hand-offs from 1.123.0 to 1.126.0 first. Each row: the new export → the Swift it replaces.

| Export | Replace in iOS |
|---|---|
| `scheduleQuickAddTarget` | `ScheduleWeekGrid.saveTarget`, `savesAsOperativeBooking`, `saveOperativeId`, `saveUserId`, `bookable` (`Core/ScheduleWeekGrid.swift` ~181, ~364–405); `commitQuickAdd` in `Views/ProjectDetailView.swift` ~1773 writes to `collection` under `personId`; `showsNotes` (~308) is `showNotes`. Pass `people` = one `schedulablePeople` call for the grid |
| `preferBookableAccount` | `BookablePeople.preferBookableAccount` (`Core/Rulebook+BookablePeople.swift` ~110) |
| `personDayHours` | `ScheduleWeekGrid.paidHours` and `coverageRows`, the three `breakdownLine`s in `Views/ScheduleQuickAddSheet.swift` ~247; `existingPaidHoursForOperative`, `existingCoverageRowsForOperative` and the Breakdown card in `Views/BookLabourFlowView.swift` ~1365, ~1598. Pass labour **and** manager bookings |
| `scheduleEmptyDayLabel` | the `.empty` case of `accessibilityText` in `Views/ProjectSchedulingV2Support.swift` ~167, with its person and date |
| `bookingPersonHoursText` | `operativeHoursSubtitle` and `operativeLineForChoice` in `Views/ScheduleOperativeView.swift` ~746–782 |
| `bookingOnSiteHours` | `onSiteHours` in `Views/BookingHoursEditSheet.swift` ~889 (`allowOvernight: allowsOvernight`; hide the line when nil), and ~1184 in `ScheduleOperativeView.swift` |
| `bookingWheelTimes` | `BookingHMTimePickerSupport.clampToQuarterHour` and every caller in `BookingHoursEditSheet.swift` (~742–749, ~1319–1336). On Save send the stored time when `startMoved` / `endMoved` and that wheel was not touched |
| `homeUpNextBookerName` | `displayName(forUserId:users:)` in `Views/HomeUpNextSupport.swift` |
| `materialCatalogueImportPlan`, `materialIdentityKey` | `makeImportPlan`, `hasCatalogueFieldChanges`, `duplicateKey` in `Core/MaterialCatalogStore.swift` ~211–400. Read the whole catalogue from the server first, pass `newIds` (one per row) and `unreadRows`, then write `write` and delete `remove`. Both buttons use it |

What people will notice on the iPhone: a manager who is also on the Operatives list is booked as labour from the grid; a time such as 07:20 opens on 07:15, not 08:00; the wizard says "07:30–16:00" where it said "Standard · 07:30–16:00"; "Existing booked" in Book labour includes manager bookings; "Replace entire catalogue" keeps the id of a renamed material that has its Catalogue ID; nothing is removed when a row could not be read.

Also seen: `Views/MaterialsCatalogueFlow.swift` ~1078 says "Max 5MB · 5,000 items"; the rule is 2 MB and 10,000 (`MATERIAL_CATALOGUE_CSV_MAX_BYTES`, `MATERIAL_CATALOGUE_CSV_MAX_ROWS`).

## New rulebook sections

- 1.127.0 — 2026-12-17

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
