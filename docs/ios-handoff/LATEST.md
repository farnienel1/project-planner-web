# iOS follow-on — rulebook 1.121.5

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.120.2 → 1.121.5
Packed hash: 6e75104b22b24ce437c02055a3ecf63a5c1e5a56d3e3821c97720ffd82f639bc
Rulebook sha256: c3041f7ebe431dae34f03e627c4da727e8cabe514af500875e9d53466f502b6e
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: b548f6edcfe199415f230ac148174648f3d1d18c04cff77c451ef48115daaca2
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: bankHolidayDayKeysForRegion, bankHolidayNagerCountry, bankHolidaysForRegion, englishDayKeyText, formatOverviewHours, homeHeaderDayLabel, nagerHolidayMatchesRegion
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bankHolidayRegionDays.test.ts, lib/canonical/bankHolidayRegions.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/dailyOverview.ts, lib/canonical/dayKeys.ts, lib/canonical/englishText.test.ts, lib/canonical/englishText.ts, lib/canonical/index.ts, lib/canonical/materialCatalogueCsv.ts, lib/canonical/materialDelivery.ts, lib/canonical/organizationDeletion.ts, lib/canonical/reportHeader.ts, lib/canonical/subcontractorDocuments.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals 6e75104b22b24ce437c02055a3ecf63a5c1e5a56d3e3821c97720ffd82f639bc
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 c3041f7ebe431dae34f03e627c4da727e8cabe514af500875e9d53466f502b6e)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.121.5)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.121.5

- **Owner decisions of 8 Dec ("go with your recommendations").** §4.1: a stored bare **GB** or **UK** bank-holiday region ("United Kingdom (all nations)") is every nation — England & Wales, Scotland and Northern Ireland — as the region list says and the iPhone already does (`nagerHolidayMatchesRegion`); before, web read it as England & Wales. Only companies whose stored region is `GB` or `UK` change; a company with no region keeps its country default `GB-ENG-WLS` (web's fallback `BANK_HOLIDAY_DEFAULT_REGION` now names `GB-ENG-WLS` instead of the bare `GB`). Settings → Annual leave defaults keeps a stored or picked GB as `GB` instead of saving England & Wales. Web's rule stays for a country-wide region outside GB (state-only holidays dropped) and for a non-global row with no counties (counts everywhere). "Sept" and a failed bank-holiday fetch (no notice) stay as they are, owner-confirmed. Contract `bankHolidayRegions` updated for GB and UK.

## iOS work for 1.121.5

Owner decisions of 8 Dec on bank holidays (web PR #552, rulebook 1.121.5). Line numbers are `project-planner-ios`
origin/main dd4d5b74; re-check them before editing.

1. **Sync.** Contract `bankHolidayRegions`: the `GB` and `UK` cases now expect every nation's 2026 days (15 days in the
   fixture rows; was 9, England & Wales).
2. **Bare GB / UK = every nation.** The iPhone's own `matchesRegion` already does this, so when `BankHolidayService.swift`
   (`matchesRegion` 275–281, `fetchYear` 245–263) calls `bankHolidaysForRegion` (hand-off v1.121.0, step 3), a company
   whose stored region is `GB` sees no change on the iPhone.
3. **The iPhone changes in the other two cases only** (owner kept web's rule): a country-wide region outside GB (US, DE,
   AU, …) drops state- or county-only holidays; a Nager row that is not global and has no counties counts for every GB
   region, Scotland, Northern Ireland and England & Wales included.
4. **Default region.** A company with no stored region must read England & Wales (`GB-ENG-WLS`), never the bare `GB`
   (which is now every nation). Check where the iPhone falls back when `bankHolidayRegionId` and `countryCode` are
   missing and pass `GB-ENG-WLS` (`DEFAULT_BANK_HOLIDAY_REGION_ID`) there.
5. **Region pickers.** A stored `GB` / `UK` shows and saves as `GB` ("United Kingdom (all nations)"), never as
   England & Wales.

## New rulebook sections

- 1.121.5 — 2026-12-08
- 1.121.4 — 2026-12-08
- 1.121.3 — 2026-12-08
- 1.121.2 — 2026-12-08
- 1.121.1 — 2026-12-08
- 1.121.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
