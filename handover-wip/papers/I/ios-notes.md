# iPhone and Android work for x.y.z

Line numbers are from iOS `origin/main` on 23 Dec. Take the rules with `scripts/sync-rulebook-from-web.sh`, then call each through `CanonicalBusinessEngine`. No iPhone test fails on the sync alone.

## iPhone

1. **Deadline changes** (`Project Planner/Views/DLModels.swift`): `reschedule` (827), `setProgress` (839), `complete` (847), `reopen` (860) become `deadlineRescheduled`, `deadlineProgressed`, `deadlineCompleted`, `deadlineReopened`. Pass `{ statusLine: true }` to `deadlineReopened` to keep today's extra history line.
2. **New and Edit deadline** (`Views/DLScreens.swift` about 1330 to 1380): `deadlineFormSave`. To keep today's behaviour pass `allowDueBeforeStart: true` and `siteAuditLineOnCreate: true`. Pass the due and start days as organisation day keys. When the deadline's site audit is not in the loaded list, pass the stored id and title as `form.siteAudit`, or the edit drops it (the website does). Two small changes to expect: the due date is stored as midnight of that day in the company's zone (today it is the picker's instant), and the title, due and start messages come from the rulebook.
3. **Saving the list** (`FirebaseBackend.swift` `deadlineMap` 12953, `deadlineChangeMap` 12885, `mergeDeadlineItemMaps` 13118 and its caller; `Views/ProjectDeadlinesView.swift` `saveDeadlineChanges` 222, `commit` 271): `deadlineItemWriteFields` for a row and `deadlineListSavePlan` inside the existing transaction. `timestampFields` names the epoch-millisecond fields to store as Timestamps. For a row with `source: 'stored'` write back `stored[index]` untouched.
4. **"Deadline assigned"** (`Core/NotificationService.swift` 1117): `deadlineAssignedNotices`.
5. **Task notices** (`Core/NotificationService.swift` 1018, 1057, 1080): `taskCompletedNotices`, `taskCreatedNotices`. Pass task ids in the case the iPhone uses today (upper case), so its row ids stay the same.
6. **Task attachments and proof** (`Views/ProjectDetailView.swift` about 5010 to 5075, 5477, 6074 to 6113; `Views/TasksDetailView.swift` 777): `taskAttachmentFields`, `taskProofFields`. The iPhone also adds every item id to the ticks on Complete; keep that in the ids passed.
7. **File paths** (`FirebaseBackend.swift` 3055, 3145, 3231): `taskFileStoragePath` with `kind: 'file'` or `'image'`, and `healthSafetyFileStoragePath`. Same folders as today.
8. **Trial and locked companies** (`Core/OrganizationMembershipSupport.swift` 112 onward, `OrganizationTrialPolicy`): `isAccessBlocked` / `blockedMessage` become `trialAccessBlocked`, `loginBlockMessage` becomes `trialLoginBlockMessage`. Callers: `FirebaseBackend.swift` 639, `Core/FirebaseBackend+OrganizationMembership.swift` 305, 368, 384. Keep asking at sign-in as well.
9. **Offline ids** (`Core/Offline/OfflinePolicy.swift` 96 to 107): move `deadlines.save` from `UnlistedOfflineAction` to `OfflineAction`, and add the 17 others: `tasks.save`, `tasks.delete`, `jobs.visibility`, `job_types.save`, `clients.save`, `subcontractors.save`, `subcontractors.documents`, `qualifications.save`, `qualifications.library`, `compliance.save`, `compliance.share`, `compliance.zip`, `settings.annual_leave`, `users.edit_profile`, `users.ghost_create`, `users.delete`, `users.super_admin`. Web's `canonical.test.ts` compares the two lists when an iPhone checkout sits beside the web one, and will fail there until this is done (GitHub has no iPhone checkout, so it passes).

## Android

- P241, P242: `core/data/src/main/java/us/projectplanner/android/data/DeadlinesData.kt` and `ui/deadlines/DeadlinesViewModel.kt` are read only today. Use `deadlineRescheduled` / `Progressed` / `Completed` / `Reopened`, `deadlineFormSave`, `deadlineFileAttached`, then `deadlineListSavePlan` in one Firestore transaction, `deadlineAssignmentWriteFields` with `assignments`, and `deadlineAssignedNotices`. A deadline's file goes to `healthSafetyFileStoragePath` with category `deadlines`, after `uploadAllowed({ kind: 'health_safety', … })`.
- P238: `core/data/.../TaskEditor.kt`, `ui/tasks/TaskEditController.kt`: `taskAttachmentCheck` on picking, `uploadAllowed({ kind: 'task_attachment', … })`, `taskFileStoragePath`, then `taskAttachmentFields` or `taskProofFields`.
- P239: `taskCreatedNotices`, `taskCompletedNotices`; store each row with `notificationCreateDocument`.
- P240: grey the task and deadline buttons with `offlineAvailability('tasks.save')`, `'tasks.delete'` and `'deadlines.save'`.
- P13: `ui/AppRoot.kt` 102 and `ui/switchorg/SwitchOrganisationViewModel.kt`: `trialLoginBlockMessage`.
- P113: the 18 ids above.
