# State of the review fixes (Home "Who's on today" + Data health "Keep one row")

Worktree `/home/user/wt/home1` (branch local/home1, base bad84244 = rulebook 1.147.0). All uncommitted, nothing packed, version text still "x.y.z".
No file is left broken: tsc is clean apart from the known xlsx errors. The tests listed as failing below fail only because fixtures were not updated.

## Findings

| # | Finding | State | Where | Left |
|---|---|---|---|---|
| 1 | Names differ → refuse (`differentName`, names both people; blank name rules; other name on the login is said in the question, `loginNameNote`); misnamed test renamed | DONE | `lib/canonical/operativeRowsTidy.ts` (`namesDiffer`), `canonical.test.ts` "x.y.z …names differ" | – |
| 2a | Refuse when the login has no rate and the rows' pay differs (`noRate`, "Set this person's rate in Edit user first.") | DONE | `operativeRowsTidy.ts`; the web reads the pay profile while private pay is on, at the question and again in the save: `lib/dataHealth/tidyDuplicateOperativeRows.ts` (`usersWithPay`) | The private-pay path is only typechecked and source-checked, never run |
| 2b | One preference rule (active, most readable qualifications/certificates/dates, newest `updatedAt`, lowest id) | DONE in code | `lib/canonical/operativeRowPreference.ts` (`compareOperativeRows`), used by `timesheetPayrollLines.ts`, `linkedRosterRow.ts`, `bookingWizard.ts` (`schedulablePeople`), `lib/operatives/operativeRosterUtils.ts`; `lib/ios-parity/converters.ts`: a missing `updatedAt` now reads as oldest, was "now" | Run the existing suites of those files (P232/P236 goldens, bookingWizard, linkedRosterRow, operativeRosterUtils, converters): NOT run since the change |
| 2c | Randomised pay proof through `collectTimesheetPayroll` (400 rounds) | DONE, passes | `lib/dataHealth/duplicateOperativeRowsTidy.test.ts` "no pay change…" | Covers timesheet lines, not a randomised weekly report |
| 3 | "Not fully booked" / "Nothing booked" | PART | Rule: `lib/canonical/dailyOverview.ts` (`unbookedRows[].bookingText`); screen: `components/home/dashboard/whosOnRows.ts`, `WhosOnTodayCard.tsx` | `lib/home/whosOnToday.test.ts`: add `missingHoursSpoken` ("8 hours missing", "1 hour missing") to the two hand-made rows (fails now for that reason only) and add a test of both wordings; check the harness `scripts/ui-harness/home-dashboard/entry.tsx`; regenerate golden + contract; new screenshots |
| 4 | Later expiry wins with its own certificate; an expiry beats none; said in the question | DONE in code + test | `operativeRowsTidy.ts` | decisions.md and RULEBOOK §11 text |

Fail-first: the tests were run against the code with each fix switched off in turn. Names, `noRate` (twice), missing `updatedAt`, null expiry, later expiry and cyclic value each made a test fail. The document-reference one did NOT.

Nits
- Fingerprint, cyclic value: DONE. DocumentReference: code DONE, test weak (it still passes with the reference branch switched off, because the cycle guard also copes). Assert the output is short and holds only the path.
- Loose expiry/certificate and `linkedUserId` listed (`notCopied`): DONE.
- Wording for three rows: DONE.
- Minus label: PART. The spoken text now uses the rulebook's `bookingHoursCountText`. The visible "−3.75h" still uses `missingHoursText`: the existing `formatUnbookedMissingLabel` (`lib/warnings/unbookedLabourWarnings.ts`, no callers) rounds to half hours, so Home would read "−4h" where Daily Overview says "missing 3.75h". Coordinator to confirm.
- pr-body claims: NOT STARTED.

## Daily Overview golden tests failing now: expected
`lib/daily-overview/dailyOverviewGolden.test.ts` fails because `unbookedRows` rows gained `bookingText` and `dailyOverviewGolden.expected.json` was not regenerated. Every differing line seen is that added key. `cross-platform-contract.json` is out of date for the same reason, and also for the changed `duplicateOperativeRowsTidyPlan` samples (sample user now has a rate; plan has `notCopied`, `loginNameNote`).
Fix: add `bookingText` to the golden rows (insertions only), run `npx tsx lib/canonical/crossPlatformContract.samples.ts --write`, and prove nothing else moved against `/home/user/handover-wip/papers/contract.before.json` (the contract before any of this work).

## Papers: NOT STARTED (all still describe the version before the review)
- `docs/RULEBOOK.md` §6 (bookingText), §11 (names, no rate, later expiry, not copied, lowest id); `docs/CANONICAL_ARCHITECTURE.md`, `docs/SCREEN_MAP.md` to check.
- `changelog.md`, `decisions.md` (later expiry, the owner's 23 Nov decision; drop the "Nothing booked" question), `pr-body.md` ("Nothing is lost" is untrue; "No pay change" is now proven for timesheet lines when the tidy is allowed), `ios-notes.md`. The screenshots are from before the review.

## iPhone change (not in ios-notes.md yet; read from origin/main, nothing built)
Cause: `OperativeStore.operativeRow(for:in:)` (`Core/OperativeStore.swift` ~1139) returns the FIRST row whose `GhostRulebook.dedupeKey` matches, active or not. `UserStore.syncTargetOperativeRow` (`Core/UserStore.swift:4638`) uses it, and `syncActiveOperativesWithUserAccounts` (:4643) then sets `op.isActive = true` on it and stamps `updatedAt = Date()`.
1. In `operativeRow(for:in:)` replace `rows.first(where: { dedupeKey == key })` with `rows.filter { … == key }` and return the preferred one: `isActive` first; then the most qualifications + certificate links + expiry dates; then newest `updatedAt` (missing = oldest); then lowest `documentId` without case. Do the same for the `linkedUserId` fallback below it. Get the order from the packed script, not a Swift copy: `timesheetLinkedOperative` is exported and gives it for a person with an email. A ghost (no email) needs `compareOperativeRows`, which is not exported yet (add to `index.ts` + `bundleEntry.ts`).
2. `syncActiveOperativesWithUserAccounts` needs no other change: with an active row present the target is already active, so `if !op.isActive` never fires for a switched-off twin. With every row off it switches on the preferred row only, as web does.
3. Direct "first row with this email" lookups need the same function: `ManageUsersView.swift` ~1881, `HolidayView.swift:2010`, `OperativeAnnualLeaveViews.swift:1801`. `Rulebook+LinkedRosterRow.swift:167` must pass qualifications, both maps and `updatedAt`.
4. Tests: (a) inactive row listed first + active twin → target is the active row, the inactive one is not written; (b) both rows off → the row with more qualifications; (c) same answer with the list reversed; (d) level rows → lowest id; (e) a ghost with no email never gets another no-email row.

## Then
Suites in 2b, `crossPlatformContract.test.ts` (4 packed-script tests fail until packed), emulator `tests/linkedRowCopy.rules.test.ts` (not run since), eslint, `check-second-calculators`, `check-pr-body`.
