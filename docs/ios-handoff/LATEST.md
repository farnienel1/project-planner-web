# iOS follow-on — rulebook 1.144.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.143.0 → 1.144.0
Packed hash: f256562356b8a6a846d6bd1f00d98c3cfd02974b7b9fa2c54938764e0ff54408
Rulebook sha256: a4f9551db3ec4dac927c93765844efea8db8411fa0a019e313eb84a6641f85b9
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f6b6c697ddf9b750f8313f6f5180b87561a7500a44cdeb65797c9d0ee8f9bfe1
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: EDIT_BOOKING_SLOT_LABELS, LEAVE_ROW_STATUS_LABELS, TEAM_LEAVE_SOON_DAYS, annualLeaveTeamFilter, annualLeaveTeamSorted, annualLeaveTeamTrades, canViewJobActiveUsers, editSlotChips, editSlotChoices, editSlotSave, editSlotSelected, editSlotWord, editSlotWordKnown, formatSubcontractorBookingLabel, jobActiveUserHoursText, jobActiveUsers, leaveAlsoOff, leaveCalendarDayColour, leaveDaysText, leaveRecordColour, leaveRowStatus, leaveRowsForPerson, leaveSpanText, parseBookedPeopleFields, resolveSubcontractorBookingPeople, subcontractorBookingPeopleWriteFields, teamLeaveSoon
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/editBookingSlot.ts, lib/canonical/index.ts, lib/canonical/jobActiveUsers.ts, lib/canonical/launchDisplay.test.ts, lib/canonical/leaveDisplay.ts, lib/canonical/subcontractorBookingPeople.ts
Done when:
- [ ] Packed hash in iOS equals f256562356b8a6a846d6bd1f00d98c3cfd02974b7b9fa2c54938764e0ff54408
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 a4f9551db3ec4dac927c93765844efea8db8411fa0a019e313eb84a6641f85b9)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.144.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.144.0

- **Leave display, a job's Active users, Edit booking's slots and a sub contractor booking's people are rulebook rules** (Android launch P20, P32, P74, P75, P218). What web already did moved unchanged, locked by a golden record taken before the move (`lib/scheduling/r1144Golden.test.ts`).
- **P20** (§9): `leaveRowsForPerson`, `leaveRowStatus`, `LEAVE_ROW_STATUS_LABELS`, `leaveSpanText`, `leaveDaysText`, `teamLeaveSoon`, `TEAM_LEAVE_SOON_DAYS`, `leaveAlsoOff`, `leaveCalendarDayColour`, `leaveRecordColour`, `annualLeaveTeamFilter`, `annualLeaveTeamSorted`, `annualLeaveTeamTrades`. `teamLeaveSoon`, `leaveAlsoOff` and `leaveRecordColour` are new, based on the iPhone; web does not call them.
- **P32** (§21): `jobActiveUsers`, `canViewJobActiveUsers`, `jobActiveUserHoursText`. One visible change on web: on Active users, a person's manager schedule bookings filed under two of their ids are one row, and a booking under an old id shows the person's name (they were separate rows, some reading "Staff member").
- **P74** (§4.3): `editSlotChoices`, `editSlotSave`, `editSlotChips`, `editSlotSelected`, `editSlotWord`, `editSlotWordKnown`, `EDIT_BOOKING_SLOT_LABELS`. Web calls the parts, not `editSlotChoices`.
- **P75, P218** (§37): `subcontractorBookingPeopleWriteFields`; `resolveSubcontractorBookingPeople`, `parseBookedPeopleFields` and `formatSubcontractorBookingLabel` are packed. A contact name of spaces only is left out.
- Contract: `ruleCalls` for each.

## iOS work for 1.144.0

## iOS work (leave lists, Active users, Edit booking, sub contractor people)

**Nothing breaks if you wait.** The iPhone keeps its own copies until it calls these.

| Swift copy | Rulebook function |
|---|---|
| `Project Planner/Views/HolidayView.swift` "Upcoming leave", "Your requests", row spans and titles | `leaveRowsForPerson({ records, todayDayKey, timeZone, nonWorkingDayKeys })`; `records` from `leaveRecordsForAccount` |
| `HolidayView.swift` the team hero's "N soon" and away today | `teamLeaveSoon({ records, people, todayDayKey, timeZone, nonWorkingDayKeys, roster })`; `people` from `annualLeaveTeamPeople` |
| `HolidayView.swift` "Also off: …" | `leaveAlsoOff({ record, teamRecords, people, roster, timeZone, nonWorkingDayKeys })` |
| `HolidayView.swift` calendar colours; team search, sort and trade | `leaveCalendarDayColour`, `leaveRecordColour`; `annualLeaveTeamFilter`, `annualLeaveTeamTrades` |
| `Project Planner/Views/ProjectActiveOperativesView.swift`, `ProjectDetailView.swift` people, days, hours, day rows, who may open it | `jobActiveUsers(input)`, `jobActiveUserHoursText`, `canViewJobActiveUsers(viewer, job, managers)` |
| `BookingHoursEditSheet.swift` `slotOffered`, `openedTimesForChiplessSlot`, `validateAndSave` | `editSlotChoices(input)`, `editSlotSave(input)`; pass `fullDayBreakRemoved` to keep a Full day's break choice as today |
| `SubcontractorStore.saveBooking` `bookedOperativeNames(subcontractor:)` | `subcontractorBookingPeopleWriteFields(contactIds, subcontractor)`; null when the firm is not loaded |

**What to know:**
- Leave out `paidHours` on the bookings given to `jobActiveUsers`; the rule then prices each one on its own day.
- `people` and `unlinked` are separate lists; the iPhone shows both today.
- `editSlotSave`: a null time means remove the field. Send the result through `bookingUpdateWriteFields` or `managerSiteBookingUpdateWriteFields`.
- **"Your requests" needs `requests` and `declined` together.** The iPhone list also shows declined leave (`HolidayView.swift:1449`); `requests` leaves it out. Without `declined`, rows disappear. `declined` uses the iPhone's own test (last day today or later). Sort the joined list newest first, as now.
- **Do not take `isBreakRemoved` from `editSlotSave` yet.** For an unchanged AM or PM the iPhone keeps the stored value; `editSlotSave` writes false, as web does. The flag is in the booking fingerprint, so the change could reopen a signed timesheet. Keep your own value until the owner answers question 5 (Full day saved unchanged).
- "Also off" changes on the iPhone in two ways: approved leave with a cancellation still waiting counts (§9), and the rule compares leave days, not date ranges, so weekends and bank holidays inside a range no longer match.

**Waiting for the owner** (`docs/OWNER_DECISIONS.md`, 23 Dec P20 to P218): joining back-to-back leave into one row, the order of requests, the Active users questions, and a Full day, AM or PM saved unchanged. Keep today's screens for those until then.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync.

## New rulebook sections

- 1.144.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
