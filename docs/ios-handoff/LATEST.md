# iOS follow-on — rulebook 1.174.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.173.0 → 1.174.0
Packed hash: 3b1d33f1fc8ba74abf2261c9eae47d1d42c26509177d1d7031267f7fd65b7b6a
Rulebook sha256: c604143560c1ec1790ac985b8409d2a4c6a62cdd1ac76b73966a1e4330785217
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 0627bd0801ca9212ad89cb87d762c708659981c108a0d78d703d0ea01b1c56fe
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: homeCompanyEditRefusal, taskEditFields
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/editMerge.ts, lib/canonical/index.ts, lib/canonical/operationsDocuments.ts, lib/canonical/orgSession.ts, lib/canonical/subcontractorForms.ts, lib/canonical/taskEdit.ts, lib/canonical/taskRules.ts, lib/canonical/twoPeopleSave.samples.ts, lib/canonical/twoPeopleSave.test.ts
Done when:
- [ ] Packed hash in iOS equals 3b1d33f1fc8ba74abf2261c9eae47d1d42c26509177d1d7031267f7fd65b7b6a
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 c604143560c1ec1790ac985b8409d2a4c6a62cdd1ac76b73966a1e4330785217)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.174.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.174.0

- **Two people save one record: both people's changes stay** (faults 33, 85, 128; §1, §28, §30, §34). Sub contractors (`subcontractorFirmFields`) and wholesalers (`wholesalerFields`) take the record as `opened`, as clients do; tasks have the new `taskEditFields`. Before, the website sent the whole record as its screen held it, so completing a task put back the due date a colleague had moved, and a colleague's photo, contact or website address came off. When both put a PDF on a task the last one stays and that person is told. Without `opened` the functions answer as before.
- **A change made in one company never changes the person in another** (fault 109, §11): new `homeCompanyEditRefusal`. An admin of two companies who changes a toggle, the trade, Timesheets on or off or a leave setting of a person whose own company is the other one reads "Change this in Sam's own company.", and nothing is written.
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.174.0

Saves where two people have one record open, and a person of another company. No screen, button or step changes on the iPhone; one new sentence, "Change this in Sam's own company."

1. Sub contractors. Core/Rulebook+SubcontractorForms.swift `subcontractorFirmFields(_:opened:storedContacts:now:)`: build `input` with one helper for a firm, and replace `context["openedContacts"] = rows(opened.contacts)` with `context["opened"] =` the same helper on `opened`. FirebaseBackend.swift `subcontractorEditPayload` and `saveSubcontractor` need nothing: a key left out of `fields` is not written, and the row on screen is already merged over the stored one.
2. Wholesalers.
   a. Core/Rulebook+OperationsDocuments.swift `wholesalerFields(_:storedContacts:now:)`: add `opened: Wholesaler?` and `storedPrimaryContactId: Any?`; put `opened` (the same input dictionary built from it), `storedPrimaryContactId` and `contactsOptional: true` in `context`.
   b. FirebaseBackend.swift `saveWholesaler(_:opened:organizationId:)` and `wholesalerPayload(_:opened:stored:now:)`: pass `stored?["contacts"]`, `stored?["primaryContactId"]`, and `opened` only when the document exists. Delete `wholesalerFieldsWithoutContacts` (`contactsOptional` answers it and keeps a contact a colleague added). Send `name`, `address`, `trade` and `accountNumber` only when the answer holds them.
   c. Pass the wholesaler as opened from: Views/WholesalersRevampViews.swift `save()` (`wholesaler`), Views/EditWholesalerView.swift `saveWholesaler()` (`wholesaler`), Views/WholesalersView.swift `deleteContact()` (`wholesaler`), Views/MaterialsWhatsAppSheet.swift `saveMobileToContact()` (`owningWholesaler` before the edit), FirebaseBackend.swift `addContactToWholesaler` (the wholesaler it has just read).
