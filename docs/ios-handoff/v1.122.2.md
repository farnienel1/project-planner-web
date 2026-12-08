# iOS follow-on — rulebook 1.122.2

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.122.1 → 1.122.2
Packed hash: 1e463bd6c8717e2054666d62cd7546103c89b50704b8d2119e789ef3e5ef0791
Rulebook sha256: d2f739770203b89894956d04ebd587345d57b5fb79297c951057540b96bbc954
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d2f14f5136c267ef9b435c26a45578a4b5a508415779d1c8358b9c94b09ece17
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: bankHolidayDayKeysForRegion, bankHolidayNagerCountry, bankHolidaysForRegion, dailyOverviewRowSubtitle, englishDayKeyText, formatOverviewHours, homeHeaderDayLabel, nagerHolidayMatchesRegion
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bankHolidayRegionDays.test.ts, lib/canonical/bankHolidayRegions.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/daily-overview-day-samples.json, lib/canonical/dailyOverview.ts, lib/canonical/dailyOverviewPeople.ts, lib/canonical/dayKeys.ts, lib/canonical/engine.ts, lib/canonical/englishText.test.ts, lib/canonical/englishText.ts, lib/canonical/index.ts, lib/canonical/leaveCoverage.ts, lib/canonical/materialCatalogueCsv.ts, lib/canonical/materialDelivery.ts, lib/canonical/organizationDeletion.ts, lib/canonical/reportHeader.ts, lib/canonical/subcontractorDocuments.ts, lib/canonical/variations.ts, lib/canonical/warningRows.ts
Done when:
- [ ] Packed hash in iOS equals 1e463bd6c8717e2054666d62cd7546103c89b50704b8d2119e789ef3e5ef0791
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 d2f739770203b89894956d04ebd587345d57b5fb79297c951057540b96bbc954)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.122.2)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.122.2

