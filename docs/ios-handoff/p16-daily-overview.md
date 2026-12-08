# iOS hand-off — P16: Daily Overview from the rulebook's `dailyOverviewDay` (1.118.0 + 1.118.1 + 1.120.0)

Web PR: feat/daily-overview-rulebook. Read with `docs/ios-handoff/v1.118.1.md` (the sync steps; 1.118.1 completes 1.118.0). Line numbers below are
`project-planner-ios` **origin/main 4e6b6dd3** (iOS 1.108.0); re-check them before editing.

## What changed on web

Daily Overview's whole day is now one rulebook function, `dailyOverviewDay(input)` in `lib/canonical/dailyOverview.ts`,
packed into `canonical-business.js` together with `dailyOverviewSettings` (the day's settings from the organisation
document). Web's `buildDailyOverview` is a thin wrapper around it and shows exactly what it showed before (19 golden
days, all recorded from 1.117.1, pass unchanged).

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

## 2. Add the engine wrappers (`Project Planner/Canonical/CanonicalBusinessEngine.swift`)

Next to `unbookedLabourRowsOnDay` (about line 860), in the same style as the other `decode` wrappers:

```swift
/// RULEBOOK 1.118.0 §6: Daily Overview's whole day (`dailyOverviewDay`). Plain JSON in and out; nil when the script did not answer.
static func dailyOverviewDay(_ input: CanonicalDailyOverviewDayInput) -> CanonicalDailyOverviewDay? {
    decode(CanonicalDailyOverviewDay.self, function: "dailyOverviewDay", arguments: [input])
}

/// RULEBOOK 1.118.0 §6: the day's settings from the organisation document (`dailyOverviewSettings`); nil while the
/// open organisation's document is not loaded (keep what you had).
static func dailyOverviewSettings(_ input: CanonicalDailyOverviewSettingsInput) -> CanonicalDailyOverviewSettings? {
    decode(CanonicalDailyOverviewSettings.self, function: "dailyOverviewSettings", arguments: [input])
}
```

`dailyOverviewSettings` takes `{ organizationId, liveOrganizationId, data, dayKey, timeZone, now }`:
- `data` is the organisation document as stored, with Timestamps as `{ seconds, nanoseconds }`, the contract's instant shape;
- `now` is ISO-8601.

