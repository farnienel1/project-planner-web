# iOS follow-on — rulebook 1.200.0

Generated 2026-12-27 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.199.0 → 1.200.0
Packed hash: 212d6ea033745da803b74985a946ac1284c2fcb95ebd55d9bf098e645d0b9c67
Rulebook sha256: 86fb7d2b3bababb921bdf82918cb6f6e6ca17b492567d9bb5fb5acf0a39abe0d
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 3a95ab10d40a55192af04356076c9d3a5db6d6b5a898907464f96ee2fcdd8093
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: LOGIN_OFF_REASON, NO_CONNECTION_REASON, SERVER_REFUSED_REASON, SIGN_IN_AGAIN_REASON, TOO_MANY_TRIES_REASON, WRONG_PASSWORD_REASON, failureMessage, partialSaveMessage, paymentRunStepBackDays, serverErrorReason
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingSaveText.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/dayKeys.ts, lib/canonical/index.ts, lib/canonical/launchJ.samples.ts, lib/canonical/launchJ.test.ts, lib/canonical/launchR5.test.ts, lib/canonical/localReminders.ts, lib/canonical/offlineSyncResults.ts, lib/canonical/payReportDays.test.ts, lib/canonical/permissionLevels.ts, lib/canonical/serverErrorReason.samples.ts, lib/canonical/serverErrorReason.test.ts, lib/canonical/serverErrorReason.ts, lib/canonical/shortWeeklyRun.samples.ts, lib/canonical/timesheetPeriod.ts, lib/canonical/timesheetSubmission.ts, lib/canonical/weeklyReportPay.ts
Done when:
- [ ] Packed hash in iOS equals 212d6ea033745da803b74985a946ac1284c2fcb95ebd55d9bf098e645d0b9c67
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 86fb7d2b3bababb921bdf82918cb6f6e6ca17b492567d9bb5fb5acf0a39abe0d)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.200.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.200.0

Faults found by reading the code of the three apps. No page, button or step changes.

- **Why something failed, in plain words** (§36): new `serverErrorReason` and `failureMessage`, the sentences the website shows since 27 Dec, so Android and later the iPhone say the same instead of the database's own words. No answer of another function changes.
- **Not synced** (§14): a booking changed without a signal and refused later has its real reason too (`offlineBookingRefusedReason`).
- **Expiry reminders on a phone** (§13): `qualificationExpiryReminders` takes `emailClaims`, so the entry of somebody from another company that stands on the address this company gave them is reminded of too. Without it, as before.
- **"Only partly saved"** (§11): `accountTypeSyncState` no longer flags an admin who has no entry in the company's `members`. Every admin who joined by an invitation was listed to the other admins as "user type was only partly saved" until somebody pressed Save on them. An entry, or a membership, that says another type is flagged as before.
- **A partly refused booking** (§37): `bookingSaveOutcome` now answers that the page stays open, as the paragraph of 1.199.0 says; it still answered that it closes. With each result's `label` its message names everybody who was refused, with the reason, and who is saved, in the words of `partialSaveMessage`, which moves into the rulebook. The website and the iPhone word it so already; new is that a booking without an answer is not also called not saved.
- **A timesheet reminder after its deadline** (§13): `dueTimesheetSubmissionNotices` answered up to a week after the payday, so a company that filled in its paydays on the 27th was told at once to submit by the 19th. It is due until the deadline it names; one set at or after its own deadline, until the end of the payday. Paid by the week, a reminder set for the day after the period ends is due that day (it came a day late); paid on the 31st, February has its own reminder (it was dated 29 January). It names the day the deadline falls on this time (payday 31 in April said "by the 30th for payment on the 30th"; the deadline is the 29th).
- **A pay report over more than 400 days** (§7): the labour of the days after the 400th was left out of the total, unsaid (`eachDayKey`). The limit is ten years now (`PAY_REPORT_MAX_DAYS`). Still open: price work, expenses and signed figures come from the first 80 pay runs of the report, so a report of more than about 18 months of weekly runs (40 months of half-monthly ones) misses those after them.
- **A weekly payment run of fewer than seven days** (§4.5), Monday to Friday say: every list of earlier runs stopped at the current one. New `paymentRunStepBackDays` in `timesheetPaymentRunPeriodsFromWindow` and the website's weekly report; an app that steps back by itself steps back by it.

## iOS work for 1.200.0

Faults found by reading the code of the three apps, in functions all of them share. No page, button or step changes.

**Take the packed script, the contract file and the rulebook with the next sync.**

**iPhone** (for the app that launches; nothing is needed before the sync)

1. `partialSaveMessage` is in the script: use it in place of `ScheduleBookingSaveOutcome.partlySavedMessage` (same words). `bookingSaveOutcome` takes a `label` per result.
2. A booking changed without a signal and refused later: its reason is `offlineBookingRefusedReason`, row kind `edit`.
3. `qualificationExpiryReminders` takes `emailClaims`: pass the map the qualifications page has.
4. `serverErrorReason(code)` and `failureMessage(sentence, reason)`: the website's words for why a save, read or sign-in failed. Words only; after the launch.
5. `accountTypeSyncState`: an admin without an entry in `members` is no longer listed as "only partly saved". Nothing to change in the app; the test `testAccountTypeSyncStateMembersMapAndSameEmail` expects the old answer for an empty list (now in sync, no repair).
6. Earlier runs of a weekly payment run of fewer than seven days: `paymentRunStepBackDays(paymentRunMode)` in both places of `Core/TimesheetPayrollPolicy.swift` that step back one day themselves (`previousPayPeriods`, `timesheetWeekRange`). For Monday to Friday the day before is a Sunday, which gives the current run again, so the person's open runs, the phone's own copies of sheets, the booking-change check and the manager's last completed run stay empty.
7. By themselves with the script: a timesheet reminder is due until the deadline it names, and a pay report counts the labour of every day up to ten years (price work and expenses still only of the first 80 pay runs).

**Android**

- The same; 4 replaces the words you use now. `bookingSaveOutcome` answers `clearsSelection` and `closesScreen` false for a new booking's `savedWithProblem`; no reading of your own is needed. For 6: any list of your own that steps back through pay runs.

## New rulebook sections

- 1.200.0 — 2026-12-27

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
