# iOS follow-on — rulebook 1.201.1

Generated 2026-12-27 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.201.0 → 1.201.1
Packed hash: 913f55c5517b110c0e1a2c879ddc21de9bdca8f8e4255175825b5fec59aa1bde
Rulebook sha256: e0d7335b3167051f5e64f652624ffc6d6adac9b4f25809b828a38a6a47812b63
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 71ff4e6924183859b48ed732e6c40c8ec8a69abb3db961158f9fee9d1d27089b
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: manageableOperative, visitingOperativesManagerAccess
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/visitingOperativesManager.samples.ts, lib/canonical/visitingOperativesManager.test.ts, lib/canonical/visitingOperativesManager.ts
Done when:
- [ ] Packed hash in iOS equals 913f55c5517b110c0e1a2c879ddc21de9bdca8f8e4255175825b5fec59aa1bde
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e0d7335b3167051f5e64f652624ffc6d6adac9b4f25809b828a38a6a47812b63)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.201.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.201.1

- **A manager with Operatives whose own company is another one** (§11, Android P968) is one rule: `visitingOperativesManagerAccess`, with `manageableOperative` for the account side of the security rules. The website and the iPhone each put the check together themselves. On the website nobody may do more or less than before; the iPhone takes it with its next sync. No security rules change.

## iOS work for 1.201.1

A manager with Operatives whose own company is another one: the check is one rule now, `visitingOperativesManagerAccess(viewer, person, { organizationId, creatorUserId })` → `{ visiting, editsName, editsQualifications }`. On the website nobody may do more or less than before; on the iPhone one thing changes with it (point 4).

**iPhone** (at its next sync; until then its own check goes on as today)

1. In `Core/UserStore+VisitingOperativesManager.swift` these fall away: both `visitsAsOperativesManager(…)`, the static `canEditNameAndQualifications(_:viewer:ownCompany:openCompany:)` with its own look at the role and the flags, and the wrapper `CanonicalBusinessEngine.operativesManagerWritesAccepted(…)`, which nothing else uses. The `visitsAsOperativesManager(_:)` with one argument has two more callers, which ask about `currentUser`, not `displayUser`: `UserStore+PeopleAccess.swift` (`&& !visitsAsOperativesManager(me)`) and `UserStore.swift`, who may change pay (`&& !visitsAsOperativesManager(writer)`). They ask the rule's `visiting` for that person.
2. `isVisitingOperativesManager` is the answer's `visiting` (person `NSNull()`). `canEditNameAndQualifications(_:opened:)` is `editsName && editsQualifications`. Keep the `!hasAdminAccess()` guard and asking for the `opened` row as well; no answer from the script counts as no for both.
3. What to pass:
   - viewer: `displayUser.permissionSubject` plus `id` and `homeOrganizationId` = `firebaseBackend?.sharedUserOrganizationId` (not `storedOrganizationId`: in a company they visit that is the open one).
   - person: `target.permissionSubject` plus `id` and `homeOrganizationId` = `target.storedOrganizationId`. Where the users document as stored is at hand, also `storedRole` and `storedPrivilegeFlags` (`isSuperAdmin`, `adminAccess`, `manager`, `operativeMode`: true where it is true or 1 at the top level or in `permissions`), because a read operative's `manager` is always off.
   - Either of them, where the own company is empty (the account names none, or a copy kept on the phone lacks it): also the open company's id as `organizationId`, as the website does. Without it the rule says no for an operative who may be changed today.
   - the options' `organizationId`: `currentOrganization?.firestoreDocumentId`; `creatorUserId`: `currentOrganization?.creatorUserId`.
4. One difference to know of: `isProtectedSuperAdmin` refuses everybody with a Super Admin mark. The rule refuses only the Super Admin of this company, as the website does (`isSuperAdminHere`, 1.191.0): an operative here who is Super Admin of their own company can then be opened for the name and the qualifications. `canOpenEditProfile` checks the mark first and has to ask the same, or that person stays closed.
5. `VisitingOperativesManagerTests.swift` calls the functions that fall away: `testTheRefusedDoorsAskTheSameQuestion` also looks for the words of the two callers in point 1. Point it at the rule, or at the contract samples of `visitingOperativesManagerAccess` and `manageableOperative`.

**Android**

- Build Edit user, the Operatives page and Home's "+" with this answer, and write no check of your own: `visiting` hides adding, switching off, deleting, pay, the line manager, the allowance and the contact details; `editsName` and `editsQualifications` open those two parts. A stored users document can be passed as it is (its `organizationId` is their own company), with `id`. Where it names no company, pass the open company's id as `organizationId`, as the website does. For somebody whose own company is another one, or whose account names none, the level, the switches and `isSuperAdmin` must be the ones they have in the open company (its own list decides, not the account): a manager here who is Super Admin of their own company is passed without that mark.

## New rulebook sections

- 1.201.1 — 2026-12-27

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