It gives `payrollPolicy`, `payrollPolicyState`, `includeWeekendsForUnbookedLabour`,
`excludedUserIdsFromUnbookedWarnings` and `weekendCoverage`. Pass them as the day input's `settings`, and add
`bankHolidayDayKeys` (the region's bank holidays; iOS already has them for `dailyOverviewLeaveRows`). This replaces
reading `payrollTimePolicy`, `warningDetection` and the scheduled change separately in the view.

Rules for the input:
- **Clocks are text.** `workStartTime` / `workEndTime` go in as "HH:mm", as the booking readers give them. A clock
  stored as an instant must be turned into "HH:mm" in the organisation zone first: an ISO string clock is read as
  written (UTC), and that would be wrong in summer time. Web does this in `buildDailyOverview.ts` (`plainClocks`).
- **Which bookings to send.** You may send only the bookings near the day; the output is identical.
  - Exact window: labour, manager-site and subcontractor bookings whose stored instant is from 00:00 on `dayKey − 1`
    to 00:00 on `dayKey + 2` (organisation zone, end excluded).
  - Leave: every leave record whose `startDayKey…endDayKey` covers `dayKey`. Keep records with no day keys.
  - The tight window (bookings whose organisation-zone day is `dayKey`) also gives identical output.
  - `lib/daily-overview/dailyOverviewDayContract.test.ts` proves both windows on all 19 golden days. Send everything
    else (users, operatives, jobs, subcontractors) whole.

`CanonicalDailyOverviewDayInput` and `CanonicalDailyOverviewDay` are `Codable` mirrors of the shapes above. Use
`lib/canonical/dailyOverview.ts` types as the source; field names are the same. The input builder belongs in one place
(a store or a `DailyOverviewInput` helper), not in the view:
- Dates go to ISO-8601 instants.
- The zone is `OrganizationRulebookContext` / the open organisation's zone.
- The documents are the current organisation's stores only (AGENTS rule 2).

## 3. Prove it with the fixtures before deleting anything

Add `ProjectPlannerTests/DailyOverviewDayContractTests.swift`. For every entry of `CrossPlatformContract.json`
`dailyOverviewDays`:
0. Call `dailyOverviewSettings(entry.settingsInput)` and assert the result equals `entry.settingsExpected`.
1. Pass `entry.input` straight to the script and assert the result equals `entry.expected`. This proves the packed script.
2. Decode `entry.input` into `CanonicalDailyOverviewDayInput`, encode it again, call the wrapper and assert it equals
   `entry.expected`. This proves the Swift `Codable` shapes lose nothing.
3. Build the input from Swift models for at least the "admin day" and "manager day" cases (the same documents as
   `lib/daily-overview/dailyOverviewGolden.fixtures.ts`) and assert the result equals `entry.expected`. This proves
   the Swift input builder.

The 19 cases:
- admin, manager, operative and no-viewer days;
- overtime at two rates;
- half-day leave cover, plus its manager scope;
- weekend with coverage on and off;
- bank holiday inside multi-day leave, and the day before it;
- deleted person plus subcontractor bookings;
- subcontractor bookings hidden from a manager;
- office, WFH, site survey and custom places;
- America/New_York;
- London's clock change (Sunday 29 March 2026): a booking stored at 00:00Z on the day shows; one at 23:30Z the day
  before does not; clocks stored as instants are read in BST;
- New York's clock change (Sunday 8 March 2026): 04:30Z is the day before, and 03:30Z the next day is still the 8th;
- the days either side of a working-hours change scheduled from 24 November 2026 (× 1.5 before, × 2 from).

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

Delete the Swift copy only after every check in step 3 passes for all 19 cases. Delete its now-dead helpers in the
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
2. **Bank holiday inside multi-day leave.** Answered 8 Dec (item 6, 1.120.0): nobody counts as unbooked on a bank
   holiday. See "1.120.0" below.

## 1.120.0 — the owner's choices on the 15 days where the iPhone differed (8 Dec)

Web PR: fix/daily-overview-owner-choices. Read `docs/ios-handoff/notes/v1.120.0.md` (the short list) with this section.
Line numbers are `project-planner-ios` **origin/main dd4d5b74**; re-check them before editing.

| Item | Owner chose | What iPhone users see after the switch | iOS work |
|---|---|---|---|
| 1 Row order | rulebook / web | Labour AM, Full, PM, custom (by name), then managers, then subcontractors; one row per person per job (today: by start time then name, one row per booking) | delete `mergedPersonRows` sort (1945–2019), `timeSlotOrder` (2168–2177); show `jobCards[].people` in order |
| 2 Row lines | iPhone words, both apps | No change | rows show `people[].subtitle`; delete `timesOnlySubtitle` (1940–1944) and the `scheduleCoverageSubtitle` calls on Daily Overview rows (1196–1201, 1958–2003) |
| 3 Header overtime | iPhone words, both apps | No change ("4.5h OT × 1.5 = 6.75h"; several rates "12h OT") | show `overtimeText ?? (overtimeWorkedHours > 0 ? "\(h)h OT" : "0h OT")`; delete `dayJobSiteOvertimeText` (350–370) |
| 4 Subcontractor rows | rulebook / web | "Steele Roofing · Sam Steele, Ann Steele" as the row name, stored booked names when no contact ids (today: the firm name, names from contact ids only) | rows from `people[]` (kind `subcontractor`) |
| 5 Unknown job | rulebook / web | A booking whose job is not loaded shows on an "Unknown job" card (today hidden: `if let project`, 1076–1097) | cards from `jobCards`, `jobId == nil` → no job link |
| 6 Bank holiday | nobody unbooked | No unbooked people (or Half-day unbooked rows) on a bank holiday on Daily Overview, Warnings, Book labour and Home | Daily Overview: already passes `bankHolidayDayKeys` (125). Warnings / Book labour / Home: add `bankHolidayDayKeys` to the three input structs and payloads (notes v1.120.0, item 4) |
| 7 Same person, any case | bug fix | One row and one count for a person whose bookings use ids in another letter case or an alias | nothing beyond the switch (iOS `overviewPersonKey`, 405–417, is deleted with the copy) |
| 8 Overtime colour | bug fix: explicit flag | Amber only on "OT only" rows (today every row with clock times and overtime, `emphasizedOvertime`) | colour from `people[].overtimeColour`; delete `subtitleOvertime` / `pillOvertime` derivation |

Fixtures: `dailyOverviewDays` now has 20 days (the twentieth: "one person under ids in another letter case (1.120.0)").
The step-3 checks above apply unchanged.

## 1.121.0 — P18, the review gaps

Read `docs/ios-handoff/notes/v1.121.0.md`. For Daily Overview: pass reader rows (`dateMs`) to `dailyOverviewDay`
as they are (no ISO conversion in Swift); `dayLabel` is now the same text on both apps; bank holidays for
`settings.bankHolidayDayKeys` come from `bankHolidayDayKeysForRegion` once `BankHolidayService` calls it.

