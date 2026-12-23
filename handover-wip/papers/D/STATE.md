# Release D (P542): state, 23 Dec

Worktree `/home/user/wt/d53`, branch `local/d53`, base 6ea3ad5e (rulebook 1.147.0). Nothing committed, no version bump. New files are `git add -N`. The packed files are at the base version: **pack before running `crossPlatformContract.test.ts`**.

**Everything from the independent review is done. Nothing is left half finished.** Next: a quick re-check of the review fixes, then version, pack, hand-off, commit, PR.

## Review fixes
1. DONE. Late Generate answers. New `lib/weekly-report/latestReport.ts` (`createReportRequests`, `runReportRequest`) with 4 tests; `WeeklyReportScreen.tsx` calls it and `changePeriod` cancels. A late un-approve error is ignored too. Also `key={organization?.id}` on the screen in `app/dashboard/weekly-report/page.tsx`: the same bug existed when switching company.
2. DONE. One date reader: `documentInstantMs` in `timesheetLoadedSheet.ts` and for `weekStart` in `weeklyReportTimesheets.ts`; own readers deleted. 2 tests, which fail with the old reading.
3. DONE. Contract calls for `timesheetLoadedSheet` (2), `timesheetLoadedSignedCopy` (2), `reportChangeFields` (1).
4. DONE. `changelog.md` names the right functions; `pr-body.md`, `changelog.md`, `decisions.md` and RULEBOOK §7 say what the Payrun Snapshot reads.
5. DONE. Generate with no payment runs closes an open report. No test (screen code).

## Look at this in the re-check
`p542Golden.json`, company 4243: two stored dates were a bare number of seconds. The old code read them as 1970. The new reader gives the real date, so that company's answer changed. I changed those two inputs to Timestamps and recorded the answer again FROM THE OLD CODE (kept in `rel/D/base`), after checking that the old code still reproduces all 4 original records.

## Tests passing now
- Affected tests, with a fresh pack: 406 of 406.
- Old against new: 2,100 random companies, no differences, with every date held as a Timestamp, ISO text or epoch ms.
- tsc: only the known xlsx errors. `tscheck-tests.sh`: nothing. eslint, `check-second-calculators` and the PR body check pass.
- Full suite not run since the review fixes: left to GitHub.

## Not checked
No browser, no phone, no production data. `weeklyReportExport.test.ts` cannot run here (xlsx missing).

## Open
- Owner question: should web's Weekly report also stop when bookings, manager schedule bookings, jobs, annual leave or subcontractor bookings fail to load? The iPhone already stops for bookings.
- Judgement calls to confirm: `decisions.md`. iPhone and Android work: `ios-notes.md`.
- Small follow-up: `timesheetTimestampMs` (`timesheetPeriod.ts`) drops the part-second of a `{ seconds, nanoseconds }` date. The rules that compare signatures allow one second, so nothing changes today.
- `lib/timesheets/weeklyReportOverride.test.ts` is edited here and may conflict with release B.
