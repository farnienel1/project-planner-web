# iOS follow-on — rulebook 1.179.0

Generated 2026-12-25 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.178.0 → 1.179.0
Packed hash: d51a0d573319c49775bf7a35310b04eed2d2b507ffcfde3b874e93601e4c0e99
Rulebook sha256: 6e875bcf15fc6b0832d091f150e5748ab4537ac704494a61ae598a45e514f398
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 3b5e5e6a1974fa533d4e97ec8dd97964c13137ef5fe5f83e37520d3e0a049d20
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: OWN_QUALIFICATION_REMINDERS_HEADING, accountForNewEntry, ownCompanyIsAnother, ownQualificationReminders, ownTimesheetPerPeriod, pruneTaskFilters, userDeleteRefusalText
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/clashCardEntries.ts, lib/canonical/clashRows.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/dailyOverviewPeople.ts, lib/canonical/deadlineFormOverNewer.ts, lib/canonical/homeCards.ts, lib/canonical/index.ts, lib/canonical/jobSpellingsAndOwnSheet.samples.ts, lib/canonical/jobSpellingsAndOwnSheet.test.ts, lib/canonical/linkedRosterRow.ts, lib/canonical/materialCutOffWarnings.ts, lib/canonical/operationsDocuments.ts, lib/canonical/orgLineManagers.ts, lib/canonical/orgSession.ts, lib/canonical/ownCompany.samples.ts, lib/canonical/ownCompany.test.ts, lib/canonical/ownQualificationReminders.ts, lib/canonical/ownRemindersAndFilters.samples.ts, lib/canonical/ownRemindersAndFilters.test.ts, lib/canonical/ownTimesheets.ts, lib/canonical/qualificationLibrary.ts, lib/canonical/staffAccess.ts, lib/canonical/superAdminChange.ts, lib/canonical/taskViewing.ts, lib/canonical/timesheetPayrollLines.ts, lib/canonical/twoPeopleSave.test.ts, lib/canonical/userDelete.ts, lib/canonical/weeklyReportData.ts
Done when:
- [ ] Packed hash in iOS equals d51a0d573319c49775bf7a35310b04eed2d2b507ffcfde3b874e93601e4c0e99
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 6e875bcf15fc6b0832d091f150e5748ab4537ac704494a61ae598a45e514f398)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.179.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.179.0

