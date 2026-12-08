# iOS follow-on — rulebook 1.121.1

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.121.0 → 1.121.1
Packed hash: 4b82e700c752581db85e09421139c10b808bcdbe72babc62c76f247c617c1a53
Rulebook sha256: bf5cce8f7151e9aeac0de8cb3f6824e19a297eb06d5f6663aeb2e73cdedc48d1
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: abc50d4964198ae3a51ed3cca951527f27d0158530979831bae442fc4fd6e668
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts
Done when:
- [ ] Packed hash in iOS equals 4b82e700c752581db85e09421139c10b808bcdbe72babc62c76f247c617c1a53
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 bf5cce8f7151e9aeac0de8cb3f6824e19a297eb06d5f6663aeb2e73cdedc48d1)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.121.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.121.1

- **1.120.1 (review of #551) taken into P18.** No rule change beyond 1.120.1 and 1.121.0: the contract keeps both the 1.120.1 `ruleCalls` and the 1.121.0 `bankHolidayRegions` / `dailyOverviewReaderRowDays`; web's bank-holiday waiting, organisation reset and shared range (1.120.1) now load through `bankHolidaysForRegion` (1.121.0).

## iOS work for 1.121.1

1.120.1 (review of #551) merged into P18. Read `notes/v1.120.0.md`, `notes/v1.120.1.md` and `notes/v1.121.0.md`;
nothing new for iOS in 1.121.1 itself. `CrossPlatformContract.json` carries `ruleCalls` (1.120.1),
`bankHolidayRegions` and `dailyOverviewReaderRowDays` (1.121.0).

## New rulebook sections

- 1.121.1 — 2026-12-08
- 1.120.1 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
