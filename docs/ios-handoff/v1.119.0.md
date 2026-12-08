# iOS follow-on — rulebook 1.119.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.118.1 → 1.119.0
Packed hash: c1fc336cf843eed0ea89d91f5c0175915fb447a6c7ca8a9ac0001a404ae27c2c
Rulebook sha256: 04ec33c221c6d1b3c1a451dc5e33f7e63c1d52d6a4fb489d5fb17440523c13e3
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
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/canonical.test.ts, lib/canonical/clientErrors.ts
Done when:
- [ ] Packed hash in iOS equals c1fc336cf843eed0ea89d91f5c0175915fb447a6c7ca8a9ac0001a404ae27c2c
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 04ec33c221c6d1b3c1a451dc5e33f7e63c1d52d6a4fb489d5fb17440523c13e3)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.119.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.119.0

- **Error reports from Android** (§32; owner decision 8 Dec 2026, Android: no Crashlytics, so Android relies on `clientErrors`): `CLIENT_ERROR_PLATFORMS` adds `android`, and the `clientErrors` create rule accepts `platform: 'android'` (any other value is still refused; the shape, the 20-a-day cap and the hashed id are unchanged). `clientErrorCreateFields`, `parseClientErrorDocument` and `clientErrorGroups` handle Android with no other change (`build` "1.0.0 (12)" passes; a Kotlin file and function read as `where`). Owner console → Errors gets an Android filter and label. **Firestore rules publish needed** (the Firebase rules deploy workflow); until then an Android report is refused and dropped by the app. `minimumIosBuild` not needed.

## New rulebook sections

- 1.119.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
