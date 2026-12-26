# iOS follow-on — rulebook 1.186.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.185.0 → 1.186.0
Packed hash: b844bee4b60a02617067ed8543c1edaeef1a3c3b4aa1bdf0e77c8e4245d319aa
Rulebook sha256: c6094aaa5504d4775f9d0d953eefe562b2a193548591372172979cd659b6cde0
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: e6cc23db443241286cdb3bc475a095688f909c58e3fae4f186633ab0ebbea228
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE, CLAIM_REPORT_NOT_SAVED_MESSAGE, CLAIM_REPORT_UNKNOWN_MESSAGE, FILE_REPORT_NOT_SENT_MESSAGE, FILE_REPORT_UNKNOWN_MESSAGE, USERS_ON_ONE_EMAIL_TEXT, USERS_ON_ONE_EMAIL_TITLE, USER_DELETE_LOOK_BACK_LIMIT, accountIdKeys, accountNameKeys, annualLeaveAdjustmentSaveMessage, fullNameKey, newEmailRefusal, newRecordSaveOutcome, otherAccountsOnEmail, otherPeopleOnEmail, userDeleteLeftMessage, userDeleteLookBack, userDeleteStepOutcome, usersOnOneEmail, usersOnOneEmailDays, usersOnOneEmailPersonText
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/accountsLinksNotices.samples.ts, lib/canonical/accountsLinksNotices.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/lostAnswer.samples.ts, lib/canonical/lostAnswer.test.ts, lib/canonical/lostAnswer.ts, lib/canonical/peopleAccess.ts, lib/canonical/personIdentity.ts, lib/canonical/sameEmailAccounts.ts, lib/canonical/userDelete.ts, lib/canonical/usersOnOneEmail.ts, lib/canonical/weeklyReportSections.ts, lib/canonical/weeklyReportTimesheets.test.ts
Done when:
- [ ] Packed hash in iOS equals b844bee4b60a02617067ed8543c1edaeef1a3c3b4aa1bdf0e77c8e4245d319aa
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 c6094aaa5504d4775f9d0d953eefe562b2a193548591372172979cd659b6cde0)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.186.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.186.0

One email is one user within a company, a save whose answer was lost is looked up before anything is said, and no report is made from half-loaded information.

- **Within one company an email belongs to one user** (§11, P776, owner 26 Dec): Edit user refuses a new email that is empty, not an address or somebody else's in the company, and when it cannot be checked. Nothing is written then. The same email in another company is fine. `PERSON_IDENTITY_RULE.emailChecks` is on for every app. Somebody with the same full name who has signed in counts too. New `newEmailRefusal`, `otherAccountsOnEmail`, `PERSON_IDENTITY_MESSAGES.emailUnread`.
- **Two people who already share an email** (§11, P812, the rest): deleting one leaves the other's Operatives and Managers rows, bookings, open invitation, claim and jobs; also when somebody deletes their own account. Saving one takes neither the claim nor the name of the other. Whose a row is: an id on it, then the full name on it, then the company's claim. An old invitation of the deleted person is not somebody else. `userDeleteWrites`, `personRosterRowBelongs` and `jobManagerRemovalWrites` take `accounts` and the rows' names; without `accounts` they answer as before. New `otherPeopleOnEmail`.
- **Data health, "More than one user on one email"** (§11): new `usersOnOneEmail`, `usersOnOneEmailDays`, `usersOnOneEmailPersonText`, with the bookings of the last 60 days and those to come. Read only.
- **Extra leave days are never added twice** (§1, §4.4, point 35): new `newRecordSaveOutcome`, `annualLeaveAdjustmentSaveMessage`, `ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE`. When the answer to a save is lost, the app looks at the server before it says anything, and a second press writes the same adjustment. An answer that came too late to be seen is given to the next press, however much later, which adds nothing and says so (`kept`), and a form with something else typed in it stays open.
- **The same for saved price work, expenses and overtime reports, and for "Report a problem with this file"** (§24, §25, §26): `CLAIM_REPORT_NOT_SAVED_MESSAGE`, `CLAIM_REPORT_UNKNOWN_MESSAGE`, `FILE_REPORT_NOT_SENT_MESSAGE`, `FILE_REPORT_UNKNOWN_MESSAGE`.
- **"Delete user" no longer says failed when the person is gone** (§11, point 36): new `userDeleteLookBack`, `userDeleteStepOutcome`, `userDeleteLeftMessage`. The delete carries on with the same plan, and a second press finishes what is left. What is deleted did not change.
- **No report from half-loaded information** (§7, point 9): `reportReadsCheck` takes `settingsFailed`, `operativesFailed` and `subcontractorsFailed`; the Payrun Snapshot also stops when bookings, jobs, company settings or the operatives list did not load. Old callers read as before.
- **Deploy:** nothing. No rules, index or function change; no migration. No pay figure and nothing about who sees what changes. Older app builds that do not pass the new inputs get the answers they got. `minimumIosBuild` not needed.

