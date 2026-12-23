# Release B (P490-P496): state at hand-over, 23 Dec

Worktree /home/user/wt/b51 (branch local/b51), HEAD 6ea3ad5e = rulebook 1.147.0. NOTHING COMMITTED. New files are `git add -N`. Packed files restored to HEAD. Main is 1.149.0 and is NOT merged in.

## Review findings: all done, each with a test that failed before its fix
Blockers
1. Line manager's decisions are kept when signatures go; same pay on screen and after reload. `lib/canonical/timesheetOwnerSign.ts`, `lib/timesheets/ownerSaveReload.test.ts` (400 random sheets).
2. An export time left beside a generated invoice is not an export (`resolveTimesheetExportedAtMs`). `timesheetOwnerSign.ts`, `timesheetSavePlan.ts`, `timesheetLateExtras.ts`; unit + emulator.
Should-fixes
3. An entry change the sheet cannot take is refused in words, never silently "saved".
4. A line manager's sign-off is refused when the person's signature is gone or is another one.
5. Self-signed: signature, changed entry and removal of the old sign-off are one write.
6. Works with no loaded copy (both sides compared as the reader gives them).
7. Fourth copy of the pay profile ids (`lib/annualLeave/useLeaveEmployment.ts`) calls `personPayProfileIds`.
Nits: `signatureRemoved` + web message, revisions, unknown movement note, contract samples: done.
Texts corrected: docs/RULEBOOK.md s8, docs/CANONICAL_ARCHITECTURE.md, changelog.md, pr-body.md, decisions.md, ios-notes.md.

## Does signing store the clear of the old line-manager sign-off?
Self-signed person: YES, in the same write as their signature, and today's rules accept it. Person with a line manager: NO, nothing clears it. Their write has no manager field; the old sign-off and signed copy stay stored, readers ignore them (1.47.0), the line manager's next signature replaces them. Both shown on the emulator (tests/timesheetClearSignatures.rules.test.ts).

## Checks
- Rules emulator suite (new file only): 17/17 (before the last text-only edits).
- Related unit tests: 323 pass, 2 fail with the restored OLD packed script; both are packed-script contract tests and pass (14/14) once `npm run build:canonical` is run. The lead must pack.
- tsc: only the known xlsx errors. eslint clean. check-second-calculators clean. tscheck-tests.sh exit 0. check-pr-body passed.
- NOT run: full npm test, full rules suite, a browser, any phone.

## Tell the reviewer
- `p234Golden.json`: 74 of 1,690 save cases + 1 named case were RECORDED AGAIN, all of three kinds: entry change on a signed/exported/revision sheet; self-signed signing over an old sign-off; line manager signing off a sheet the person has not signed (now refused).
- `p234Contract.test.ts` has one named exception added: `timestampShapes|ownerSigns|selfSigned|loaded`.
- The 20,000-case old-versus-new comparison was not run again after the review fixes.

## Left for the lead
1. Merge main 1.149.0 (it also changed index.ts, bundleEntry.ts, crossPlatformContract.samples/test, the contract JSON, CANONICAL_ARCHITECTURE.md, RULEBOOK.md); regenerate the contract and timesheet-save samples after it.
2. Version, changelog entry (text in changelog.md), pack, hand-off (ios-notes.md), OWNER_DECISIONS (decisions.md), PR (pr-body.md).
3. A quick re-check by a reviewer of the fixes (none has seen them).
4. Release D also edits weeklyReportOverride.test.ts and timesheetStorage.ts (small edits here).
Follow-ups not built: Export (`lib/canonical/timesheetExport.ts`) still treats a leftover export time as exported; the sign-off check is read-then-write, not a transaction.
