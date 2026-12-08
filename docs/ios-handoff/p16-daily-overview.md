# iOS hand-off — P16: Daily Overview from the rulebook's `dailyOverviewDay` (1.118.0)

Web PR: feat/daily-overview-rulebook. Read with `docs/ios-handoff/v1.118.0.md` (the sync steps). Line numbers below are
`project-planner-ios` **origin/main 4e6b6dd3** (iOS 1.108.0); re-check them before editing.

## What changed on web

Daily Overview's whole day is now one rulebook function, `dailyOverviewDay(input)` in `lib/canonical/dailyOverview.ts`,
packed into `canonical-business.js`. Web's `buildDailyOverview` is a thin wrapper around it and shows exactly what it
showed before (15 golden days, recorded from 1.117.1, pass unchanged).

- **Input** (`DailyOverviewDayInput`, plain JSON):
  - `dayKey` (`YYYY-MM-DD`), `now` (ISO-8601), `timeZone` (the organisation's IANA zone);
  - `jobs`, `bookings` (labour; `date` as ISO-8601), `managerSiteBookings`, `holidays`, `users`, `userIdAliases`,
    `operatives`, `subcontractorBookings`, `subcontractors` — the stored documents' fields, `id` included;
  - `settings`: `payrollPolicy` or `payrollPolicyState`, `includeWeekendsForUnbookedLabour`,
    `excludedUserIdsFromUnbookedWarnings`, `weekendCoverage`, `bankHolidayDayKeys`;
  - optional `viewer` and `enforcedReads` (the team scope, `dailyOverviewScopeFor`).
- **Output** (`DailyOverviewDay`, plain JSON; rows name documents by id, every text is made):
  - `dayLabel`, `isToday`, `isWeekday`;
  - `labourHours`, `standardWorkedHours`, `overtimeWorkedHours`, `overtimeBreakHours`, `overtimeText`, `overtimeMultiplier`;
  - `peopleCount`, `jobsCount`, `bookedPeopleCount`, `unbookedCount`, `unbookedNames`;
  - `leaveCoverRows` (with `dayKey`);
  - `officeCount`, `wfhCount`, `onSiteCount`, `officeBookingIds`, `wfhBookingIds`, `siteSurveyBookingIds`,
    `customGroups`, `otherGroups`, `siteSurveyRows`, `holidayIds`;
  - `jobCards` (each with `people` rows: name, initials, subtitle, pill, hours, Type chip `cell`, `bookingParts`, OT clock
    hours and multipliers), `empty`.

## 1. Sync

Run `scripts/sync-rulebook-from-web.sh` (see v1.118.0.md). `CrossPlatformContract.json` gains a top-level
`dailyOverviewDays` array. `CrossPlatformContractTests` only reads `root["collections"]`, so nothing breaks.

## 2. Add the engine wrapper (`Project Planner/Canonical/CanonicalBusinessEngine.swift`)

Next to `unbookedLabourRowsOnDay` (about line 860), in the same style as the other `decode` wrappers:

```swift
/// RULEBOOK 1.118.0 §6: Daily Overview's whole day (`dailyOverviewDay`). Plain JSON in and out; nil when the script did not answer.
static func dailyOverviewDay(_ input: CanonicalDailyOverviewDayInput) -> CanonicalDailyOverviewDay? {
    decode(CanonicalDailyOverviewDay.self, function: "dailyOverviewDay", arguments: [input])
}
```

`CanonicalDailyOverviewDayInput` and `CanonicalDailyOverviewDay` are `Codable` mirrors of the shapes above. Use
`lib/canonical/dailyOverview.ts` types as the source; field names are the same. The input builder belongs in one place
(a store or a `DailyOverviewInput` helper), not in the view:
- Dates go to ISO-8601 instants.
- The zone is `OrganizationRulebookContext` / the open organisation's zone.
- The documents are the current organisation's stores only (AGENTS rule 2).

## 3. Prove it with the fixtures before deleting anything

Add `ProjectPlannerTests/DailyOverviewDayContractTests.swift`. For every entry of `CrossPlatformContract.json`
`dailyOverviewDays`:
1. Pass `entry.input` straight to the script and assert the result equals `entry.expected`. This proves the packed script.
2. Decode `entry.input` into `CanonicalDailyOverviewDayInput`, encode it again, call the wrapper and assert it equals
   `entry.expected`. This proves the Swift `Codable` shapes lose nothing.
3. Build the input from Swift models for at least the "admin day" and "manager day" cases (the same documents as
   `lib/daily-overview/dailyOverviewGolden.fixtures.ts`) and assert the result equals `entry.expected`. This proves
   the Swift input builder.

The 15 cases:
- admin, manager, operative and no-viewer days;
- overtime at two rates;
- half-day leave cover, plus its manager scope;
- weekend with coverage on and off;
- bank holiday inside multi-day leave, and the day before it;
- deleted person plus subcontractor bookings;
- subcontractor bookings hidden from a manager;
- office, WFH, site survey and custom places;
- America/New_York.

## 4. Then replace the Swift copy (`Project Planner/Views/DailyOverviewView.swift`)

Only once step 3 passes. The view reads `CanonicalBusinessEngine.dailyOverviewDay(...)` once per render input change,
not once per row. Replace, then delete:

| Lines (origin/main) | What it computes now | Comes from |
|---|---|---|
| 101–131 `dayBookings`, `dayHolidays`, `dayLeave` | the day's bookings and leave | `jobCards[].bookingIds`, `holidayIds` |
| 133–180 `overviewScope`, `labourBookingInScope`, `managerBookingInScope`, `holidayInScope`, `scopedManagerBookings`, `scopedSubcontractorBookings` | team scope | `viewer` / `enforcedReads` in the input |
| 182–235 office / WFH / site survey / custom lists | place groups | `officeBookingIds`, `wfhBookingIds`, `siteSurveyBookingIds`, `customGroups`, `otherGroups`, `siteSurveyRows` |
| 237–260 `onSitePeopleCount`, `officePeopleCount`, `wfhPeopleCount` | counts | `onSiteCount`, `officeCount`, `wfhCount` |
| 262–291 `unbookedLabourRows`, `unbookedAllNames`, `unbookedAllRows` | unbooked people | `unbookedCount`, `unbookedNames` |
| 292–309 `bookedPeopleCount` | booked people | `bookedPeopleCount` |
| 310–396 `dayJobSiteHourSplits` … `overviewFormatHours` | hours, overtime, multiplier, text | `labourHours`, `standardWorkedHours`, `overtimeWorkedHours`, `overtimeBreakHours`, `overtimeText`, `overtimeMultiplier` |
| 405–440 `overviewPersonKey`, `bookingsByProject`, `displayedProjectIds` | job cards and their order | `jobCards` (ordered) |
| 610–628 glance counts and bar fractions | headline figures | `peopleCount`, `unbookedCount`, place counts (fractions stay in SwiftUI) |
| 823–835 `leaveCoverRows` | Half-day unbooked card | `leaveCoverRows` |
| 1821–1944 `ProjectBookingCard` sorting, counts, hours, OT, `cardBookedText`, `paidHoursPill`, `timesOnlySubtitle` | one job card | `jobCards[]` fields |
| 1945–2019 `mergedPersonRows` | a job's person rows | `jobCards[].people` |
| 2168–2177 `timeSlotOrder` | row order | already ordered in `people` |
| 2184–2195 `dailyOverviewManagerName` | manager row name | row `name` (check `BookLabourFlowView` / `HomeView` callers first) |
| 2207–2216 `DailyOverviewTypeChip.kind` | Type chip | row `cell` (`tone`, label) |

Stays in SwiftUI:
- layout, navigation, date picker and `shiftOverviewDay`;
- edit sheets and saves (`saveOperativeBookingEdit`, `saveManagerBookingEdit`);
- the Book labour gate (`canBookLabour`; see the owner question below);
- delete actions;
- colours.

Also check these other callers on origin/main (`git grep`) before deleting a helper:
- `HomeView.swift` (Who's on today);
- `BookLabourFlowView.swift`;
- `WarningsComputation.swift` (`leaveCoverRowsOnDay`, `unbookedLabourRowsOnDay`; the Warnings screen keeps using them);
- `DailyOverviewScopeSupport`;
- the tests `DailyOverviewBookingPersonTests`, `DailyOverviewOtherRowTests` and `Rulebook1600Tests`. Re-point them at
  `dailyOverviewDay`; do not delete them.

## 5. Delete only after the fixtures match

Delete the Swift copy only after all three checks in step 3 pass for all 15 cases. Delete its now-dead helpers in the
same change (feature-completeness: no second calculator left to call). If a case does not match, trace the first
divergence in this order: input documents, then zone, then settings. Report it to the web agent; never patch a Swift
number.

## Open owner questions (no behaviour changed)

1. **Who may book labour from Daily Overview.**
   - iOS: `UserStore.canOpenJobScheduling()` → rulebook `canScheduleOperatives` (every admin and manager level).
   - Web: `DailyOverviewScreen.tsx:144` uses `hasAdminAccess(user) || user.permissions?.manager`.
   - They differ:
     - a manager-level person without the stored `permissions.manager` flag can book on iOS but not on web;
     - a person with `permissions.manager` set but in operative mode can book on web but not on iOS.
   - Proposed: both apps call `canScheduleOperatives`, which is a web change. Waiting for the owner.
2. **Bank holiday inside multi-day leave.**
   - On a bank holiday, Daily Overview lists the person on leave as *unbooked*, because the bank holiday is cut out of
     their leave and the unbooked rule does not know about bank holidays.
   - Everyone else is listed unbooked that day too.
   - This is recorded as-is in the golden "bank holiday inside multi-day leave" case.
