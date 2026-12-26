# iOS follow-on — rulebook 1.188.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.187.0 → 1.188.0
Packed hash: 07978cc0525f78c73ee2ef7d780dd3a60c4b58676a8bbc9844b1916162aaa3a9
Rulebook sha256: 470514c1205e127654cef1b16415512ea0e7196aca7dfae5e97829982e48253b
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: da674228c9bdad7f53490eaf618910afef9ab6cfc5cdec1fa51c9d0a98604249
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: QUALIFICATION_ROW_ASK_ADMIN_MESSAGE, TOOLBOX_TALK_PDF_PAGE, USER_DELETE_ROWS_UNREAD_MESSAGE, addUserLeaveDaysCheck, deadlineReminderRowsToDelete, editSlotBreakWarningHours, homeQuickActionTitle, jobRecordIds, jobRecordRows, newTaskJobs, parseRemovedQualification, payeRangeButtonLabel, qualificationLibraryDelete, qualificationWasRemoved, superAdminChangeQuestion, taskJobLocation, toolboxTalkPdfLayout, toolboxTalkPdfSignatureRef
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/accountsLinksNotices.samples.ts, lib/canonical/accountsLinksNotices.test.ts, lib/canonical/androidLastPages.samples.ts, lib/canonical/androidLastPages.test.ts, lib/canonical/androidSignOffAndDelete.samples.ts, lib/canonical/androidSignOffAndDelete.test.ts, lib/canonical/androidWaitingScreens.test.ts, lib/canonical/annualLeaveBalance.ts, lib/canonical/bookingCancelledNotice.ts, lib/canonical/bookingLeaveNotices.ts, lib/canonical/bundleEntry.ts, lib/canonical/clashCardEntries.ts, lib/canonical/clashRows.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/deadlineReminderRows.ts, lib/canonical/editBookingSlot.ts, lib/canonical/homeQuickActions.ts, lib/canonical/index.ts, lib/canonical/jobRecordIds.ts, lib/canonical/jobSpellingsAndOwnSheet.test.ts, lib/canonical/launchJ.samples.ts, lib/canonical/leaveDecisionPeerNotices.test.ts, lib/canonical/leaveDecisions.ts, lib/canonical/listsAndWords.samples.ts, lib/canonical/listsAndWords.test.ts, lib/canonical/materialCutOffWarnings.ts, lib/canonical/navigation-pages-samples.json, lib/canonical/navigationPages.ts, lib/canonical/noticesAndAccess.samples.ts, lib/canonical/noticesAndAccess.test.ts, lib/canonical/notificationRecipients.ts, lib/canonical/organisationRoleCounts.ts, lib/canonical/payePages.ts, lib/canonical/peopleSearch.ts, lib/canonical/personIdentity.ts, lib/canonical/personIdentityUnread.test.ts, lib/canonical/qualificationLibrary.ts, lib/canonical/siteAuditLists.ts, lib/canonical/staffAccess.ts, lib/canonical/starterQualificationLibrary.ts, lib/canonical/superAdminChange.test.ts, lib/canonical/superAdminChange.ts, lib/canonical/taskViewing.ts, lib/canonical/timesheetManagerChanges.ts, lib/canonical/timesheetOwnerSign.test.ts, lib/canonical/toolboxTalkIssuing.ts, lib/canonical/toolboxTalkPdfLayout.ts, lib/canonical/toolboxTalkSigning.test.ts, lib/canonical/toolboxTalkSigning.ts, lib/canonical/uploadsAndWords.samples.ts, lib/canonical/uploadsAndWords.test.ts, lib/canonical/userDelete.ts, lib/canonical/userForms.ts, lib/canonical/variationSaves.ts
Done when:
- [ ] Packed hash in iOS equals 07978cc0525f78c73ee2ef7d780dd3a60c4b58676a8bbc9844b1916162aaa3a9
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 470514c1205e127654cef1b16415512ea0e7196aca7dfae5e97829982e48253b)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.188.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.188.0

Thirty of the smaller faults of the owner's list of 26 Dec: notices and who sees what; lists, search and buttons. A name saved while the email could not be checked no longer reaches a colleague's row.

