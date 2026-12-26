# iOS follow-on — rulebook 1.191.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.190.0 → 1.191.0
Packed hash: e4441a6ae1359b1b9482851bb73e4f003c2547d40dd1817c83539d2a87280081
Rulebook sha256: ae54c758145dccf8295fedc4e092a1d3b431ff49169e4b7d4377d951483911a3
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 5d1b41e6742d7c57a3f4a24755e3ece09727f93b4ef2074b736ff29bf312036a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: isActiveHere, isSuperAdminHere, ownStaffRows, staffRowsActiveWrites
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/companyStanding.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/linkedRosterRow.ts, lib/canonical/orgMembership.ts, lib/canonical/orgRoster.ts, lib/canonical/ownCompany.samples.ts, lib/canonical/peopleAccess.ts, lib/canonical/peopleFilesAudits.samples.ts, lib/canonical/peopleFilesAudits.test.ts, lib/canonical/permissionLevels.ts, lib/canonical/superAdminChange.ts, lib/canonical/toolboxTalkIssuing.test.ts, lib/canonical/toolboxTalkIssuing.ts, lib/canonical/toolboxTalks.samples.ts, lib/canonical/userForms.ts, lib/canonical/weeklyReportTimesheets.test.ts, lib/canonical/weeklyReportTimesheets.ts
Done when:
- [ ] Packed hash in iOS equals e4441a6ae1359b1b9482851bb73e4f003c2547d40dd1817c83539d2a87280081
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 ae54c758145dccf8295fedc4e092a1d3b431ff49169e4b7d4377d951483911a3)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.191.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.191.0

Everything a company says about a person stays in that company (owner, 26 Dec: "Other than their email every single item for that user is specific to the organisation"): who its Super Admin is, whether somebody is active there, and their level there. Points 89, 90 and 97 of the owner's list. Also: a RAMS or toolbox talk somebody could not be told about.

- **One company never changes the other** (owner decision 26 Dec, points 89, 90, 97; §1, §11).
- Change Super Admin writes only the company that is passed on: `superAdminTransferWrites` leaves out the account of anybody whose own company is another one (`homeOrganizationId` on a row, new). Their membership here is written as before.
- `isSuperAdminHere` (new): somebody whose own company is another one is Super Admin here only as this company's creator. `editUserAccess` and `canChangeSuperAdmin` ask it with `organizationId`. Until now a Super Admin of another company, invited here or after passing this one on, could not be edited, given another level or deactivated here, and could not edit their own page here.
- `isActiveHere` (new): whether somebody is active is shown for the company that is open. Turned off here reads Inactive here; turned off in their own company does not read Inactive here. `ownStaffRows` (new) says which Operatives and Managers entries are theirs, for a manager who may not read the membership; `staffRowsActiveWrites` (new): Deactivate and Reactivate here reach those entries, the Managers entry too, and off and on again gives back exactly the entries that were on.
- New stored field `entriesTurnedOff` on `users/{uid}/orgMemberships/{orgId}`: the entries Deactivate here turned off, removed by Reactivate. Written by this company's admins only; the security rules allow it as they are, and an app that does not know it leaves it alone.
- A role and nothing else on a membership is the level here, also for the Super Admin of another company, who until now opened this company as an admin on screen.
- `accountTypeChangeWrites`: for somebody whose account names no company and who is on this company's list, the level goes on that list and the membership here, not on the account; together with the rest of the save in one batch, so both are stored or neither. `creatorUserId` is a new input.
- While it is not known who made this company, a mark of Super Admin counts: nobody is opened up before that is read.
- **A RAMS or talk somebody could not be told about** (§39): `toolboxTalkNotNotifiedText(count, { rams })`, and the website now shows it after a send, on the page of the job it was sent on.
- **The Weekly report reads their timesheet as the timesheet page does** (§7): `weeklyReportTimesheetInputs` takes `otherCompanyPerson` on a user, so the check line of a sheet signed by somebody of another company shows the amounts they signed, not today's rate here.
- Contract: new cases for `isSuperAdminHere`, `isActiveHere`, `ownStaffRows`, `staffRowsActiveWrites`, `superAdminTransferWrites`, `accountTypeChangeWrites`, `canChangeSuperAdmin`, `editUserAccess`, `toolboxTalkNotNotifiedText`, `weeklyReportTimesheetInputs`.

## iOS work for 1.191.0

Everything a company says about a person stays in that company (owner, 26 Dec: "Other than their email every single item for that user is specific to the organisation"): who its Super Admin is, whether somebody is active there, and their level there. Points 89, 90 and 97 of the owner's list. Also: a RAMS or toolbox talk somebody could not be told about.

