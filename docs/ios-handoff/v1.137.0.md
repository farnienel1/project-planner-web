# iOS follow-on — rulebook 1.137.0

Generated 2026-12-21 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.135.0 → 1.137.0
Packed hash: 5e48647eb07a340ed92034eb967a19a516e5e1751019f0e0e52b59dd3e6fdb12
Rulebook sha256: efeb8c2146d014d45fff82adcbea90078cb7f0857bc6de2c9576dd01b8151e28
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f967638a53bb9a6b67f3606eee503c6334fc2e62f5904071da4b41f399200b0a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE, MATERIAL_ORDER_ONE_WHOLESALER_TITLE, MATERIAL_RESEND_REVIEW_COPY, TIMESHEET_CHANGE_SCAN_RUNS, TIMESHEET_LINES_FAILED_MESSAGE, TIMESHEET_OVERTIME_LINE_MIN_HOURS, TimesheetPayrollLinesError, formatTimesheetHours, materialOrderWholesalerCheck, partitionMaterialsForResend, personRateHistoryIds, resendHeadline, resendSubheadline, signedTimesheetChangeForPeriod, timesheetBookingDocuments, timesheetLinkedOperative, timesheetPayrollLines, timesheetPayrollLinesOrThrow, timesheetScheduleLabel, timesheetSignedCopyStoredFields, timesheetSignedLiveLines, timesheetSignedSnapshot
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/leaveDecisions.ts, lib/canonical/mainMenuRows.ts, lib/canonical/materialDelivery.ts, lib/canonical/materialSendReview.ts, lib/canonical/offlinePolicy.ts, lib/canonical/rosterPlaceholders.ts, lib/canonical/scheduleSources.ts, lib/canonical/secondBooking.ts, lib/canonical/timesheetPayrollLines.ts, lib/canonical/warningRows.ts, lib/canonical/warningSeverity.ts, lib/canonical/worksLists.ts
Done when:
- [ ] Packed hash in iOS equals 5e48647eb07a340ed92034eb967a19a516e5e1751019f0e0e52b59dd3e6fdb12
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 efeb8c2146d014d45fff82adcbea90078cb7f0857bc6de2c9576dd01b8151e28)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.137.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.137.0