- **Notices.** A manager booked by somebody else is told (66). Deadline reminders are made on the website too, and a moved deadline is reminded on its new day (67). People asked to sign a RAMS are told, when somebody presses "Send for signatures" (69). A job's manager stored under an old login is told about a new variation (78). Every request to cancel leave, and every answer, is told (80). Every deleted operative is told, and a delete stops when the person's staff records cannot be read (81). "Quick add client" on the website tells the other admins (82).
- **Access.** The company's founder gets every page (73). On the website: only admins set a start date (76); an operative is offered only the material lines they added (77); a manager who adds operatives only sees "Add operative" (83); a material an admin types on a job joins the catalogue (84); Edit user and the Operatives form refuse an empty trade, "Other" without a name included (85).
- **New:** `homeQuickActionTitle`, `USER_DELETE_ROWS_UNREAD_MESSAGE`, `deadlineReminderRowsToDelete`. **Changed input:** `deadlineReminderRowPlan` (`nowMs`, `previous`, `stored`; each row also says `ifTaken`); `bookingCreatedNotice` and `bookingCreatedNotices` (`place`); `holidayRequestNotice`, `holidayDecisionNotice`, `leaveDecisionPeerNotices` (`cancellationRequestedAtMs`); `lineManagerPeerNoticeKey` (`leave.cancellationRequestedAtMs`); `ramsSignatureWrite` (`earlierTry`); `ramsSignatureRows` (`ramsDocument.title`, answers `notices`); `toolboxTalkAddRecipientsRows` (`issue.ramsDocumentId`); `jobManagerUserIds` (`formerUserIds`). `operativeDeletedNotice` loses `newRowEachTime`, and its row ids are null. All new inputs are optional.
- Change Super Admin lists people by name and asks first (`superAdminSuccessors`, `superAdminChangeQuestion`); also in Delete account.
- A deleted ready-made qualification stays deleted (`qualificationLibraryDelete`, `parseRemovedQualification`, `qualificationWasRemoved`).
- The toolbox talk banner no longer counts talks that are not published (`toolboxTalksToSign`: `bannerCount`, `bannerText`). `openCount` is as it was.
- Days of leave a year: more than 365 is refused everywhere with one message (`addUserLeaveDaysCheck`, `annualLeaveDaysPerYearCheck`); the guided set-up also refuses 0, as Settings does. A person may have 0.
- "Photos" on a job's site audits counts items with a photo.
- Old material lines and orders of a job with an unusual id show on the website (`jobRecordIds`, `jobRecordRows`).
- My Qualifications tells an operative with no staff entry at the start (`qualificationRowPlan`).
- User roles counts active people and says "1 manager" (`organisationRoleCounts`).
- Sign in shows every problem at once.
- A clash says the real times (`clashTimeText`, `operativeClashRows`, `managerClashRows`, `clashCardEntry`).
- An Evening keeps its word when only its break is changed (`editSlotSave`); the lunch warning is asked as before (`editSlotBreakWarningHours`).
- The material cut-off warning counts the lines an old iPhone filed under another id of the job (`materialCutOffWarningRows` with `jobRecordRows`).
- The price work and expenses row stays when all of it was declined (`timesheetTotalsShown.extrasShown`).
- The custom range's button names its page (`payeRangeButtonLabel`).
- One toolbox talk PDF for every app (`toolboxTalkPdfLayout`, `toolboxTalkPdfSignatureRef`).
- The rate filter finds exactly what was typed, and Pending has no idle filters (`peopleFilter`, `PEOPLE_FILTER_SHEETS.*.pendingFields`; phones only).
- The jobs "New task" offers are a shared rule (`newTaskJobs`, `taskJobLocation`).
- A name saved while the email could not be checked goes only to the Operatives and Managers rows with an id or the full name of that person, so a colleague on the same address is never renamed (`personIdentityWrites` with `emailUnread`; found by the Android review).

Deploy: nothing (no Firestore or Storage rules, index or Cloud Function). `minimumIosBuild`: not needed.

## iOS work for 1.188.0

Thirty of the smaller faults of the owner's list of 26 Dec: notices and who sees what; lists, search and buttons. A name saved while the email could not be checked no longer reaches a colleague's row.

For the first iPhone update after launch, unless a line says that the sync alone brings it.

**iPhone, part c**

Nothing was changed on the iPhone. For later, after the sync:

