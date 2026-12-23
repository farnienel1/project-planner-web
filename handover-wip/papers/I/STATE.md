# Release I, state at the stopping point (23 Dec 2026)

Work: `/home/user/wt/i57`, on `main` 6053a827 (rulebook 1.149.0), 32 files changed, **not committed**, packed files restored.
Backup of exactly the same changes: `/home/user/handover-wip/papers/i57.on-1.149.0.patch` (apply on 6053a827).
Papers: `changelog.md`, `ios-notes.md`, `pr-body.md` (passes the PR body check), `decisions.md` in this folder.

## Done, ready for review and a pull request (first hand-back)

| P | State | Where |
|---|---|---|
| P241 deadline writes | done | `lib/canonical/deadlineWrites.ts`, `lib/deadlines/*`, `lib/stores/deadlineStore.ts`, `ProjectDeadlinesSection.tsx`, `DeadlinePanels.tsx` |
| P242 file or site audit on a deadline | done | `deadlineWrites.ts` (`deadlineFileAttached`, `deadlineFormSave`), `lib/canonical/jobFilePaths.ts` |
| P238 task attachments and proof | done | `lib/canonical/taskRules.ts`, `jobFilePaths.ts`, `TaskForm.tsx`, `TaskComplete.tsx` |
| P239 task notices | done | `lib/canonical/taskNotices.ts`, `lib/notifications/taskNotices.ts` |
| P240 tasks offline | done (online only) | `lib/canonical/offlinePolicy.ts` |
| P13 trial and locked companies | done | `lib/canonical/trialAccess.ts`, `lib/orgMembership/*` |
| P113 offline ids | done (18 ids) | `lib/canonical/offlinePolicy.ts` |

Left for the lead: independent review, version number and changelog entry, pack, iPhone hand-off file, commit, pull request.

## Not started (second hand-back; no code written, wait for the lead)

P23, P77, P302, P350, P257, P152, P110. Dropped by the lead: P14, P161, P217.

- P77: (1) `accountDeletionOutcome` for a 409 `sole_admin` gives the iPhone's message and `soleAdmin: { organizationId, organizationName }`; delete the unused `ACCOUNT_DELETE_COPY.soleAdminTitle` / `soleAdminBody` (`lib/account/accountDelete.ts` 32 to 34). (2) `accountDeletionAccountGone({ reload, token })` from the iPhone's `AccountDeletionClient.sessionAfterFailure` / `sessionEnded`.
- P110: move `lib/compliance/complianceShareStatus.ts` into `lib/canonical/orgCompliance.ts`; add the share routes and `orgComplianceShareOutcome`. The row text waits on Android Q83.
- P257: `DEVICE_OWNED_USER_FIELDS` (`lastSeenAt`, `pushTokens`, `pushTokenUpdatedAt`) near `syncWriteAllowed`.
- P302: settled by 1.133.0; only an old comment in `homeQuickActions.ts` to correct.
- P152 waits on Android Q138. P23 and P350 have web / iPhone differences in the questions already logged.

## Offline table check

Passes. It failed because `canonical.test.ts` pins the number of ids: 46 is now 64 (18 added). With an iPhone checkout beside the web one, the same test also compares the two lists and will fail until the iPhone adds the 18 ids (`ios-notes.md`, item 9). GitHub has no iPhone checkout.

## Checks

- On 1.149.0: changed test files, contract, task rules, trial, warnings: 1105 pass, 0 fail.
- On 1.148.0: 1,760 tests in 65 files that mention deadlines, tasks, offline, notices or files: 1 failure, the id count above, since corrected.
- `tsc`: only the 4 known `xlsx` errors. `tscheck-tests.sh`: nothing. eslint: no errors. check-second-calculators: passes.
- Firestore emulator, `tests/deadlineSave.rules.test.ts`: 4 pass (on 1.148.0; not re-run on 1.149.0).
- Full suite: left to GitHub.
