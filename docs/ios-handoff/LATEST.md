# iOS follow-on — rulebook 1.118.1

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.117.1 → 1.118.1
Packed hash: ecc5b2af3b3743a80af86cc051dad90e7dc6c56a16de47e5d68b4957938747c8
Rulebook sha256: 10ab316aa07990e903d97b1452bca28c59d496de03a76caee26628914cd01fb4
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: ad629aab251419558f91309510a9aae35682ffd5620adac9b43a5f115ac47695
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: dailyOverviewDay, dailyOverviewSettings
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingTimes.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/daily-overview-day-samples.json, lib/canonical/dailyOverview.ts, lib/canonical/dailyOverviewPeople.ts, lib/canonical/index.ts
Done when:
- [ ] Packed hash in iOS equals ecc5b2af3b3743a80af86cc051dad90e7dc6c56a16de47e5d68b4957938747c8
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 10ab316aa07990e903d97b1452bca28c59d496de03a76caee26628914cd01fb4)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.118.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.118.1

- **Review of #548 (1.118.0 was not shipped; a patch, as 1.117.1 was for #538).** No web figure changes. `dailyOverviewSettings` (the day's settings from the organisation document) is packed beside `dailyOverviewDay`, and each `dailyOverviewDays` fixture carries its `settingsInput` and `settingsExpected`. Instant-clock contract fix: `dailyOverviewDay` takes clocks as text, so web `buildDailyOverview` turns a clock stored as an instant into "HH:mm" in the organisation zone before the call (as JSON, the instant became an ISO string read as written, an hour off in summer time) and puts the stored instant back on the rows. Four golden days were added, recorded from 1.117.1: London's clock change (Sunday 29 March 2026) with bookings at 00:00Z on the day and 23:30Z the day before and clocks stored as instants; New York's (Sunday 8 March 2026); and the days either side of a working-hours change scheduled from 24 November 2026. A caller may send only the bookings stored from 00:00 the day before to 24:00 the day after (organisation zone) and the leave covering the day; a test proves the output is the same. The iOS work for 1.118.0 and 1.118.1 is `docs/ios-handoff/p16-daily-overview.md`.

## iOS work for 1.118.1

**1.118.1 completes 1.118.0 (not shipped separately). It adds `dailyOverviewDay` and `dailyOverviewSettings` to the packed script.**

**After the sync, follow `docs/ios-handoff/p16-daily-overview.md`** (in project-planner-web). It is the iOS work for this version:
- add the `CanonicalBusinessEngine.dailyOverviewDay` and `dailyOverviewSettings` wrappers;
- prove them against the `dailyOverviewDays` fixtures in `CrossPlatformContract.json`;
- only then replace and delete the Swift Daily Overview builder in `Project Planner/Views/DailyOverviewView.swift`.

Syncing alone is not the whole job.

## New rulebook sections

- 1.118.1 — 2026-12-08
- 1.118.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
