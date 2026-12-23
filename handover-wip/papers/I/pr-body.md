## Summary

Android cannot change deadlines, attach files to tasks, or send task notices, because those rules lived only in the website and the iPhone. This release moves them into the shared rulebook and the website now calls them. It also builds the owner's 20 Dec decision that two people changing one job's deadlines never overwrite each other on the website.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | Deadlines, tasks, task notices, file paths and the trial check call the rulebook. Deadlines save in one transaction; a save over somebody else's newer change to the same deadline is refused with a message | `lib/deadlines/*`, `lib/stores/deadlineStore.ts`, `lib/firebase/storageUtils.ts`, `lib/notifications/taskNotices.ts`, `lib/orgMembership/*`, `components/tasks/upgrade/*`, `components/projects/features/*Deadline*` |
| iOS | Not changed here. The exact places to switch are in the hand-off notes | `DLModels.swift`, `DLScreens.swift`, `ProjectDeadlinesView.swift`, `FirebaseBackend.swift`, `NotificationService.swift`, `OrganizationMembershipSupport.swift`, `OfflinePolicy.swift` |
| Shared rule | New deadline writes, task and deadline notices, job file paths, trial lock, task attachment and proof fields, 18 named online-only actions | `lib/canonical/{deadlineWrites,taskNotices,jobFilePaths,trialAccess,taskRules,offlinePolicy}.ts`, RULEBOOK §2, §13, §23, §24, §34, §36 |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 20 Dec | Row 18 (P241): web saves a job's deadlines the iPhone's way | ✓ done |
| 25 Nov | Reopen and reschedule reasons; a deadline with a file must save | ✓ unchanged, tests kept |
| 24 Nov | Tasks pack: attachment limits, who does what | ✓ unchanged |
| 20 Dec | The trial test trims and ignores case (`organizationIsTrial`) | ✓ reused |

Judgement calls to confirm: on the website the second of two people editing the same deadline is refused (it follows from row 18). Four differences between the apps are left exactly as they are and listed as questions: due date before start, extra history lines, date stamp on task proof photos, and editing a deadline whose site audit cannot be found.

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| `lib/stores/deadlineStore.ts` | `deadlineListSavePlan`, `deadlineAssignmentWriteFields` ✓ (own merge removed) |
| `lib/deadlines/logic.ts`, `codec.ts`, `document.ts` | `deadlineRescheduled`, `deadlineProgressed`, `deadlineCompleted`, `deadlineReopened`, `deadlineItemWriteFields` ✓ |
| `lib/deadlines/notify.ts` | `deadlineAssignedNotices` ✓ |
| `components/projects/features/deadlines/DeadlinePanels.tsx` | `deadlineFormSave`, `deadlineSiteAuditTitle` ✓ |
| `lib/notifications/taskNotices.ts` | `taskCreatedNotices`, `taskCompletedNotices` ✓ |
| `components/tasks/upgrade/TaskForm.tsx`, `TaskComplete.tsx` | `taskAttachmentFields`, `taskProofFields` ✓ |
| `lib/firebase/storageUtils.ts` | `healthSafetyFileStoragePath`, `taskFileStoragePath` ✓ |
| `lib/orgMembership/membershipService.ts`, `organizationTrialPolicy.ts` | `trialLoginBlockMessage`, `trialAccessBlocked` ✓ |
| iOS `DLModels.swift`, `DLScreens.swift`, `FirebaseBackend.swift`, `NotificationService.swift`, `ProjectDetailView.swift`, `OrganizationMembershipSupport.swift` | own copies ✗ follow-up (hand-off notes) |

## Ways in checked

By reading the code: a job's Deadlines tab (list, detail, reschedule, edit, new, attach); the Tasks page and a job's Tasks tab (new, edit, complete, `?task=` link); switching company. Every one goes through the files above. Not opened in a browser.

## Screen map rows updated

Job deadlines; Tasks (all jobs).

## Deploy needed

Nothing to deploy (hosting only).

## minimumIosBuild needed

No. Nothing an older iPhone writes is refused, and stored deadlines and tasks keep their shape.

## Not done / follow-ups

- The iPhone's own copies (hand-off notes).
- P23, P77, P302, P350, P257, P152 and P110 come in a second release.
- Four questions for the owner: due date before start, extra history lines, date stamp on task proof photos, editing a deadline whose site audit cannot be found.
- The website's proof document label shows the whole stored address, the iPhone only the file name.
- The offline list check in `canonical.test.ts` compares with the iPhone only when an iPhone checkout sits beside the web one; there it fails until the iPhone adds the 18 ids.

## What I did NOT check

No browser run, no device build, no production data. Security rules were checked on the emulator for the deadline save only. The full test suite is left to GitHub.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [x] Every way in opened and matched (list them): read in code, not opened in a browser
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