Four faults fixed on the website, and small rules the phones wait for. Hours, days and pay do not change for anybody.
- **Fixed. Two people attach a file to one deadline** (§23, P793): `deadlineFormOverNewer` takes `pickedFileName` and `pickedFileURL`, and names "file" when somebody else attached another file while the form was open. Before, saving again replaced theirs without a word. Without the new input it answers as before. Web `DeadlinePanels.tsx`, `ProjectDeadlinesSection.tsx`, `editForm.ts`.
- **Remembered task filters** (§34, P154): `pruneTaskFilters`, the rule of the website and the iPhone; where the two differ it has an input. Web `TaskList.tsx`, unchanged for the person, except that job ids match in any letter case.
- **"Qualification reminders" above a person's own tasks** (§34, P791; phones only): `ownQualificationReminders`, `OWN_QUALIFICATION_REMINDERS_HEADING`, the iPhone's words.
- **Fixed. Records an old iPhone stored under a job's id in capitals** (§1 "Job keys"; website): the job's material lines and its quote and order history now ask for every spelling (`jobIdQueryValues`), as the iPhone and Android do. An edit or a delete reaches the same document, which keeps its spelling. Web `materialProjectStore.ts`.
- **Fixed. The same records in the shared rules**: `materialCutOffWarningRows` warned "No materials" for a job whose lines are stored in capitals, and never warned for a job booked in capitals; now one row per job, under the job's own id. The job's name on double bookings, leave cover, a manager's booking, the Weekly report and a timesheet line is found in either spelling: before "Deleted job", "Unknown Project" or "Project". On the Weekly report those days now stand under their job; hours, days and pay stay the same; the project days total can move by 0.01 or 0.02, because it adds rounded job totals. A timesheet already signed keeps the name stored in it ("Unknown Project"). New `jobsByIdAnyCase`. Web: My Schedule, Home, the task link, the leave check, the double booking checks.
- **The day of a material line stored without one** (§28, P782): `parseMaterialLineDocument` answers the day it was added.
- **One sheet for each pay run on My Timesheets** (§8, P781): `ownTimesheetPerPeriod` and `newestFirstOwnIdLast`, moved from web as they were. Web `TimesheetsHub.tsx`, `timesheetStorage.ts`. The website lists what it listed.
- Variations, tasks, deadlines, RAMS, toolbox talks, site audits and the booking queries already read every spelling.
- **Fixed. A person whose own company is another one**: what fault 109 (1.174.0) left out (P796, §11), in the points below. Nothing changes for somebody of the open company, or for an account that names no company.
- **Delete user**: `userDeleteRefusal` answers `other_company` for a person of another company, given `organizationId` and the person's `homeOrganizationId`; the words are `userDeleteRefusalText`. Web `EditUserProfile.tsx` (no Delete button), `userStore.ts`.
- **Pay, mobile number and profile photo**: `homeCompanyEditRefusal` takes `privatePay` and `isSelf`. Pay is refused outside the own company while `privatePay` is not on for the open company; the mobile number and the photo always, but never for the person themselves. The same sentence, "Change this in Sam's own company." Web `userStore.ts`.
- **Their entry on the Operatives list here**: `linkedRosterRowProfileFields` takes `organizationId`, `homeOrganizationId` and `activeHere`, and no longer copies the status and pay of their account; Deactivate here also reaches the entry of a manager at home who is an operative here. The entry a first qualification makes takes neither (`qualificationRowCreateDocument` with `homeOrganizationId`, new `accountForNewEntry`). Web `userStore.ts`, `EditUserProfile.tsx`, `operativeRosterUtils.ts`.
- **Website only:** with private pay on, the rate of a person of another company is saved in the open company's records and no longer also stamps their account, which the server refused. The operative form asks before it saves the entry, so a refused save saves nothing.
- **Change Super Admin**: `superAdminSuccessors` takes `{ organizationId }` and leaves out people of another company. `canChangeSuperAdmin` is unchanged (with the owner). Web `EditUserProfile.tsx`, `DeleteAccountDialog.tsx`.
- New, for all of these: `ownCompanyIsAnother`.
- Nothing to deploy: no rule, index or function changes. No minimumIosBuild change.

## iOS work for 1.179.0

Four faults fixed on the website, and small rules for the phones. For the iPhone nothing is urgent except point 7, which goes with the sync. No screen, button or step changes. One new sentence, only for somebody whose own company is another one: "Sam's account belongs to another company, so it can only be deleted there."

Points 1 to 3: Tasks and deadlines. Points 4 to 6: a job's old records. Points 7 to 15: a person whose own company is another one (§11, P796); what 1.174.0 left out.