3. Tasks.
   a. New wrapper beside `taskFields` in the engine: `taskEditFields(stored:opened:next:)` → (`fields`, `message`), instants through `FirebaseBackend.firestoreJSON` in and `ScriptFirestoreValue.native` out, as `subcontractorEditPayload` does.
   b. FirebaseBackend.swift `saveProjectTask(_:opened:organizationId:mode:)` returns `String?`: when the document exists and `opened` is given, the payload is `taskEditFields(stored, projectTaskFields(opened), projectTaskFields(task)).fields`; otherwise as now. Return the message.
   c. Core/ProjectTaskStore.swift `updateTaskReportingError(_:opened:)`: pass `opened` through `save`. Afterwards put the task as stored (the stored document with the write on it, through the task reader) in `tasks` and `OfflineTaskLocalStore`, not the copy this screen held, or a colleague's photo leaves the screen until the next load.
   d. Pass the task as the screen opened it: Views/ProjectDetailView.swift `saveTask()` (Edit: start from `task`, not `current`, for `updatedTask`, `checklistAfterEdit` and `editStatus`, and pass `task`), the complete step's Save progress and `onComplete` (keep `displayTask` as it was when the step opened; `imageURLs` and `fileURLs` start from it), `runPrimaryAction()` and `applyCompletion` (`displayTask`); Views/TasksDetailView.swift `runPrimaryAction()` and `applyTaskCompletion` (`resolvedTask`).
   e. The iPhone's edit form has no PDF box, so `message` is always null there today; show it where the screen says the task was saved if one is added. Completing with proof keeps both people's photos.
4. Another company (109).
   a. New wrapper beside `orgLineManagerEditTarget`: `homeCompanyEditRefusal(organizationId:homeOrganizationId:changedFields:firstName:)` → `String?`.
   b. Views/ManageUsersView.swift `runPersistUserEdits`: before its first write, collect the field names this save changes (each changed toggle's key; `tradeTypePreset`, `tradeTypeCustom`; `timesheetsEnabled`; `annualLeaveEnabled`, `annualLeaveDaysPerYear`, `annualLeaveYearStartMonth`, `annualLeaveYearEndMonth`, `annualLeaveCarriesOver`, `annualLeaveYearAllowance`; `employmentStartDate`). Home company: `subjectUser.storedOrganizationId`, else `homeOrganizationForNameEdit`. With an answer: `saveErrorMessage` = it, `isUpdating = false`, return; nothing is written. Leave Change user type out: it is already saved per company.
   c. Core/UserStore.swift, the same check first in `updateUserPermissions` (only when `role` is nil), `updateUserStaffTrade`, `updateUserAnnualLeaveEntitlement`, `updateUserAnnualLeaveEnabled` and `updateUserEmploymentStartDate`: `errorMessage` = the answer, return false.

`minimumIosBuild` not needed.

For Android, the same rules:

1. core/rulebook WholesalerRules.kt `wholesalerFields` and core/data WholesalerEditor.kt `save`: pass `opened` (the wholesaler the sheet opened with), `storedPrimaryContactId` and `wholesalerId` in the context; read and write in one transaction if the writer has one.
2. core/data TaskEditor.kt: `update`, `complete` and `saveProgress` give `taskEditFields` the task as the screen opened it (`opened`), the opened task with the change on it (`next`) and the stored document; write `taskWriteFields(stored, fields)`; show `message`. Today `update` sends the whole draft (title, details, priority, items, people) over the task as stored now, so a title a colleague changed meanwhile is put back.
3. core/data UserEditor.kt `profileOps`: before building anything, `homeCompanyEditRefusal(session.organizationId, stored organizationId, the changed keys, firstName)`; an answer is `ProfileOps.Refused(answer)`. Ask it before the earlier steps of the save too, so nothing is written.
4. The sub contractor editor, when built: `subcontractorFirmFields` with `opened`.

## New rulebook sections

- 1.174.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
