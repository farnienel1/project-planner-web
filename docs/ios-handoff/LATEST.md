# iOS follow-on — rulebook 1.121.4

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.121.3 → 1.121.4
Packed hash: 6feab23691a79ac826ccca0222d9a2e757d40126185f637ef7b0fd547b49d3bb
Rulebook sha256: 8e3b101aa1d9c8e9e9346a640bfa243b406dea3e8af9c93c95fdaef3eb8c791f
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: e191de522d40079cf4e4497a8024bd4cde98c2845a8f4933b97b9414ab0a5f7f
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: NAVIGATION_PAGE_KEYS, canOpenNavigationPage, navigationPages
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/navigation-pages-samples.json, lib/canonical/navigationPages.test.ts, lib/canonical/navigationPages.ts
Done when:
- [ ] Packed hash in iOS equals 6feab23691a79ac826ccca0222d9a2e757d40126185f637ef7b0fd547b49d3bb
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 8e3b101aa1d9c8e9e9346a640bfa243b406dea3e8af9c93c95fdaef3eb8c791f)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.121.4)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.121.4

- **1.120.2 (1.119.1, P17 `navigationPages`, merged into the 1.120.x line) taken into P18.** No rule change beyond 1.119.1, 1.120.2 and 1.121.3: the packed script has `navigationPages` and every 1.121 export, and the contract keeps `navigationPages`, `ruleCalls`, `bankHolidayRegions` and `dailyOverviewReaderRowDays`.

## iOS work for 1.121.4

1.120.2 (1.119.1, P17 navigationPages) merged into P18. Nothing new to build on iOS beyond the P17 hand-off and the 1.121.x notes.

## New rulebook sections

- 35. Which main pages a person gets (1.119.0)
- 1.121.4 — 2026-12-08
- 1.120.2 — 2026-12-08
- 1.119.1 — 2026-12-08
- 1.119.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