For the first iPhone update after launch, unless a line says that the sync alone brings it.

**iPhone**

`Project Planner/Core/UserStore.swift` unless said otherwise. No screen or step changes for the person.

1. `transferSuperAdmin`: give each row `homeOrganizationId` = its `storedOrganizationId`, and add the signed-in person when `unfoldedRosterRows` does not hold them.
2. `isProtectedSuperAdmin` and the guard in `changeAccountType`: ask `isSuperAdminHere({ organizationId, creatorUserId, person })` with the stored organisation, not the mark on the account.
3. Every call of `editUserAccess` and `canChangeSuperAdmin`: add `organizationId` (the open company).
4. `accountTypeChangeWrites`: give the stored organisation of the person (blank when the account names none, never the open company in its place), `members`, and `creatorUserId`. Not known who made the company: read its document first, and change nothing when it cannot be read (the same before Deactivate). For an account that names no company put these writes in the same batch as the rest of the save.
5. The status shown on Manage Users, Managers, Operatives and Edit user for somebody of another company: `isActiveHere({ organizationId, person, membership, staffRows })`. An admin reads `users/{uid}/orgMemberships/{orgId}`; a manager may not, so give null and `staffRows` from `ownStaffRows({ organizationId, user, rows, users, emailClaims })` (`rows`: the Operatives and Managers entries together; `emailClaims`: email to users id from `userEmails`). `updateUserActiveStatus` already writes the membership; after it ask `staffRowsActiveWrites({ organizationId, homeOrganizationId, user, rows, users, emailClaims, membership, isActive, level })` with the membership and the entries as read now, and write its answer in one batch: `entries` on the Operatives and Managers entries (`isActive` and the write stamp only), and `membership` on their membership here (`set` as an update, `remove` as `FieldValue.delete()`). A manager may not read the membership: give null, and only entries come back. Do the same for the status changed in Edit user.
   - `entriesTurnedOff` on the membership is new: which entries Deactivate turned off, so that Reactivate turns on those and no others. Do not show or edit it, and never write a membership whole over it. No rules change.
   - Then leave `activeHere` out of `copyProfileToLinkedOperativeRow` (`linkedRosterRowProfileFields`): it turns on an Operatives entry that was off before.
   - Until this is done: Deactivate or Reactivate on the phone changes the membership, but not the entries (Edit user: an operative's Operatives entry only). Somebody turned off on the website and on again on the phone keeps their entries off, and reads Inactive to managers, until they are turned off and on again on the website, which gives back the noted entries.
6. A save of Edit user never sends `isActive` for somebody of another company.
7. The signed-in person in a company that is not their own is Super Admin only as its creator; ask again once the creator is known, and take nothing away before that. A membership that says a role and nothing else is their level.
8. RAMS sent for signatures: when a notice could not be written, `toolboxTalkNotNotifiedText(count, { rams: true })`; no change of screen until the owner has seen the words.
9. `Core/WeeklyReportTimesheetFeed.swift` `usersJSON`: add `otherCompanyPerson: true` to the row of somebody whose own company is another one (`ownCompanyIsAnother`), as step 5 of 1.189.0 does for the timesheet; without it the report's check line prices their signed sheet at today's rate.

**Android**

- `EditUserController.kt`, `EditUserScreen.kt`: `editUserAccess(viewer, target, { creatorUserId })` needs `organizationId` too.
- `DataModule.kt` (`accountTypeChangeWrites`, `userActiveWrites`): give the stored organisation, `members` and `creatorUserId`; steps 5 to 7 above are the same, with the note `entriesTurnedOff` of step 5.
- `ToolboxIssuer.kt`: after a RAMS is sent for signatures or to more people, `toolboxTalkNotNotifiedText(count, { rams: true })` when a notice could not be written; the talk wording is as it was.
- `WeeklyReportBuilder.kt` `timesheetUsers`: step 9.
- Read only by search; I did not follow every caller.

`minimumIosBuild` not needed.

**Answers changed on purpose, for an input that was valid before**

- `editUserAccess` and `canChangeSuperAdmin` with the new `organizationId`: a Super Admin of another company is not Super Admin here, unless they made this company. Without `organizationId` the answers are as before.
- `superAdminTransferWrites`: a row with `homeOrganizationId` of another company gives no write to that person's account; the membership is written as before.
- `accountTypeChangeWrites`: an account that names no company and is on this company's `members` list gets its level on that list and the membership, not on the account.
- `toolboxTalkNotNotifiedText(count)` without the new option is as before.

## New rulebook sections

- 1.191.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
