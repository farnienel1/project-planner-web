# iOS follow-on — rulebook 1.118.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.116.0 → 1.118.0
Packed hash: 2a1770036acd556497618e9b83333b56b0f69b77fe322742b2f7391476250130
Rulebook sha256: 45ba5d084d258fbde890fdf2c4cafcca0684e21eee9682782572312fc3c77cd2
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
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/platformConfig.ts
Done when:
- [ ] Packed hash in iOS equals 2a1770036acd556497618e9b83333b56b0f69b77fe322742b2f7391476250130
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 45ba5d084d258fbde890fdf2c4cafcca0684e21eee9682782572312fc3c77cd2)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.118.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.118.0

- **Forced update for Android** (§18; owner decision 8 Dec 2026, Android): `platformConfig/app` takes `minimumAndroidBuild` (an Android `versionCode`, whole number) and `appUpdateRequired` gains an `android` branch of the same shape as iOS (both values must be numbers; block only when the running build is below the minimum). Before, `appUpdateRequired` returned false for Android whatever the document said, so an Android build could never be forced to update. A missing or non-number field, or an unreadable running build, never blocks; an iOS minimum never blocks Android. No security rule change (`platformConfig/app` is already public-read and owner-write); no Cloud Function calls it. `minimumIosBuild` not needed.

## New rulebook sections

- 1.118.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
