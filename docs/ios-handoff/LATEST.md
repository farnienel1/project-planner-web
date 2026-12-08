# iOS follow-on — rulebook 1.120.1

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.120.0 → 1.120.1
Packed hash: a6bdd49ed924ad15b115ad2214fc3e0485f7c299a6c2200fdd4e7f9f78e49624
Rulebook sha256: 634074e46e27288063ace11ed57c623d58d75a07373c1dc9bdb4541d81a666a9
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f1003c5eb3adb287802519151c6212751488aba2b4ac8e7519cf3d817f4781d3
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts
Done when:
- [ ] Packed hash in iOS equals a6bdd49ed924ad15b115ad2214fc3e0485f7c299a6c2200fdd4e7f9f78e49624
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 634074e46e27288063ace11ed57c623d58d75a07373c1dc9bdb4541d81a666a9)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.120.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.120.1

- **Review of #551 (1.120.0 was not shipped; a patch).** No rule change. The packed `unbookedLabourRows`, `unbookedScanDays`, `leaveCoverageRows` (with and without `bankHolidayDayKeys`) and `dailyOverviewRowSubtitle` (every row-line case) are now called directly in the cross-platform contract (`ruleCalls`), so iOS has parity fixtures for each. Web plumbing only: Warnings, Home (badge and unbooked banner), Book labour and Daily Overview wait for the region's bank holidays before showing unbooked people (a failed fetch counts as loaded with none); an organisation switch clears the previous company's region and dates; Home loads the same bank-holiday range as Warnings (`warningBankHolidayRange`, the scan windows and the 62 days before); web's `computeUnbookedScanWindow` passes `bankHolidayDayKeys` to `unbookedScanDays`, as §5 says.

## iOS work for 1.120.1

Review of #551 (1.120.0 was not shipped; a patch). Read `notes/v1.120.0.md` first; this adds to it. Line numbers are
`project-planner-ios` **origin/main dd4d5b74**.

1. **Line numbers corrected:** in `WarningsComputation.swift`, `unbookedLabourRowsOnDay` is at ~1017 and its rulebook
   call at ~1133 (not ~1107). Add `bankHolidayDayKeys` to the input built there.
2. **New contract section `ruleCalls`** in `CrossPlatformContract.json`: `{ function, name, input, expected }` for
   `unbookedLabourRows`, `unbookedScanDays` and `leaveCoverageRows` (each with and without `bankHolidayDayKeys`) and
   `dailyOverviewRowSubtitle` (19 row-line cases, `priced` carried in the input). Call `function` with `input` through
   `CanonicalBusinessEngine.callJSON` and compare to `expected` in `CrossPlatformContractTests`.
3. **Wait for the bank holidays** before showing unbooked people (web now does on Warnings, Home's badge and banner,
   Book labour and Daily Overview): an unbooked row computed before `OrganizationBankHolidays.dayKeys` has loaded
   lists everyone on a bank holiday. A failed fetch counts as loaded with no holidays (web's choice; say so on screen
   only if the owner asks). On an organisation switch, clear the previous company's bank holidays before the new
   company's load (`BankHolidayService.invalidateCache` / `OrganizationBankHolidays.update([])`).
4. **Load the scan's whole range:** around New Year a Full week starts in last December; load the holidays of every
   calendar year the warning windows touch (`BankHolidayService.prefetchYears` already loads last year, this year and two
   ahead, so no change is expected — check it).
5. `dailyOverviewRowSubtitle` writes clock times as "07:30" even when stored as "7:30"; the iPhone shows stored strings
   today. No change asked (owner display question).

## New rulebook sections

- 1.120.1 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