1. **66.** After `FirebaseBackend.saveManagerSiteBooking` (`FirebaseBackend.swift` ~9116) write `bookingCreatedNotices` with `place`. Never for one's own booking; a move onto a job sends what it sends today. `notifyBookedUsers` (~546) words its own notice; use the rulebook's rows.
2. **69.** `ProjectHealthSafetyView.issueRams` must write the `notices` of `ramsSignatureWrite` as given (id, title, message), not through `notifyToolboxTalkIssued` (`NotificationService.swift` ~905 to 962). Pass `earlierTry` in `RulebookToolboxChange.ramsSignatures` (`Rulebook+ToolboxTalks.swift` ~81).
3. **73.** Pass `organizationSuperAdmin` where it is missing. A founder without the mark then also gets Managers and Sub contractors.
4. **78.** `notifyTaskCreated` (`NotificationService.swift` ~1025) asks for `permissions.operativeMode`; use `taskCreatedNotices`. Pass `formerUserIds` in the accounts of `jobManagerUserIds` for notices only, never where a job is saved.
5. **80.** The refusal already has the time of the request in its id. The request (`holidayCancellation|{id}|{approver}`, ~1192) and the rows to the other line managers do not: pass `cancellationRequestedAtMs`.
6. **81.** `notifyOperativeDeleted` (~685) has the fixed key `operativeDeleted|{userId}`: give each row a new id, and send it only once the account is gone (`UserStore.swift` ~3094). Stop the delete with `USER_DELETE_ROWS_UNREAD_MESSAGE` when the Operatives or Managers rows cannot be read.
7. **83.** Already so (`HomeView.swift` ~1072); it can call `homeQuickActionTitle`.
8. **85, free trial.** `OrganizationTrialPolicy.loginBlockMessage` (`OrganizationMembershipSupport.swift` ~152) sends no `membershipsComplete`. Send false when the list of companies was not read in full; then only a locked company is refused.
9. **85, two Operatives records.** `WorkAccess.signedInOperative` (`WorkAccess.swift` ~115) takes the first row with the email, even one that is switched off. Take the active one first, as the website does.
10. **67.** `syncDeadlineInboxNotifications` (`NotificationService.swift` ~1124): make the rows with `deadlineReminderRowPlan` and `nowMs`. After a save by an admin first read the rows by `relatedId`, delete those of `deadlineReminderRowsToDelete`, wait for the answer and give the rest as `stored`. After a save by anybody else give `previous`, and use `ifTaken` when the row under `id` is refused. When Deadlines is only opened, give neither: then it does what it does today.
11. **Found while reading 77, not one of the points.** `saveMaterial` (`FirebaseBackend.swift` ~10605) fills in the owner before it checks whether the owner is missing, so an operative's own older line is never claimed and the edit is likely refused. Move the claim before that.

**What an older iPhone shows (no new notice type anywhere):**

| Point | Type | An older iPhone |
|---|---|---|
| 66 | `booking_created` | shows it as "You've Been Booked" with our words, opens the plan |
| 67 | `deadline_reminder`, `deadline_due` | its own rows, with the same ids, so never twice, also after an admin moved the deadline on the website. After an admin moved it on an older iPhone the old day stays, as today, until an admin saves it on the website |
| 69 | `toolbox_talk_issued` | shows "RAMS to sign" with our words, opens the job's Health & safety, follows the "Toolbox talk issued" switch |
| 78 | `variation` | as today |
| 80 | `holiday_request_submitted`, `holiday_request_declined`, `holiday_request_approved`, `line_manager_peer_update` | as today, one for each request |
| 81 | `operative_deleted` | as today |
| 82 | `client_created` | as today |

**Android, part c**

