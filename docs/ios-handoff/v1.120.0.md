# iOS follow-on — rulebook 1.120.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.118.1 → 1.120.0
Packed hash: 2d72cdb07983ebde2d7b275be4a5f6a7c4e8970854608fb9ff5d269ff73db5ed
Rulebook sha256: 956dc4e812fbe073da3d4a35a74c98ed4ebf3dc377e5f8cece76d2e255510cb1
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 7c56aa98689122a7e4c8774a6b3fec24ec4a6192be141f15b6d43feb5d9ee871
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: dailyOverviewRowSubtitle
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/daily-overview-day-samples.json, lib/canonical/dailyOverview.ts, lib/canonical/dailyOverviewPeople.ts, lib/canonical/engine.ts, lib/canonical/index.ts, lib/canonical/leaveCoverage.ts, lib/canonical/warningRows.ts
Done when:
- [ ] Packed hash in iOS equals 2d72cdb07983ebde2d7b275be4a5f6a7c4e8970854608fb9ff5d269ff73db5ed
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 956dc4e812fbe073da3d4a35a74c98ed4ebf3dc377e5f8cece76d2e255510cb1)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.120.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.120.0

- **Daily Overview follow-ups (owner decisions 8 Dec, "go with your recommendations"; P16).** The iPhone and the rulebook differed on 15 of 19 golden days; the owner chose per item. Row lines are in the iPhone's words on both apps (`dailyOverviewRowSubtitle`, packed: "Full standard day · 07:30–16:00", AM "07:30–12:00", PM "12:30–16:00", custom "Custom 07:00–18:00", clocks with overtime "06:00–18:00 · 8h + 3.5h × 1.5 = 5.25h"; §6). The header overtime text is `overtimeTotalText` ("4.5h OT × 1.5 = 6.75h"). Every row carries `overtimeColour` (true exactly for an "OT only" row, as web shows it). A booking stored under a person's id in another letter case, or under an alias in another case, is the same person (one row, one count; before, "U-OP2" and "u-pat-old" were two people, "5 people" for 4). **Nobody counts as unbooked on a bank holiday** (§5): `unbookedLabourRows`, `unbookedScanDays` and `leaveCoverageRows` (its `leave_cover` rows) take `bankHolidayDayKeys`, and Warnings, the Home count and banner, Book labour, Daily Overview and the weekly report pass the region's bank holidays. Kept as they were (owner): the job card's row order, subcontractor rows, the "Unknown job" card. The golden days were re-recorded once for these changes only, and a twentieth day added (one person under ids in another letter case); the iOS work is `docs/ios-handoff/p16-daily-overview.md` and `docs/ios-handoff/notes/v1.120.0.md`.

## iOS work for 1.120.0

Owner decisions 8 Dec ("go with your recommendations") on the 15 golden days where the iPhone and `dailyOverviewDay`
differed. Full detail and line ranges: `docs/ios-handoff/p16-daily-overview.md`, section "1.120.0". Line numbers are
`project-planner-ios` **origin/main dd4d5b74**; re-check before editing.

1. **Sync** with `scripts/sync-rulebook-from-web.sh`. The 20 `dailyOverviewDays` fixtures in `CrossPlatformContract.json`
   now carry the owner-approved output (a twentieth day: one person under ids in another letter case).
2. **No visible change on the iPhone for items 2 and 3** once the view shows the rulebook's fields: row `subtitle` is the
   iPhone's own wording (`dailyOverviewRowSubtitle`, packed), and `overtimeText` is "4.5h OT × 1.5 = 6.75h". Delete
   `ProjectBookingCard.timesOnlySubtitle` / the `scheduleCoverageSubtitle` call on Daily Overview rows and
   `dayJobSiteOvertimeText` when the view switches (check `MyScheduleView` and other callers of
   `scheduleCoverageSubtitle` first: they are not Daily Overview and keep it until their own switch).
3. **iPhone users will see these changes** when Daily Overview switches to `dailyOverviewDay` (owner chose the rulebook):
   - item 1, row order: labour AM, Full, PM, custom, each by name; then managers; then subcontractors (today: every
     row by start time, then name), and one person's bookings on a job are one row (today one row per booking);
   - item 4, subcontractor rows: "Steele Roofing · Sam Steele, Ann Steele" as one name, with the stored
     `bookedOperativeNames` when there are no contact ids (today the firm name, and contact names from ids only);
   - item 5, a booking whose job is not loaded shows on an "Unknown job" card (today it is hidden,
     `DailyOverviewView.swift` 1076–1097 `if let project`);
   - item 8, overtime colour: only rows with `overtimeColour` true ("OT only") are amber; a Std + OT row is no longer
     amber (today `subtitleOvertime` / `pillOvertime` from `scheduleCoverageSubtitle.emphasizedOvertime`, lines
     1196–1234 and 1945–2019);
   - item 6, bank holidays: nobody is unbooked on one (below).
4. **Item 6 on Warnings, Book labour and Home** (not only Daily Overview): add `bankHolidayDayKeys:
   [String]?` (= `OrganizationBankHolidays.dayKeys`) to `CanonicalUnbookedLabourInput`,
   `CanonicalUnbookedLabourDayInput` and `CanonicalLeaveCoverageInput` (`CanonicalBusinessEngine.swift` ~110–122,
   ~217–250) and pass it from `WarningsComputation.swift` (~1107 `unbookedLabourRowsOnDay`, ~1240–1300 `unbookedRows`
   dictionary payload, ~1480 leave coverage), `Rulebook+PeopleHome.swift` ~527–545 (`leaveCoverageRows` dictionary
   payload) and `Rulebook+Warnings.swift` ~118–143 / ~193 (`unbookedScanDays` payload). Book labour and Home's banner use
   `unbookedLabourRowsOnDay` through `WarningsComputation`, so they follow.
5. **Item 7**: nothing to add on iOS: `dailyOverviewDay` reads ids without case; iOS's own
   `overviewPersonKey` (`DailyOverviewView.swift` 405–417) is deleted with the rest of the Swift copy.
6. **New row field** `overtimeColour: Bool` on `CanonicalDailyOverviewDay` person rows; `subtitle` is still a `String`.

## New rulebook sections

- 1.120.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