1. **"Qualification reminders"** (§34, P791): in `TasksDetailView.swift`, `qualificationExpiryBannerItems` becomes `ownQualificationReminders({ operatives, referenceIso, timeZone })`, given the same rows as today (operative mode only, `labourBookingIds`), and the heading reads `OWN_QUALIFICATION_REMINDERS_HEADING`. `text` is the line under the title. Same rows, same words; new is that two that expire on one day stand by name.
2. **Remembered task filters** (§34, P154): `TaskViewingRulebook.pruned` becomes `pruneTaskFilters(filters, { loaded, locations, creators, personKeys })`, for `TasksDetailView.swift` and `ProjectDetailView.swift` (`pruneJobRememberedFilters`). To stay as it is today: `loaded` is `visibilityReady` / `jobTaskVisibilityReady`, `locations` are `locations(jobs)`, `creators` those of the filter options on that page, `personKeys` as now. Without an answer from the script keep the filters. Ask when the page has loaded, as today. Do not take the website's way for "Assigned to", "Assigned by" or asking at every change yet (with the owner).
3. **A file two people attached to one deadline** (§23, P793): nothing yet, because the iPhone keeps nothing over a newer copy. When `DLEditDeadlineScreen` takes `deadlineFormOverNewer` (hand-off v1.169.0), pass the picked file's name as `pickedFileName` as well, and where it is stored as `pickedFileURL` once it is uploaded.
4. **A job's id in capitals** (§1 "Job keys"): the website now reads material lines and orders of every spelling, as `JobKeys.queryValues` does. Nothing to do. `materialCutOffWarningRows`, `operativeClashRows`, `managerClashRows`, `leaveCoverageRowsForDays`, `managerSiteBookingDisplayTitle`, `homeUpNextManagerRowText`, `weeklyReportFigures` and `timesheetPayrollLines` find such a job by themselves after the sync: the job's name instead of "Deleted job", "Unknown Project" or "Project". Hours, days and pay stay the same. A timesheet already signed keeps the name stored in it.
5. **The day of a material line** (§28, P782): `parseMaterialLineDocument` answers `dayKey` also for a line stored without a day: the day it was added. In `FirebaseBackend.materialItem` the steps after `dayKey` (`dateMs`, `addedAtMs`) can go. Keep today's date for a line with no date at all (with the owner).
6. **One sheet for each pay run on My Timesheets** (§8, P781): `ownPeriods` and `aliases` in `MyTimesheetsHubView` (`InvoicingView.swift`) can become `ownTimesheetPerPeriod(sheets, userId)`. Each sheet is `{ userId, weekStart, startDayKey, endDayKey }` plus what you need back: `userId` is the answer of `ownSheetUserId` (a sheet without one stays out, as today), `weekStart` the start of `startDayKey` in epoch ms, so two sheets of one pay run have the same one and the present login's is listed, as today. Keep reading and remembering every sheet as now. The rare cases where the website answers differently are with the owner; do not take the website's way for them yet.
7. **Do this with the sync:** `Core/Rulebook+OrgLineManagers.swift` `homeCompanyEditRefusal(...)` gets `privatePay` (`SecuritySwitchContext.privatePay` of the open company) and `isSelf` (the signed-in person changes their own profile). Without `privatePay` the script now refuses pay outside the person's own company also where private pay is on.
8. **Pay** (§11): `otherCompanyEditRefusal(of:changedFields:)` in `UserStore.swift` is also asked before a pay save: the day rate and hourly rate, `updateUserEmploymentType`, `updateOperativeProfileFields`. In `ManageUsersView.swift` `accountFieldsChanged` also names `payBasis`, `dayRate`, `hourlyRate`, `employmentType` and `mobileNumber` when they changed, so the whole save is refused before anything is written.
9. **Mobile number**: the same in `updateUserIdentityProfile` (`mobileNumber`, only when it changed). `updateOwnMobileNumber` stays as it is.
10. **Photo**: `updateUserProfilePhoto(for:image:)` asks before the upload, with `profilePhotoURL`; `isSelf` from My Profile. The sentence shows where a failed upload shows today.
11. **Delete user**: `userDeleteRefusalMessage(targetUser:actingUser:)` gives the script `organizationId` (the open company) in the options and `homeOrganizationId` (`storedOrganizationId`) with the person, and shows `userDeleteRefusalText(refusal, firstName)`. The delete buttons hide by themselves through `canDeleteUser`. Deactivate stays.
12. **Their entry on the Operatives list**: `linkedRowCopy` and `copyProfileToLinkedOperativeRow` give `linkedRosterRowProfileFields` `organizationId` and `homeOrganizationId`, and `activeHere` only from Deactivate, Reactivate and a save that changed Active. `updateUserActiveStatus` does not copy to the entry today; call the copy there. For somebody of another company the entry then keeps its own status and pay. The first guard of `linkedRowCopy` (`saved.permissions.operativeMode`) reads the level at home: for them it is `organizationLevelFor` of the open company, so that Deactivate also reaches a manager at home who is an operative here.
13. **Change Super Admin**: `superAdminTransferCandidates` leaves out people whose own company is another one: `superAdminSuccessors(roster, currentUserId, { organizationId })`, or `ownCompanyIsAnother({ organizationId, homeOrganizationId })` on the list as it is. `transferSuperAdmin(to:)` checks it again. Who may pass it on stays as it is (with the owner).
14. **A new entry**: `ensureOperativeProfileForAppUser` (`UserStore.swift`) takes the account's day rate; for somebody whose own company is another one leave it out (`accountForNewEntry`, or `qualificationRowCreateDocument` with `homeOrganizationId` in `person`).
15. Nothing for the VAT and UTR numbers and for Active as it is shown (with the owner, after launch).

