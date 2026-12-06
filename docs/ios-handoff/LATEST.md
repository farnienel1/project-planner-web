# iOS follow-on — rulebook 1.106.0

Generated 2026-12-06 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.105.0 → 1.106.0
Packed hash: e27f1fde13bbdf50d2689ae6a954b4cf3adc7d0d0e5f5c473b41010c9ca288d1
Rulebook sha256: 6f70c60bc8217da650a135ca06e5964e786ab89babc8a8bb8dc6d4105e882048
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
Exports added: weeklyReportPricedPeople
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/weeklyReportPay.ts
Done when:
- [ ] Packed hash in iOS equals e27f1fde13bbdf50d2689ae6a954b4cf3adc7d0d0e5f5c473b41010c9ca288d1
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 6f70c60bc8217da650a135ca06e5964e786ab89babc8a8bb8dc6d4105e882048)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.106.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.106.0

- **The Weekly Report's pay wait in the rulebook** (§7; launch checklist 1.83). New `weeklyReportPricedPeople(input)` → `{ userIds, catalogueOperativeIds }`: the people whose pay the report waits for, matched as `weeklyReportPayRows` matches, catalogue operatives only as `catalogueOperativePaySubjects` reads them. Replaces web `weeklyReportData.ts`'s own matching and iOS `WeeklyReportPayInputs.pricedUserIds` / `pricedCatalogueOperativeIds`. The iPhone no longer waits for an `operatives` row linked to a missing account, No figure changes. (Each app still builds `people` in its own order — the iPhone by id — and `weeklyReportPayRows` gives a shared id to the first; that order is a separate follow-up.)

## iOS work for 1.106.0

Mirror sync, then let the rulebook say whose pay the Weekly Report waits for (launch checklist 1.83):

- `Core/WeeklyReportPayInputs.swift`: replace `pricedUserIds(_:)` and `pricedCatalogueOperativeIds(_:)` with one call to the packed `weeklyReportPricedPeople({ people, bookings, timesheetWeeks, sheets, operatives, users })` through `CanonicalBusinessEngine`, passing the same `people`, `bookings`, `timesheetWeeks` and `sheets` the report gives `weeklyReportPayRows` (same order), plus the company's `operatives` rows (`id`, `email`, `linkedUserId`) and users documents. Delete the two Swift helpers.
- `Views/WeeklyReportView.swift` (the pay gate): read `userIds` and `catalogueOperativeIds` from that result. The PAYE overtime people are still added as now.
- One behaviour change iOS picks up: an `operatives` row linked to an account that no longer exists is no longer waited for (web never did). Pass `people` in the same order as the `weeklyReportPayRows` input (today sorted by id), so a shared id still goes to the person the pricing gives it to. No figure changes.
- Test: the rulebook case in web `lib/canonical/canonical.test.ts` ("1.106.0 weeklyReportPricedPeople") run through the engine.

## New rulebook sections

- 1.106.0 — 2026-12-06

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