- **69:** `ramsSignatureWrite(...)` answers `notices` (`{ id, userId, type, title, message, … }`), type `toolbox_talk_issued`. Save each once by its id. Give `earlierTry` when a press is tried again.
- **67:** for an admin: `deadlineReminderRowsToDelete({ …, nowMs, stored })` → ids to delete, `stored` being `[{ id, type, userId, createdAtMs }]` of the notices with this `relatedId`; then `deadlineReminderRowPlan({ …, nowMs, stored })` with what is left. For anybody else: `deadlineReminderRowPlan({ …, nowMs, previous })`; each row has `ifTaken: { id, path } | null`, to use when a row stands under `id`. Never in one batch with the delete.
- **78:** `jobManagerUserIds(job, managers, accounts)` reads `formerUserIds` on an account. For notices only: never give them when the result is saved as `managerUserIds`.
- **80:** pass `cancellationRequestedAtMs` (the record's `cancellationRequestedAt`, epoch ms) to `holidayDecisionNotice`, `holidayRequestNotice` and `leaveDecisionPeerNotices`.
- **81:** `operativeDeletedNotice` answers `id: null` always. Make a new id for each row; call it once for each deletion, after the account is gone.
- **66:** `bookingCreatedNotices` with `place: { locationType, customLocationName }` and `job: null` for a manager off a job.
- **73:** pass `organizationSuperAdmin` in `navigationPages`; the Super Admin gets all ten pages.
- **77, 84, 85:** `canManageMaterialLine` (with the claim of §28), `materialCatalogueItemFromLine`, `editUserTradeError`: unchanged.
- **83:** `homeQuickActionTitle(id, user)` → string or null. The words hold a line break ("Add\noperative"), as the tile's own do.

**iPhone, part e**

1. 131: `FirebaseBackend.deleteQualification` (about line 4477) → write `qualificationLibraryDelete` (null: delete, as now). Until then an entry deleted on the iPhone still comes back.
2. 135: the banner follows with the sync. The Tracking number (`ProjectHealthSafetyView.swift` about 1033, `ToolboxRecipients.stillToSign`, `toolboxRowsStillToSign`) → `toolboxTalkAwaitingCount`.
3. 136: `AnnualLeavePolicy.clampDaysPerYear` (366), `AddUserView.swift:1036`, `ManageUsersView.swift:2028` → `addUserLeaveDaysCheck`; company leave settings → `annualLeaveDaysPerYearCheck`. More than 365 is refused with the message. A 0 typed for a person: wait for the owner's answer (the iPhone stores the company's days today; the check answers 0).
4. 137: `SiteMapPlacement.swift:73 coordinatesFromText` and `OrgSitesMapView.swift:870 SiteMapCoordinate.fromText` split on a comma only → `coordinatesFromAddressText`. `SiteAuditDesignSystem.swift:410` photo figure → `siteAuditListStats.photoCount`.
5. 140: `OrganisationSettingsHubView.swift:66 roleCountsSubtitle` → `organisationRoleCounts(...).text`.
6. 144: `WarningModels.swift:114 treatsAsAllDay` → build the cards with `operativeClashCards` and `managerClashCards`, so a manager's 08:00 to 12:00 is not "All day".
7. 146: `InvoicingView.swift:3766` already right; read `extrasShown`.
8. 148: show `PAYRUN_SNAPSHOT_SHEET_UNREAD_NOTE` on the Payrun Snapshot under the person's name (`payrunSnapshotChanges`); the button words are already right (`OvertimeViews.swift:598`, `PayeClaimsViews.swift:276`).
9. 151: `HSTalkPDFBuilder` and `HSSignedTalkPDFBuilder` (`ProjectHealthSafetyView.swift:3771`, `:4045`) → `toolboxTalkPdfLayout`, drawn by `SiteAuditPDFBuilder`'s own drawing. Give the job's number as `projectLabel` (it prints part of the job's id today).
10. 116: the filter of Operatives → `peopleFilter`, `PEOPLE_FILTER_SHEETS.operatives.pendingFields` on Pending.
11. 169: "New task" on the Tasks page → `newTaskJobs`.
12. 129, 130: already by name and asked first; read `superAdminSuccessors` and `superAdminChangeQuestion` for the words (the message is the iPhone's own).

**Android, part e**

- `personIdentityWrites` with `emailUnread: true`: same inputs; the save may go on again, only the person's own rows take the name.
- 135: `openCount` answers exactly as before, use it now. `bannerCount` and `bannerText` changed to the same number.
- 129: give `firstName` and `surname` in the rows of `superAdminSuccessors`.
- 131: `starterQualificationWrites` needs no change: give it every document id, the marks too. Delete with `qualificationLibraryDelete`. `missingStarterQualificationCodes` is not made: the mark is the record.
- 136: `addUserLeaveDaysCheck` refuses more than 365 and less than 0 only; a person may have 0 (the website stores it; the iPhone's rule `addUserLeaveDays` gives the company's days: with the owner); `addUserLeaveDays` is unchanged until Android has moved.
- 138: ask for material lines and orders with `jobRecordIds`, keep them with `jobRecordRows`. The cut-off warning does so itself.
- 145: ask `customHoursBreakWarning` about `editSlotBreakWarningHours`.
- 140: `organisationRoleCounts(...).text` has the word for one ("1 admin · 1 manager · 1 op").
- 116: `pendingFields`, exact rates. 151: `toolboxTalkPdfLayout`, same steps as the site audit report. 169: `newTaskJobs`.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.188.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
