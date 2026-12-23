# iOS follow-on — rulebook 1.148.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.147.0 → 1.148.0
Packed hash: b310e3932c3c853b8c9c55671d5d3f52f67bbba128443acf38c23449d6ff81fe
Rulebook sha256: 6e20853e841cd3c197c8e1d26384f2ad902cdc1e6a8da3175df9c4afc8eeeb43
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 34ac8826a94b4882697c7da60d32c448eb6a0d716de0ee2581f2b3c9390fae8b
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: deadlineCreatedAt, leaveCoverageRowsForDays, leavePeopleFrom, managerSiteBookingDisplayTitle, scopedDeadlines
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/dailyOverviewPeople.ts, lib/canonical/deadlineScope.ts, lib/canonical/index.ts, lib/canonical/leaveRowsAndDeadlines.samples.ts, lib/canonical/leaveRowsAndDeadlines.test.ts
Done when:
- [ ] Packed hash in iOS equals b310e3932c3c853b8c9c55671d5d3f52f67bbba128443acf38c23449d6ff81fe
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 6e20853e841cd3c197c8e1d26384f2ad902cdc1e6a8da3175df9c4afc8eeeb43)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.148.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.148.0

- **Annual leave rows for every app** (§5; Android P166). Packed: `leaveCoverageRowsForDays`, `leavePeopleFrom`, `managerSiteBookingDisplayTitle` (in the rulebook since 1.118.0, now callable by the phones). `managerSiteBookingDisplayTitle` takes the jobs as a plain list or an id → title object as well as web's Map. `leavePeopleFrom` no longer depends on the order of the alias object's fields and reads a missing Operatives name as blank. No row, count or word changes on web. Owner decision 23 Dec: a leave clash reads the job, then the time, on every app (the iPhone changes).
- **An operative's deadlines** (§23; Android P21, P26 item 37). New `lib/canonical/deadlineScope.ts`: `scopedDeadlines`, `deadlineCreatedAt`, moved from web `lib/deadlines/logic.ts` (web's own copies deleted). Reuses `permissionLevelOf`, `personIdSet`, `normalizeDocumentId`, `documentInstantMs`. Nobody sees a different list.

## iOS work for 1.148.0

# iPhone work

1. **Annual leave warnings** — `Project Planner/Core/WarningsComputation.swift` `leaveRows` (about 1378–1565): replace the hand-built people (1401–1450) and booking lists (1453–1475) with one call, `leaveCoverageRowsForDays`. Pass users, operatives, `userIdAliases` from `rosterPeople`, the jobs `[{ id, jobNumber, siteName }]`, bookings with their organisation-zone `dayKey`, manager site bookings, leave as `labourHolidayInput`, `includeWeekends`, the excluded ids, the working-hours state, the day range, the zone and the bank holidays. Keep the scope filter afterwards (`isWarningRowInScope`).
   - Visible change, owner decision 23 Dec (A-Q1): a clash reads "C123 Station Rd 07:30–16:00" instead of "07:30–16:00 07:30–16:00". The label comes from `Models/ManagerScheduleInterval.swift:65` `scheduleLabel`, used at 1462 and 1474.
   - No change (A-Q2, one-person rule): the iPhone already folds two logins on one email into one person (`foldRosterBySameEmail`). Pass those folded people and their `userIdAliases`.
2. **Deadlines** — `Project Planner/Views/DLModels.swift:649-655` `scopedItems` → `scopedDeadlines({ deadlines, viewer, roster })`. `Views/ProjectDeadlinesView.swift:34` `canManage` stays for the buttons; `restrictToAssigneeUserId` (127, 189, 201) is no longer needed for the list. No visible change.
3. **Created date** — `DLModels.swift:299-302` `createdAt` → `deadlineCreatedAt(history)` (ISO-8601 UTC text, `history` entries `{ type, atMs }`). The iPhone takes the last "created" line, web the first; no app writes two, so no visible change.
4. Contract fixtures: `ruleCalls` gain the five functions above.

`minimumIosBuild` not needed.

# Android (unblocked)

- Warnings and the real Home count: `WarningsData.kt` (:152, :189), `HomeOverviewData.kt`, `WarningRowsRules.kt` → `leaveCoverageRowsForDays`. `leavePeopleFrom` does **not** join two logins on one email itself: pass `users` = `rosterPeople(users).people` and its `userIdAliases` (`HomeOverviewData.kt:158` folds already; no fold was found in `WarningsData.kt`). Without it a person can show a false "Half-day unbooked". Send every list (`users`, `operatives`, `projects`, `bookings`, `managerSiteBookings`, `leave`), empty when there are none, and job ids exactly as stored. Each booking needs `dayKey` (packed `dayKeyInOrganizationZone`); leave is `parseHolidayDocument` then packed `labourHolidayInput`.
- Operatives' deadlines: `DeadlinesData.kt` → `scopedDeadlines`; pass `deadlineCreatedAt(history)` to `deadlineDisplay` as `createdAt`.

## New rulebook sections

- 1.148.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