- **The Android six** (owner 21 Dec: keep the iPhone's behaviour; web's own pages unchanged). P380: `severity` on every `operativeClashGroups` (high), `managerClashGroups` (medium), `unbookedLabourRows` / `unbookedLabourRowsOnDay` (high) and `unverifiedOperativeRows` (low) row; `warningSeverityCounts`, `WARNINGS_PRIORITY_LEGEND_TEXT`, `WARNINGS_EMPTY_PRIORITY_TEXT`, `WARNINGS_EMPTY_TITLE` (the 1.117.0 sha test now hashes the rows without `severity`; the parity fixture's clash and unbooked rows gain it). P381: `mainMenuRowDetails`, `MAIN_MENU_DETAIL_ROW_IDS`. P370: `secondBookingPrompt`, `secondBookingTimeLabel`, `secondBookingPlaceLabel`, `SECOND_BOOKING_TITLE`, `SECOND_BOOKING_ADD_LABEL`, `SECOND_BOOKING_CANCEL_LABEL`. P330: `worksListUnmatchedOperative`, `WORKS_LIST_UNMATCHED_OPERATIVE_TITLE`, `WORKS_LIST_UNMATCHED_OPERATIVE_MESSAGE`, `WORKS_LIST_RETRY_LABEL` (§21 match: a row on one of the person's ids counts too, where the iPhone matched by email only). P410: `holidayBookedForYouNotice`, `holidayCancelledByManagerNotice`, `HOLIDAY_BOOKED_FOR_YOU_NOTICE_TITLE`, `HOLIDAY_CANCELLED_BY_MANAGER_NOTICE_TITLE`, `leaveOperativeRowIdForAccount` (dates in the organisation zone, where the iPhone's booked notice used the phone's format). P411: `OFFLINE_ACTIONS` `annual_leave.remove_for_other` online only (the iPhone queued it), `OTHER_LEAVE_REMOVE_COPY`. Review of the six (same version): `isPlaceholderOperativeRosterRow`, `isPlaceholderManagerRosterRow` (the iPhone's placeholder tests, used by `mainMenuRowDetails`, `worksListUnmatchedOperative`, `leaveOperativeRowIdForAccount`; a stored `isPlaceholder` is no longer read); `warningSeverityCounts` keys on `resolutionKey` else `id`, compared exactly; `secondBookingPrompt` drops labour bookings before `bookingSavePlan`; `secondBookingTimeLabel` prints stored clock text as it is and an unknown slot as Custom; job number and site as stored; leave notices always print "for " and upper-case `relatedId`. Owner answers 21 Dec: P370 keep as iPhone, P330 also other ids, P410 fill the blank name, P411 online only.

## iOS work for 1.137.0

## iOS work (keep the iPhone's behaviour; call the rulebook)

1. **P380 Warnings priorities:** read `severity` from the rulebook rows and `warningSeverityCounts` for the High / Medium / Low tiles; show `WARNINGS_PRIORITY_LEGEND_TEXT` under the list and `WARNINGS_EMPTY_TITLE` / `WARNINGS_EMPTY_PRIORITY_TEXT` when empty. Same words as today.
2. **P381 More sheet detail lines:** `mainMenuRowDetails` replaces `MainMenuCatalog` detail counts (clients, projects, small works, operatives, managers, qualifications).
3. **P370 My Schedule second booking:** `secondBookingPrompt` decides whether to ask "Another booking this day"; same words and buttons.
4. **P330 Projects / Small works:** `worksListUnmatchedOperative` decides when to show "Jobs couldn’t be matched to you" with Retry. The rulebook also counts an Operatives row whose id is one of the person's ids (§21), where the iPhone matched by email only: a few more people find their row; nobody loses it.
5. **P410 leave notices:** `holidayBookedForYouNotice` / `holidayCancelledByManagerNotice` build the notice (title, message, id); dates are the company's days ("8 Dec 2026 (FULL DAY)"), where the booked notice used the phone's date format. `leaveOperativeRowIdForAccount` picks the row id written on leave booked for someone.
6. **P411 remove someone else's leave:** online only (`annual_leave.remove_for_other`); the iPhone queued it offline and said "deleted" — it now needs a connection. Words from `OTHER_LEAVE_REMOVE_COPY`.

## Owner answers (21 Dec)

- P370: keep as iPhone — only manager-schedule bookings trigger the question. Pass the person's own manager-schedule bookings of the day before, the day and the day after (as `wouldClashProbe` does); labour bookings are dropped by the rule.
- P330: also match by the person's other ids (§21) — a few more people find their row; nobody loses one.
- P410: fill the blank name — "Your manager" (booked) / "Manager" (cancelled). Note: the iOS slot-change notice (`OperativeAnnualLeaveViews.swift`, about line 1605) falls back to "Manager"; the rulebook's booked / slot-changed notice says "Your manager" — iOS changes to the rulebook's word.
- P411: online only — iOS stops queuing the removal offline.

## Other differences the iPhone takes from the rulebook

- `warningSeverityCounts` drops repeats exactly as `uniqueActive`: key = `resolutionKey`, else `id`, compared exactly.
- Placeholder rows are decided in the rulebook with the iPhone's own tests (operatives: "placeholder" in name or email, "initial operative" in the name, or id `INITIAL-PLACEHOLDER`; managers: "placeholder" only): `isPlaceholderOperativeRosterRow`, `isPlaceholderManagerRosterRow`. Pass rows with their names and emails; a stored `isPlaceholder` flag is not read.
- `leaveOperativeRowIdForAccount` returns the row id as stored (iOS writes the upper-case `uuidString`) and trims the emails it compares (iOS does not trim).
- Leave notices always write "for " before the dates and use the leave id upper case as `relatedId` and in the key.
- `secondBookingTimeLabel` prints the stored clock text as it is, and an unknown slot word as "Custom"; job number and site name are printed as stored.

## Web pages not changed (owner: keep web as it is)

- Web Warnings legend and empty text use their own wording; web has no More sheet; web My Schedule does not ask about a second booking; web Projects has no "couldn’t be matched" message; web's remove-leave words are "Delete annual leave" / "Annual leave removed."

## New rulebook sections

- 1.137.0 — 2026-12-21
- 1.136.0 — 2026-12-21

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