An account that names no company answers as before everywhere: give `homeOrganizationId` as stored, never the open company in its place.

`minimumIosBuild` not needed.

For Android, the same rules:

- **"Qualification reminders"** (P791): above the tasks of somebody in operative mode, over every `operatives` row of their account (`bookingIdsForAccount`), as `qualificationExpiryRows` takes them. Draw `title` and `text` in the order given, under `OWN_QUALIFICATION_REMINDERS_HEADING`; an empty list draws nothing. `referenceIso` is now, `timeZone` the company's.
- **Remembered task filters** (P154): ask `pruneTaskFilters(filters, { loaded, locations, creators, personKeys })` with the answer of `parseTaskFilters`, and remember what it answers. `loaded` is true only when the tasks, projects, small works, the Managers and Operatives rows and the roster have all come from the server. `locations` is every job, `creators` the list of `taskFilterOptions`. Three choices are with the owner; until then leave `personKeys` out (nothing is dropped that the website keeps), give the `creators` of every task the person can see, and ask at every change, as the website does.
- **A file two people attached to one deadline** (P793): give `deadlineFormOverNewer` the picked file's name as `pickedFileName`, null for none, and, once this form has uploaded it, the `fileURL` it is stored under as `pickedFileURL`; upload it once however often Save is pressed. The message then names "file" by itself, and not for a file that an earlier save of this form stored without an answer.
- **A job's id in capitals**: Android already reads every spelling. The functions under 4 find the job by themselves.
- **The day of a material line** (P782, known issue 820): show the line on `dayKey` of `parseMaterialLineDocument`, with the company's time zone. A line that still has none stores no date at all; keep what Android does now (with the owner).
- **One sheet for each pay run on My Timesheets** (P781, known issue 819): list the answer of `ownTimesheetPerPeriod(sheets, currentUserId)`, given the latest version of each sheet, `userId` (else the id its document id names), `weekStart` in epoch ms and the day keys of `resolveTimesheetPeriod`. The sheet of the old login for the same pay run is then no longer listed, as on the website and the iPhone; it is not changed or removed.
- **Edit user**: `homeCompanyEditRefusal` takes `privatePay` and `isSelf`. While private pay is on for the open company the pay boxes of a person of another company can be changed again; while it is off they are read only or the save shows the sentence. The mobile number and the photo stay read only there, or show the sentence. On the person's own profile both can be changed, in any company.
- **Delete user**: give `organizationId` and `homeOrganizationId`; hide the button when `canDeleteUser` is false, and show `userDeleteRefusalText` where a refusal has words.
- **Operatives entry**: give `linkedRosterRowProfileFields` the account as it is stored, with `organizationId`, `homeOrganizationId` and, only when this save changed the person's status in the open company, `activeHere`. Then the app's own handling of status and pay before the call can go. Copy when they are an operative in the open company, whatever their level at home.
- **A first qualification**: give `qualificationRowCreateDocument` the person's `homeOrganizationId`; the new entry of somebody of another company then starts active and with no rate.
- **Pay with private pay on**: for somebody of another company write the open company's pay records only, never their account, not even `updatedAt` or `updatedBy`.
- **Change Super Admin**: `superAdminSuccessors` with `{ organizationId }`. The row for a creator whose own company is another one stays as it is now (with the owner).

## New rulebook sections

- 1.179.0 — 2026-12-25

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
