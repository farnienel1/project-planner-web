# iOS follow-on — rulebook 1.119.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.118.1 → 1.119.0
Packed hash: f5a379c3369e862007c2d5f8cc935a9116084521b62a6374e5f32d5bb76b0c13
Rulebook sha256: 8800ee99b047edbc92ad3887539908e5d003c1c1e1b7a8e1adfa2bbb8e34a12a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 0f4a1b94d1aed07b275512e2abf002f0edefae142a25c43469ed29d4de823d67
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: NAVIGATION_PAGE_KEYS, canOpenNavigationPage, navigationPages
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/navigation-pages-samples.json, lib/canonical/navigationPages.test.ts, lib/canonical/navigationPages.ts
Done when:
- [ ] Packed hash in iOS equals f5a379c3369e862007c2d5f8cc935a9116084521b62a6374e5f32d5bb76b0c13
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 8800ee99b047edbc92ad3887539908e5d003c1c1e1b7a8e1adfa2bbb8e34a12a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.119.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.119.0

- **Which main pages a person gets is one rule, `navigationPages`** (§35; P17 from the Android chat, so Android does not write a third copy). Home, Projects, Small Works, Operatives, Annual Leave, Managers, Wholesalers, Sub Contractors, Settings and Help, in the iPhone's order, built only from `permissionLevelOf`, `effectivePermissions`, `isStaffAccount`, `isSuperAdminAccount`, `canManageOperatives` and `canManageSubcontractors`. Web's menu, Home tiles and page guards ask it. Owner decisions 8 Dec (one question per difference between the apps; the owner then added "100% do not make features drop off"): Q1 Operatives follows `canManageOperatives`, so a person with no level and the Operatives toggle on keeps it on iPhone and **gains it on web**; Q2 Managers admins only; Q3 Wholesalers unchanged; Q4 Sub Contractors does not need Wholesalers, so a manager with Sub Contractors on and Wholesalers off **gains the tab on iPhone**; Q5 Help everyone but operatives; Q6 Sub Contractors waits for the profile (web's Home tile no longer shows it while loading). Nobody loses a page they have once their profile has loaded. Web tests recorded every case before the move (`lib/navigation/navigationPagesToday.test.ts`); only the three owner-approved expectations changed. Packed exports added: `navigationPages`, `canOpenNavigationPage`, `NAVIGATION_PAGE_KEYS`. No stored field, Firestore or Storage rule change; no Firebase deploy; no `minimumIosBuild`. The iOS work is `docs/ios-handoff/p17-navigation-pages.md`.

## iOS work for 1.119.0

**1.119.0 adds `navigationPages`, `canOpenNavigationPage` and `NAVIGATION_PAGE_KEYS` to the packed script (§35, P17).**

**After the sync, follow `docs/ios-handoff/p17-navigation-pages.md`** (in project-planner-web). It is the iOS work for this version:
- add the `CanonicalBusinessEngine.navigationPages` wrapper and prove it against the `navigationPages` fixtures in `CrossPlatformContract.json`;
- make `UserStore` `canViewOperatives` / `canViewManagers` / `canAccessWholesalers` / `canManageSubcontractors` / a new `canViewHelp`, and every tab list in `ContentView.swift`, ask it;
- drop `|| isHomeProfileLoading` from the Sub Contractors Home tile.

On iPhone, managers with Sub Contractors on and Wholesalers off gain the Sub Contractors tab. Nobody loses a tab.

## New rulebook sections

- 35. Which main pages a person gets (1.119.0)
- 1.119.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