## iOS work for 1.186.0

One email is one user within a company; a save whose answer was lost is looked up first; no report from half-loaded information. The sync alone changes one thing on the iPhone: Edit user refuses an email a colleague in the same company has, when the app asks `personIdentityWrites`. For the first update after launch.

**iPhone**

1. **Edit user.** The new script refuses by itself once an app calls `personIdentityWrites`. An app that saves the email its own way must ask `newEmailRefusal({ person, before, next, sameEmailAccounts, emailClaimUserId, emailUnread })` first and write nothing when it answers. Give the accounts with first name, surname, `formerUserIds` and `passwordSet`: one that has signed in refuses the email whatever its name, and `passwordSet` left out counts as signed in. Give `staffRows` with their names and links.
2. **Read, from the server:** `users where organizationId ==`, the company document (`members` keys and `creatorUserId`), `users/{id}` of those not in the first list, and `organizations/{orgId}/userEmails/{email}`. A refused read of one member (permission-denied) is not a failure: keep the id without an email, or with the address when the claim names it. Any other failure is `emailUnread`.
3. **Delete.** Pass `accounts` (every account, unfolded, with its names and `passwordSet`, the deleted person's too), `emailClaimUserId` and `user.passwordSet` to `userDeleteWrites`, and the first two to `jobManagerRemovalWrites`. Give every Operatives and Managers row with its name fields (`firstName`, `surname`, `lastName`, `name`, `displayName`): a row with no link is told by its name, and only then by the claim. Give each account on the email the company's own name for them too (`companyName`, from `memberNames`), and pass `ownAccountDelete: true` when somebody deletes their own account: then only what is the other's stays. iPhone: `UserStore.swift` `userDeleteInput` passes `roster` and no claim, so with two people on one email it deletes the bookings of both. `Rulebook+FormerPeopleWrites.swift` `PersonRosterRows.belongs` is a second copy of `personRosterRowBelongs`: call the rulebook's instead.
4. **Data health** has no iPhone screen; nothing to build unless the owner asks.
5. No flow on the iPhone changes besides the refusal words on Edit user and what a delete leaves alone.
6. `FirebaseBackend+AnnualLeaveAdjustments.swift` `addAnnualLeaveAdjustment` makes a new UUID for each press: make the id once for the form, read back by `userId` from the server, use `newRecordSaveOutcome` and `annualLeaveAdjustmentSaveMessage`. Keep the id until the answer was seen: one that comes after the wait, with the form closed, is kept with the id until the next press, which gets it, writes nothing and passes `kept` to the message, and only then dropped (§1). When the open form holds something else by then, pass `typedSince` and leave it open. No screen, button or step of the iPhone changes.
7. `FirebaseBackend+FileReports.swift` `submitFileReport`, `FirebaseBackend+Overtime.swift` (saved overtime report), `FirebaseBackend+PayeClaims.swift` (saved claim report): the same with their own words. Here a late answer is kept until the next press of the same report, however long.
8. `UserStore.swift` `deleteUser`: `userDeleteLookBack` / `userDeleteStepOutcome` after a refused step, carry on with the same plan, keep the unfinished plan for a second press, `userDeleteLeftMessage`.
9. Weekly report: the search found no `reportReadsCheck` in the iPhone app, so the whole of §7 "Built only from complete reads" is owed there, with the three new inputs. `PayrunSnapshotView`: stop when bookings, jobs, settings or operatives did not load.

**Android** (points 1 to 3 above, and)

1. Replace the private rule in `savedOrRefused` / `holds` and `UserDeleter.settled` / `isDone` with `newRecordSaveOutcome` and `userDeleteLookBack` + `userDeleteStepOutcome`; the words from `annualLeaveAdjustmentSaveMessage` and `userDeleteLeftMessage` (Android's own words go).
2. Saved claim and overtime reports and file reports (`OvertimeActions`, `FileReporter`, the claim report save): use the same rule, with the late answer kept as in iPhone points 6 and 7; Android has these open as a known issue. The same for `savedOrRefused` when the leave form is closed before the answer comes.
3. `WeeklyReportGenerator`, `PayrunSnapshotData`: pass `settingsFailed`, `operativesFailed`, `subcontractorsFailed` to `reportReadsCheck`.

`minimumIosBuild` not needed: no stored field changes its meaning, and an older build gets the answers it got.

## New rulebook sections

- 1.186.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
