# iOS follow-on — rulebook 1.135.0

Generated 2026-12-21 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.134.0 → 1.135.0
Packed hash: 7afdca781dacd5ced2e53b698cac320daeb0dcffc6876741e90bf6b51d13291d
Rulebook sha256: c84428f77953cb04823d39b3682cf47385c3b39a91e0a419791162d9def401a3
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 9b48eb0bb5eb544f5240baeb99c85fc696fa8e28ea7ca34749bfaea7a0da86f1
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: HOLIDAY_BOOKED_FOR_YOU_NOTICE_TITLE, HOLIDAY_CANCELLED_BY_MANAGER_NOTICE_TITLE, MAIN_MENU_DETAIL_ROW_IDS, OTHER_LEAVE_REMOVE_COPY, SECOND_BOOKING_ADD_LABEL, SECOND_BOOKING_CANCEL_LABEL, SECOND_BOOKING_TITLE, WARNINGS_EMPTY_PRIORITY_TEXT, WARNINGS_EMPTY_TITLE, WARNINGS_PRIORITY_LEGEND_TEXT, WORKS_LIST_RETRY_LABEL, WORKS_LIST_UNMATCHED_OPERATIVE_MESSAGE, WORKS_LIST_UNMATCHED_OPERATIVE_TITLE, holidayBookedForYouNotice, holidayCancelledByManagerNotice, leaveOperativeRowIdForAccount, mainMenuRowDetails, secondBookingPlaceLabel, secondBookingPrompt, secondBookingTimeLabel, warningSeverityCounts, worksListUnmatchedOperative
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/leaveDecisions.ts, lib/canonical/offlinePolicy.ts, lib/canonical/parity-fixture.json, lib/canonical/scheduleSources.ts, lib/canonical/warningRows.ts, lib/canonical/worksLists.ts, lib/canonical/mainMenuRows.ts, lib/canonical/secondBooking.ts, lib/canonical/warningSeverity.ts
Done when:
- [ ] Packed hash in iOS equals 7afdca781dacd5ced2e53b698cac320daeb0dcffc6876741e90bf6b51d13291d
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 c84428f77953cb04823d39b3682cf47385c3b39a91e0a419791162d9def401a3)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.135.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.135.0

- **The Android six** (owner 21 Dec: keep the iPhone's behaviour; web's own pages unchanged). P380: `severity` on every `operativeClashGroups` (high), `managerClashGroups` (medium), `unbookedLabourRows` / `unbookedLabourRowsOnDay` (high) and `unverifiedOperativeRows` (low) row; `warningSeverityCounts`, `WARNINGS_PRIORITY_LEGEND_TEXT`, `WARNINGS_EMPTY_PRIORITY_TEXT`, `WARNINGS_EMPTY_TITLE` (the 1.117.0 sha test now hashes the rows without `severity`; the parity fixture's clash and unbooked rows gain it). P381: `mainMenuRowDetails`, `MAIN_MENU_DETAIL_ROW_IDS`. P370: `secondBookingPrompt`, `secondBookingTimeLabel`, `secondBookingPlaceLabel`, `SECOND_BOOKING_TITLE`, `SECOND_BOOKING_ADD_LABEL`, `SECOND_BOOKING_CANCEL_LABEL`. P330: `worksListUnmatchedOperative`, `WORKS_LIST_UNMATCHED_OPERATIVE_TITLE`, `WORKS_LIST_UNMATCHED_OPERATIVE_MESSAGE`, `WORKS_LIST_RETRY_LABEL` (§21 match: a row on one of the person's ids counts too, where the iPhone matched by email only). P410: `holidayBookedForYouNotice`, `holidayCancelledByManagerNotice`, `HOLIDAY_BOOKED_FOR_YOU_NOTICE_TITLE`, `HOLIDAY_CANCELLED_BY_MANAGER_NOTICE_TITLE`, `leaveOperativeRowIdForAccount` (dates in the organisation zone, where the iPhone's booked notice used the phone's format). P411: `OFFLINE_ACTIONS` `annual_leave.remove_for_other` online only (the iPhone queued it), `OTHER_LEAVE_REMOVE_COPY`.

## iOS work for 1.135.0

## iOS work (keep the iPhone's behaviour; call the rulebook)

1. **P380 Warnings priorities:** read `severity` from the rulebook rows and `warningSeverityCounts` for the High / Medium / Low tiles; show `WARNINGS_PRIORITY_LEGEND_TEXT` under the list and `WARNINGS_EMPTY_TITLE` / `WARNINGS_EMPTY_PRIORITY_TEXT` when empty. Same words as today.
2. **P381 More sheet detail lines:** `mainMenuRowDetails` replaces `MainMenuCatalog` detail counts (clients, projects, small works, operatives, managers, qualifications).
3. **P370 My Schedule second booking:** `secondBookingPrompt` decides whether to ask "Another booking this day"; same words and buttons.
4. **P330 Projects / Small works:** `worksListUnmatchedOperative` decides when to show "Jobs couldn’t be matched to you" with Retry. The rulebook also counts an Operatives row whose id is one of the person's ids (§21), where the iPhone matched by email only: a few more people find their row; nobody loses it.
5. **P410 leave notices:** `holidayBookedForYouNotice` / `holidayCancelledByManagerNotice` build the notice (title, message, id); dates are the company's days ("8 Dec 2026 (FULL DAY)"), where the booked notice used the phone's date format. `leaveOperativeRowIdForAccount` picks the row id written on leave booked for someone.
6. **P411 remove someone else's leave:** online only (`annual_leave.remove_for_other`); the iPhone queued it offline and said "deleted" — it now needs a connection. Words from `OTHER_LEAVE_REMOVE_COPY`.

## Owner questions (recommendation picked meanwhile)

- P370: only manager-schedule bookings are listed and asked about (as the iPhone). Should a labour booking that day count too? Recommend: keep the iPhone's rule.
- P330: count an Operatives row on one of the person's ids (§21) as well as on their email? Recommend: yes (the rulebook's person rule).
- P410: when the manager has no name, the notice says "Your manager" / "Manager" (the iPhone printed nothing). Recommend: yes.
- P411: removing someone else's leave online only (the iPhone queued it). Recommend: online only, as the spec says.

## Web pages not changed (owner: keep web as it is)

- Web Warnings legend and empty text use their own wording; web has no More sheet; web My Schedule does not ask about a second booking; web Projects has no "couldn’t be matched" message; web's remove-leave words are "Delete annual leave" / "Annual leave removed."

## New rulebook sections

- 1.135.0 — 2026-12-21

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
