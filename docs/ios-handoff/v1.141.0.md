# iOS follow-on — rulebook 1.141.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.140.0 → 1.141.0
Packed hash: 58ef7d943174207294ba2a3b881927f2d727c406e0fd8699bf3ce0c8031b9744
Rulebook sha256: 1ef0367187cbbcc4f6dad2e5fd085e1e927ed2a7026028e141b194bfe187d42a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 4220d240360701c31065c2e4573323b0f427954d7cd47c79f1ddee80ae63c524
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: canOpenClients, canOpenJobTypes, companyLogoStoragePath, companyLogoWriteFields, homeQuickActionHintStorageKey, homeQuickActionOrderStorageKey, onboardingTeamCount
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidLaunchR2.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/companyDetails.ts, lib/canonical/companyLogo.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/homeQuickActions.ts, lib/canonical/index.ts, lib/canonical/navigationPages.ts, lib/canonical/onboardingChecklist.ts
Done when:
- [ ] Packed hash in iOS equals 58ef7d943174207294ba2a3b881927f2d727c406e0fd8699bf3ce0c8031b9744
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 1ef0367187cbbcc4f6dad2e5fd085e1e927ed2a7026028e141b194bfe187d42a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.141.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.141.0

- **Four small rules for every app** (Android launch P35, P111 b, P36, P301), moved from web and iOS and locked by a golden record taken before the move (`lib/home/r2Golden.test.ts`). New `onboardingTeamCount` (§33), `companyLogoStoragePath` and `companyLogoWriteFields` (§24), `canOpenClients` and `canOpenJobTypes` (§35; `homeQuickActionEligible` uses them), `homeQuickActionOrderStorageKey` and `homeQuickActionHintStorageKey` (§38).
- Web's Getting started count leaves the creator out under every id they go by, as the iPhone does (before: the one stored id only, so a creator listed under another of their ids counted as their own team).
- Contract: `ruleCalls` for each.

## iOS work for 1.141.0

## iOS work (four small rules, rulebook §24, §33, §35, §38)

**Nothing the person sees changes on the iPhone.** Replace each Swift copy with the rulebook call and delete the copy.

| Swift copy | Rulebook function |
|---|---|
| `Views/GettingStartedHomeCard.swift` (team count without the creator) | `onboardingTeamCount({ roster, creatorUserId, userIdAliases })`; pass `null` for `roster` until it has loaded |
| `Core/FirebaseBackend.swift` `uploadOrganizationLogoFile`, `uploadOrganizationLogo` (path and write) | `companyLogoStoragePath({ organizationId, uid, fileName, nowMs })`, `companyLogoWriteFields(url)` |
| `Navigation/MainMenuCatalog.swift` `clients`, `job_types` | `canOpenClients(user, { profileLoading })`, `canOpenJobTypes(user, ...)` |
| `Core/LocalLayoutPreferences.swift` `quickActionOrderKey`, `Views/HomeView.swift` `quickActionCustomizeHintKey` | `homeQuickActionOrderStorageKey(uid)`, `homeQuickActionHintStorageKey(uid)` (the same strings, so saved layouts stay) |

**Do not** put `canOpenJobTypes` on "Manage job types..." inside the project and small works forms: managers use it there today and would lose it.

**If the script does not answer:** keep the saved layout under the same key; do not upload a logo without a path.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync.

## New rulebook sections

- 1.141.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
