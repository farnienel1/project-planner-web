# iOS follow-on — rulebook 1.119.1

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.118.1 → 1.119.1
Packed hash: ffbdf546925f86b885a9fc243b41ae92e4e1200083f2f30c1d337d0d5665f5cd
Rulebook sha256: 1cb68d41ffa3579e9e186532d998503faacc206dc5d853cc135b9f5f00063e7c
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
- [ ] Packed hash in iOS equals ffbdf546925f86b885a9fc243b41ae92e4e1200083f2f30c1d337d0d5665f5cd
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 1cb68d41ffa3579e9e186532d998503faacc206dc5d853cc135b9f5f00063e7c)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.119.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.119.1

- **Review of P17 (1.119.0 was not shipped; a patch).** No behaviour change. §35 says exactly which web Home tiles ask `navigationPages` (the Managers, Help and Settings tiles give the same answer from the level). The owner-approved Q1 gain also reaches the checks built on `canViewOperatives`: `canEditOperatives` and the Warnings "open operative" link (`lib/staff/userEditPermissions.ts`) for a person with no level and the Operatives toggle on; adding or changing operatives still needs the manager flag (§16). A Super Admin known only through `organizationSuperAdmin` (the creator, no admin flag stored) gets Operatives and Wholesalers (iPhone gain, recorded in the hand-off). The iOS work for 1.119.0 and 1.119.1 is `docs/ios-handoff/p17-navigation-pages.md`.

## iOS work for 1.119.1

**1.119.1 completes 1.119.0 (not shipped separately). 1.119.0 adds `navigationPages`, `canOpenNavigationPage` and `NAVIGATION_PAGE_KEYS` to the packed script (§35, P17).**

**After the sync, follow `docs/ios-handoff/p17-navigation-pages.md`** (in project-planner-web). It is the iOS work for this version:
- add the `CanonicalBusinessEngine.navigationPages` wrapper and prove it against the `navigationPages` fixtures in `CrossPlatformContract.json`;
- make `UserStore` `canViewOperatives` / `canViewManagers` / `canAccessWholesalers` / `canManageSubcontractors` / a new `canViewHelp`, and every tab list in `ContentView.swift`, ask it;
- drop `|| isHomeProfileLoading` from the Sub Contractors Home tile.

On iPhone, managers with Sub Contractors on and Wholesalers off gain the Sub Contractors tab. Nobody loses a tab.

## New rulebook sections

- 35. Which main pages a person gets (1.119.0)
- 1.119.1 — 2026-12-08
- 1.119.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
