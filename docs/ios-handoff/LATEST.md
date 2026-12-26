# iOS follow-on — rulebook 1.197.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.196.1 → 1.197.0
Packed hash: cb114464a3426992eebeb7f78504784299c23cbd6d9574ea830afd700ec6feb1
Rulebook sha256: 46e9fb91939265c04a778bf98713585051fa91c4f0e448dfee1f27a18112ff7a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f68377a75576ffeeb3dce90da04c943788ead79273b0ed4dbbbfd7afde7f57a6
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: jobTypeDeleteRefusal
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/androidAnswers.samples.ts, lib/canonical/androidAnswers.test.ts, lib/canonical/androidScreenChecks.samples.ts, lib/canonical/androidScreenChecks.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/operationsDocuments.ts, lib/canonical/ownCompany.test.ts, lib/canonical/peopleAccess.ts, lib/canonical/permissionLevels.ts, lib/canonical/superAdminChange.test.ts, lib/canonical/superAdminChange.ts, lib/canonical/timesheetEntryEvidence.ts, lib/canonical/timesheetOwnerSign.test.ts, lib/canonical/timesheetOwnerSign.ts, lib/canonical/timesheetPeriod.ts, lib/canonical/timesheetSnapshot.ts
Done when:
- [ ] Packed hash in iOS equals cb114464a3426992eebeb7f78504784299c23cbd6d9574ea830afd700ec6feb1
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 46e9fb91939265c04a778bf98713585051fa91c4f0e448dfee1f27a18112ff7a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.197.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.197.0

Two of the owner's points on every app, Super Admin only to an account that can take it, and one security rule.

- **A timesheet you sign yourself is closed once it is exported** (§8, point 53): price work and expenses, with their evidence, can no longer be added, edited or deleted. The page says "This timesheet has been exported — add it to your next timesheet." beside the grey buttons; before, the form opened and the save was refused. Signed but not exported stays open. `timesheetOwnerCanAddExtras`, `canEditTimesheetEntry`.
- **Why a job type is not deleted** (§1, point 132): new `jobTypeDeleteRefusal`. A standard job type, or one a job still has, is no longer taken off and then back again without a word.
- **Super Admin is not offered to somebody whose account names no company** (§11, Android P950). Somebody who is only on a company's own list was offered in both lists, and the change then failed: the security rules let an admin write only an account that names their company. With `organizationId`, `superAdminSuccessors` and `superAdminPromotable` leave them out, and `superAdminTransferWrites` answers null for them, as for a ghost. New on a roster row: `accountNamesNoCompany`, true only when the app has read `users/{uid}` and found no company on it; without it everything is as before. Such an account of the previous creator, or a second one on the new Super Admin's email, no longer makes the change fail: it is left alone. The signed-in person's own second account is not offered either, and of several accounts on one email the first of this company decides, the people list first. `accountTypeChangeWrites` no longer writes a second account that names no company. Web `siteAuditStore.ts`, `userStore.ts`, `DeleteAccountDialog.tsx`, `EditUserProfile.tsx`.
- Firestore rules: an account's list of logins from before does not take an account somebody has signed up with (§16). Rules deploy needed; no index, Storage or Functions change; nothing for iPhone or Android to do.
- Contract: cases for `timesheetOwnerCanAddExtras`, `canEditTimesheetEntry`, `jobTypeDeleteRefusal`, `superAdminSuccessors`, `superAdminPromotable`, `superAdminTransferWrites`, `accountTypeChangeWrites`. Tests: `tests/linkedIds.rules.test.ts`, `tests/fullDocuments.rules.test.ts` (new: people with every field filled in).

## iOS work for 1.197.0

Points 53 and 132 on every app, Super Admin only to an account that can take it, one security rule.

**Take the packed script, the contract file and the rulebook with the next sync, as usual.** For the iPhone app that launches (owner, 26 Dec), not for an update after it.

**iPhone**

1. Point 132: `Core/Rulebook+OperationsDocuments.swift` `jobTypeStays` calls `jobTypeDeleteRefusal(name, onJobs)` (`onJobs`: `jobTypesRecoveredFromJobs`) and shows its `title` and `message`; its own two sentences (`JobTypeStays.message`) go. Ask `Delete "X"?` first, then say why, as the website does.
2. Point 53: nothing to change on the page. `TimesheetOwnerChange.exportedLock` can go once `timesheetOwnerCanAddExtras` and `canEditTimesheetEntry` are given `exportedAt` and `invoiceGeneratedAt` as stored.
3. Change Super Admin and Delete my account: as under "The lists for Super Admin".

**Android**

1. Point 53: give `timesheetOwnerCanAddExtras` and `canEditTimesheetEntry` the sheet with `exportedAt` and `invoiceGeneratedAt` as stored. Grey buttons with `message` beside them, no "Edit" or "Delete" when not allowed.
2. Point 132: ask `Delete "X"?`, then `jobTypeDeleteRefusal(name, jobTypesRecoveredFromJobs(jobs))`; when it answers, show `title` and `message` with "OK" and delete nothing.
3. P950: as under "The lists for Super Admin".

**The lists for Super Admin** (both apps): give `superAdminSuccessors` and `superAdminPromotable` the people list (`rosterPeople`) and AFTER it every other account of the company, never in the order the database gives: of several accounts on one email the first of this company decides. `superAdminTransferWrites` and `accountTypeChangeWrites` get every account once. All rows with `accountNamesNoCompany`.

**When the jobs cannot be read** (point 132): delete nothing and show `OFFLINE_ONLINE_ONLY_MESSAGE`.

**`accountNamesNoCompany` on a roster row** (both apps): true when the stored `users/{uid}` was read, exists, and `documentOrganizationId(organizationId)` of the value as stored is null (before the open company is filled in for the screen). Leave it out in every other case: not read, read refused, an older copy that did not keep it. Work it out again on every read. When `superAdminTransferWrites` is null, say the change was not made and write nothing.

**Answers changed on purpose**

- `timesheetOwnerCanAddExtras(sheet, { selfSigned: true })` and `canEditTimesheetEntry(sheet, { viewerIsOwner: true, selfSigned: true })` on an exported sheet: `{ allowed: false, message }` with "This timesheet has been exported — add it to your next timesheet." (was allowed). A time an old invoice left within a minute of `invoiceGeneratedAt` is no export. With `selfSigned: false` too, when no line manager has signed it (somebody who signed it themselves and has a line manager since); after a line manager's signature the answer is as before.
- `superAdminSuccessors`, `superAdminPromotable`: of several accounts on one email the first that is of this company decides, also when it cannot take over (before: the first that could). The people list alone, one row per email, gives the answers of before. `superAdminSuccessors`: another account on the signed-in person's own email is left out.
- `accountTypeChangeWrites` with `accountNamesNoCompany: true` on a second account: no write to it, only its entry on `members`. With `accountNamesNoCompany: true` on a row (new, optional): left out of both lists, null from `superAdminTransferWrites`, no write to such an account.
- New: `jobTypeDeleteRefusal`. No new field inside an existing answer.

**Firestore rules** (§16): an account's list of logins from before does not take an account somebody has signed up with. The apps never offer one.

## New rulebook sections

- 1.197.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
