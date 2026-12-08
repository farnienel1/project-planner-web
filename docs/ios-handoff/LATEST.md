# iOS follow-on — rulebook 1.121.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.120.0 → 1.121.0
Packed hash: e05c6f864c46db660714336d3aef577eda3ee19972d7030a3fcdd2ec811bf3f4
Rulebook sha256: b47d6f41b8635dbfafb753a3ee0c511bd402bed1d3b7c0632a74f6ca5532b7d7
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 4c8f72e36c647f699dcaf3715ca83a3ff700a7909526aee80efb40f3d9d816c7
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: bankHolidayDayKeysForRegion, bankHolidayNagerCountry, bankHolidaysForRegion, compareEnglishText, englishDayKeyText, nagerHolidayMatchesRegion
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bankHolidayRegionDays.test.ts, lib/canonical/bankHolidayRegions.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/dailyOverview.ts, lib/canonical/dayKeys.ts, lib/canonical/englishText.test.ts, lib/canonical/englishText.ts, lib/canonical/index.ts, lib/canonical/materialCatalogueCsv.ts, lib/canonical/materialDelivery.ts, lib/canonical/organizationDeletion.ts, lib/canonical/reportHeader.ts, lib/canonical/subcontractorDocuments.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals e05c6f864c46db660714336d3aef577eda3ee19972d7030a3fcdd2ec811bf3f4
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b47d6f41b8635dbfafb753a3ee0c511bd402bed1d3b7c0632a74f6ca5532b7d7)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.121.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.121.0

- **Daily Overview gaps (P18, the review of P16).** No web text, figure or order changed (golden days, every contract fixture and a sweep of 203,156 dates and clocks over 1999–2030 in six zones against Node 20 / ICU 78 `Intl` match). (1) §1: rulebook text is built from fixed English words (`englishText.ts`, `englishDayKeyText` and `compareEnglishText` packed), never `Intl` / `toLocale*` text: Daily Overview `dayLabel`, `formatLongDayKey`, `variationDateText`, `subcontractorDocumentExpiryDateText`, `organizationEraseDateLabel`, `formatMaterialDeliveryRequired`, `reportGeneratedText` and the catalogue row-limit message; Daily Overview's job, custom-place and name order use `compareEnglishText` instead of `localeCompare`. (2) §4.1: the bank-holiday region rule moves from web `lib/annualLeave/bankHolidays.ts` into the rulebook unchanged (`bankHolidaysForRegion`, `bankHolidayDayKeysForRegion`, `nagerHolidayMatchesRegion`, `bankHolidayNagerCountry`, packed); web calls it, the `/api/bank-holidays` proxy stays; contract `bankHolidayRegions` (raw Nager rows in, day keys out). Where the iPhone's own rule differs is listed for the owner. (3) §6: `dailyOverviewDay` takes reader rows (`dateMs`) as well as `date` (a non-blank `date` wins); contract `dailyOverviewReaderRowDays`.

## iOS work for 1.121.0

P18, the gaps found in the review of P16 (Daily Overview). Web PR: feat/p18-daily-overview-gaps, stacked on 1.120.0
(fix/daily-overview-owner-choices). No web text, figure or order changed. Line numbers are `project-planner-ios`
**origin/main dd4d5b74**; re-check them before editing.

1. **Sync** with `scripts/sync-rulebook-from-web.sh` (after 1.120.0). `CrossPlatformContract.json` gains two sections:
   `dailyOverviewReaderRowDays` and `bankHolidayRegions` (below). Add both to `CrossPlatformContractTests`.
2. **Date words (A1, §1): nothing to write in Swift.** The packed functions now build their text from fixed English
   names instead of JavaScriptCore's `Intl`, so the iPhone prints exactly what web prints: `dailyOverviewDay.dayLabel`
   ("Tuesday, 17 November 2026"), `formatMaterialDeliveryRequired` (`CanonicalBusinessEngine.swift` 1277–1298;
   "Monday 12 October at 07:00"), `reportGeneratedText` (PAYE report headers, "6 Nov 2026, 14:05 by Sam Smith"),
   `variationDateText`, `subcontractorDocumentExpiryDateText`, `organizationEraseDateLabel`, `formatLongDayKey` and the
   catalogue's "more than 10,000 rows" message. Short months are `en-GB` ones: September is **"Sept"** (owner to
   confirm, `OWNER_DECISIONS.md` 1.121.0). Daily Overview's job, custom-place and name order use `compareEnglishText`
   (packed) instead of the engine's collation. When the iPhone shows a date the rulebook returns, show that text; do not
   re-format it with `DateFormatter`. `englishDayKeyText(dayKey, style)` is packed for any new place.
3. **Bank-holiday days (A2, §4.1).** Replace `BankHolidayService.swift` `matchesRegion` (**275–281**) and the filter in
   `fetchYear` (**245–263**: `decoded.compactMap { … matchesRegion … }`) with one call per year:
   `CanonicalBusinessEngine` → `bankHolidaysForRegion(rawNagerRows, regionValue)` → `[{ dayKey, name }]` (or
   `bankHolidayDayKeysForRegion` for day keys only). Pass the raw Nager JSON rows unchanged (decode as `[[String: Any]]`,
   not `NagerHolidayDTO`, so a row without `counties` or `countryCode` reaches the rule as web passes it) and the stored
   region value web uses: `bankHolidayRegionId`, else `countryCode` (not the normalised `BankHolidayRegion.id`). Keep
   the cache, `loadMergedCache` (227–243) and `OrganizationBankHolidays.update`; only the per-row decision moves. Bump
   `cacheSchemaVersion` (72–73) so a cache built with the old rule is refetched.
   **iPhone users will see these changes** (web's answer, owner to confirm — `OWNER_DECISIONS.md` 1.121.0):
   - a company whose stored region is the bare `GB` gets England & Wales dates (today every nation's);
   - a country-wide region outside GB (US, DE, AU, …) no longer lists state or county holidays;
   - a Nager row that is not global and has no counties counts for Scotland, Northern Ireland and England & Wales.
   Contract `bankHolidayRegions`: `nagerRowsByCountry` (raw rows) and `cases` `{ region, country, expected }`;
   `bankHolidayDayKeysForRegion(nagerRowsByCountry[country], region)` must equal `expected` for every case.
4. **Reader rows (A3, §6).** `dailyOverviewDay` now takes labour, manager-site and subcontractor bookings straight from
   `parseBookingDocument` / `parseManagerSiteBookingDocument` / `parseSubcontractorBookingDocument` (`dateMs`, no
   `date`). A non-blank `date` wins; `dateMs` is read only when `date` is missing or blank. When Daily Overview
   switches to `dailyOverviewDay` (P16 hand-off), pass the reader dictionaries as they are; no ISO-8601 conversion in
   Swift. Contract `dailyOverviewReaderRowDays`: `{ name, sameAs, input }`; `dailyOverviewDay(input)` must equal the
   `expected` of the `dailyOverviewDays` case named `sameAs`. Leave records are unchanged.

## New rulebook sections

- 1.121.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
