# iOS follow-on — rulebook 1.132.0

Generated 2026-12-20 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.131.0 → 1.132.0
Packed hash: 08a3d99fd90e6d3f8a4f4d626ebe299ea53080e235815b70d81e3edb5e7199fe
Rulebook sha256: 763082f4c5c700abd1dabdc3b3e8391e323dbc0f247fae87e3b335628f255540
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 21ec0a7fd43235f5c4f9311d14e806bce7eab9b5da5a9fd973ea99ce5377cc07
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: MATERIAL_CATALOGUE_CSV_LIMIT_TEXT, hiddenOperativeIdsAfterToggle, jobHiddenFromPerson, organizationAccessBlocked, organizationIsTrial
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/holidayDocument.ts, lib/canonical/index.ts, lib/canonical/leaveRequests.ts, lib/canonical/materialCatalogueCsv.ts, lib/canonical/orgSession.ts, lib/canonical/permissionLevels.ts, lib/canonical/userForms.ts, lib/canonical/worksLists.ts
Done when:
- [ ] Packed hash in iOS equals 08a3d99fd90e6d3f8a4f4d626ebe299ea53080e235815b70d81e3edb5e7199fe
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 763082f4c5c700abd1dabdc3b3e8391e323dbc0f247fae87e3b335628f255540)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.132.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.132.0

- **Web / iPhone alignment, group 1** (owner decisions 20 Dec, `docs/WEB_IOS_ALIGNMENT.md`). P299: `parseHolidayDocument` returns `cancellationRequestedAt`. P31: `jobHiddenFromPerson`, `hiddenOperativeIdsAfterToggle` (web's job View page used exact ids). Row 1: `addUserDefaultLineManagers` seeds the adder for admins too; web Add user calls it. Row 2: web Edit user shows the Super Admin card for the organisation's creator (`isOrganizationSuperAdmin`). Row 3: `MATERIAL_CATALOGUE_CSV_LIMIT_TEXT`. Row 5: `accountTypeSyncState` flags nobody without a `members` map and finds a same-email account's entry. Switcher: `organizationIsTrial`, `organizationAccessBlocked` (trimmed, without case).

## New rulebook sections

- 1.132.0 — 2026-12-20

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