- **1.121.5 (#552, merged to main) taken into P19; a merge-only patch.** No rule change beyond 1.121.5 and 1.122.1: the packed script has both `worksCards` and the 1.121.x Daily Overview, bank-holiday and shown-text exports; the contract keeps `ruleCalls`, `bankHolidayRegions`, `dailyOverviewReaderRowDays` and `worksCards`. No stored field, Firestore or Storage rule changes; no Firebase deploy; no `minimumIosBuild`.

## iOS work for 1.122.2

### P19 Part B: job list cards call the rulebook (rulebook 1.122.0–1.122.2, §21)

1.122.1 is wording only (owner decisions recorded, no export or fixture change) and 1.122.2 only takes in 1.121.5 (#552); this is the whole Part B brief.

Sync first (`scripts/sync-rulebook-from-web.sh`). The new exports are pure JSON in / JSON out. Pass the job as `parseJobDocument` returns it (the reader you already call in `job(fromCanonical:smallWorks:)`): `startDayKey` / `startMs`, `endDayKey` / `endMs`, `isLive`, the **stored `jobType` string** and `customJobType` (not the decoded `JobType` enum, which turns unknown words into CAT A), `managerId`, `managerIds` (stored spellings), `managerName`, address lines, `siteAddress`, `client.name`. `now` is epoch ms; `timeZone` is `OrganizationRulebookContext.timeZoneIdentifier`.

| Rulebook function | Replaces (iOS `origin/main` dd4d5b74) |
|---|---|
| `worksCardProgress(job, now, timeZone)` → 0–100 | `ProjectSmallWorksRevampTokens.swift` L212–229 `WorksListProgress` (`fraction`, `percentDisplay`); used at `WorksDashboardCard.swift` L362–365, `ProjectsView.swift` L874–881 (`ProjectDetailRowView`), `ProjectDetailView.swift` L420, L441 |
| `worksCardDeadline(job, now, timeZone)` → `{ kind, days, label, tone }` | `WorksDashboardCard.swift` L184–238 `WorksDashboardDeadline` (`from`, `label`, `color`, `tint`); L366, L368–377 (`isPastEnd`, `ringColor`), L479–486; also `ProjectDetailView.swift` L457–494 (`heroDaysLeftStat`, `daysLeftCaption`) |
| `jobTypeDisplay(job)` → `{ label, swatch }` | `WorksDashboardCard.swift` L140–182 `WorksDashboardJobTypeStyle` (`displayLabel`, `swatch(forDisplayLabel:)`, `normalized`); L358–361; also `ProjectsView.swift` L808–813 and `ProjectDetailView.swift` L470–476 |
| `jobManagerDisplayName(job, { managers, users, organizationId })` → string ('' = hide the row) | `WorksDashboardCard.swift` L532–538 `managerDisplayName`; `ProjectsView.swift` L815–821; `ProjectDetailView.swift` L2877–2889 (use `jobManagerDisplayNames` there if you list them) |
| `worksListSearch(jobs, query)` → the jobs kept | `ProjectsView.swift` L505–515 `searchFilteredProjects`; `SmallWorksView.swift` L521–531 `searchFilteredSmallWorks` |

`managers` = the `managers` catalogue rows (`id`, `firstName`, `lastName`, `email`, `isActive`); `users` = every users document of the organisation (not folded; `id`, `firstName`, `surname`, `email`, `isActive`, `passwordSet`, `status`, `organizationId`, `isSuperAdmin`, `role`, `permissions`). Pass `users: []` only while the roster has not loaded.

Map `swatch` to `WorksDashboardPalette` (`proj`, `blue`, `teal`, `amber`, `violet`, `sw`, `slate` are its names) and `tone` to the chip colours (`ok` proj, `soon` amber, `over` red, `done` slate). The ring colour stays: slate when Completed, else the swatch (the red branch is unreachable today: a live job past its end is Completed). Keep uppercasing the type label as styling if you want the look unchanged. Delete the Swift helpers above once the calls are in (no second calculator).

**Tests:** `CrossPlatformContractTests` runs every `worksCards` case of `CrossPlatformContract.json` through the packed script (`call`, `args`, `expected`; for `worksListSearch` `expected` is the ids kept, in order). Add a Swift test that your call sites pass the same JSON as the fixtures (stored `jobType` string, stored manager ids).

**What iPhone users will see change** — decided: the owner confirmed every recommendation on 8 Dec ("Go with recommendations", `docs/OWNER_DECISIONS.md` 1.122.0 Q1–Q8): website behaviour for Q1, Q2, Q3, Q5, Q7, Q8; iPhone keeps its chip colours by `tone` (Q4) and its type colours, now from the rulebook `swatch` (Q6). Build Part B to this; nothing is waiting on the owner:
1. Ring percent counts whole organisation days: a few points different mid-job; a one-day job shows 100% on its day (was 0%); an inactive job shows 100%.
2. Days chip: "Ends today" instead of "0 days left"; an inactive job shows "Inactive" (was "N days left" / red "N days over"); "N days over" no longer appears.
3. Type chip words: enum spellings read as the stored name ("CAT B" not "CAT_B"); an unknown stored type shows its own word (was "CAT A"); a small works document stored as CAT A shows "CAT A" (was "SMALL WORKS"), a project stored as Small Works shows "Small Works" (was "CAT A").
4. Manager line: every current manager, joined by ", " (was the first only); managers who left are no longer named; ids stored by account id, `user:` id, other case or without dashes are named; with nobody to name the row is hidden ('' from the rulebook), where the card showed "N/A", "Custom Manager" or an old fixed short name (`ManagerLegacy.displayName`).
5. Search: words across address lines separated by spaces now match ("high street london"); map-pin coordinates and the word "Unknown Client" no longer match.

No Firestore field, rule or write changes; no `minimumIosBuild`.

## New rulebook sections

- 1.122.2 — 2026-12-08
- 1.121.5 — 2026-12-08
- 1.121.4 — 2026-12-08
- 1.121.3 — 2026-12-08
- 1.121.2 — 2026-12-08
- 1.121.1 — 2026-12-08
- 1.121.0 — 2026-12-08
- 1.120.2 — 2026-12-08
- 1.120.1 — 2026-12-08
- 1.120.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
