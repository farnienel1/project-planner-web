# iOS follow-on — rulebook 1.118.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.117.1 → 1.118.0
Packed hash: b934093af55b0997dfc88d9a892df3eb12f905d5248ffe91e6295fc05f55ee9b
Rulebook sha256: 03db85c789c8c6282db00919219885275cd31930d591bf9bba29333bf6e5fd19
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: ab82d2628162f3c714d9686c744db8f0ea4a1fbbcd89486ae334fcd18ccd1599
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: dailyOverviewDay
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingTimes.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/daily-overview-day-samples.json, lib/canonical/dailyOverview.ts, lib/canonical/dailyOverviewPeople.ts, lib/canonical/index.ts
Done when:
- [ ] Packed hash in iOS equals b934093af55b0997dfc88d9a892df3eb12f905d5248ffe91e6295fc05f55ee9b
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 03db85c789c8c6282db00919219885275cd31930d591bf9bba29333bf6e5fd19)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.118.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.118.0

- **Daily Overview has one builder, `dailyOverviewDay`** (§6; P16 from the Android chat, owner instruction 8 Dec: a move, not a rewrite). The web builder (`lib/daily-overview/buildDailyOverview.ts`) moved into `lib/canonical/dailyOverview.ts` with plain JSON in and out (day keys, ISO-8601 instants, the organisation zone; rows name documents by id; every text made), so web, iOS and Android run the same code. Its helpers moved unchanged into `lib/canonical/dailyOverviewPeople.ts` (`findUserByAnyId`, `rosterDisplayName`, `overviewPersonName`, `overviewHolidayName`, `labourPersonFromUser`, `labourRosterOperative`, `warningScopeRoster`, `orgDailyOverviewScope`, `bookingRowUserResolver`, `leavePeopleFrom`, `leaveCoverageRowsForDays`, `managerSiteBookingDisplayTitle`, `holidayRecordDayKeys`, `holidayRecordLabourInput`, the subcontractor booking-people helpers) and `lib/canonical/bookingTimes.ts` (`bookingPayrollHours`, `bookingTimesText` / `bookingTimesParts`, `formatOverviewHours`, `bookingClockMinutes`, the shift words), plus `dailyOverviewSettings`; the old web paths re-export them or wrap them with the open organisation's zone. Web shows exactly what it showed: fifteen golden days recorded from 1.117.1 (admin, manager, operative and no viewer; overtime at two rates; half-day leave cover; a weekend with coverage on and off; a bank holiday inside multi-day leave; a deleted person; subcontractor bookings; office, WFH, site survey and custom places; an organisation in America/New_York) pass unchanged, and are in `cross-platform-contract.json` as `dailyOverviewDays` (plain input, expected output) for iOS and Android. One export is added to the packed script (`dailyOverviewDay`). No stored field, Firestore or Storage rule changes; no Firebase deploy; no `minimumIosBuild` (iOS keeps its own copy until its output matches the fixtures, then deletes it).

## New rulebook sections

- 1.118.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
