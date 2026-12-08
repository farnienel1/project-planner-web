# iOS follow-on — rulebook 1.121.3

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.121.2 → 1.121.3
Packed hash: 3b4acb41160cb3e79de86f0cf138e24282324450c19ef5272eddb0c39dfe2937
Rulebook sha256: 6f5b5474af24bda70f71e31cf281fbb58a0c276647cbb9e87ada5437136642a8
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 5c02c4b9f1c59a49590b2de6680e8443ab1abbd86e8bdfef94f88b8fddf37411
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: formatOverviewHours, homeHeaderDayLabel
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/dailyOverview.ts, lib/canonical/englishText.test.ts, lib/canonical/englishText.ts, lib/canonical/index.ts
Done when:
- [ ] Packed hash in iOS equals 3b4acb41160cb3e79de86f0cf138e24282324450c19ef5272eddb0c39dfe2937
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 6f5b5474af24bda70f71e31cf281fbb58a0c276647cbb9e87ada5437136642a8)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.121.3)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.121.3

- **P18 addendum, part A (a patch: 1.121.x is not shipped).** Text ready to show, so iOS stops making its own. §6: `dailyOverviewDay` also returns `labourHoursText`, `standardWorkedHoursText`, `overtimeWorkedHoursText` (`formatOverviewHours`, now packed) and `leaveRows` (`{ id, personName, slotLabel }`: `overviewHolidayName`, `leaveHalfDayLabel` under the day's working hours). §23 / §1: Home's header date is `homeHeaderDayLabel` ("Tuesday 8 Dec", `englishText.ts` style `weekdayDayShortMonth`, packed). Web Daily Overview and Home now show these fields; no web text changed (golden days; every day of 2026–2028 against `Intl`). Contract: `ruleCalls` gain `formatOverviewHours`, `homeHeaderDayLabel` (positional `args`) and a `dailyOverviewDay` leave-rows day.

## iOS work for 1.121.3

P18 addendum, part B (iOS). Web PR: feat/p18-daily-overview-gaps (#552). Rulebook 1.121.3 is a patch on the unshipped
1.121.x line. No behaviour change is intended on web; on iOS the only visible changes are the edge cases listed under
each step, where the iPhone today differs from web. Line numbers are `project-planner-ios` **origin/main dd4d5b74**
(read-only); re-check them before editing.

1. **Sync** with `scripts/sync-rulebook-from-web.sh`. New packed functions: `formatOverviewHours(hours)` and
   `homeHeaderDayLabel(atMs, timeZone)`. `dailyOverviewDay` gains `labourHoursText`, `standardWorkedHoursText`,
   `overtimeWorkedHoursText` and `leaveRows`. Contract `ruleCalls` gains `formatOverviewHours`, `homeHeaderDayLabel`
   and a `dailyOverviewDay` leave-rows day. A `homeHeaderDayLabel` case carries positional `args` (`[atMs, timeZone]`)
   instead of `input`: in `CrossPlatformContractTests`, call `callJSON(function, arguments: args)` when `args` is
   present, else `[input]`.
2. **Home's date line (A3, §23).** `Views/HomeView.swift` **494–496** `todayWeekdayLine` uses
   `Date().formatted(.dateTime.weekday(.wide).day().month(.abbreviated))`, in the device's zone and locale. Replace the
   body with `CanonicalBusinessEngine` → `homeHeaderDayLabel(Date().timeIntervalSince1970 * 1000,
   OrganizationRulebookContext.timeZoneIdentifier)` (`Core/RulebookFoundation.swift` 16, the organisation's zone) and keep the call
   site at **729** (`PPGreetingLabel(dateText: todayWeekdayLine, …)`). Nil (a JS throw): fall back to the current text.
   Visible change: a phone in another zone or locale now shows the organisation's day in `en-GB` words, and September
   reads "Sept" (as web; owner to confirm with the 1.121.0 "Sept" decision).
3. **Daily Overview hours text (A1, §6).** `Views/DailyOverviewView.swift` **393–395** `overviewFormatHours` returns
   `ScheduleCoverageFormat.hours(hours)`. Until Daily Overview calls `dailyOverviewDay` (P16 hand-off), make it call the
   packed `formatOverviewHours(hours)`; its callers stay: title count **641** (`"\(…)h"`), standard stat **664**,
   accessibility label **736**, and the overtime fallbacks **363–369** (`dayJobSiteOvertimeText`). Once
   `dailyOverviewDay` drives the screen, read `labourHoursText`, `standardWorkedHoursText` and
   `overtimeWorkedHoursText` instead and delete `overviewFormatHours`. Web prints "{labourHoursText}h booked" as its
   title; the iPhone keeps its own layout ("{text}h" beside the people count). Visible change only if
   `ScheduleCoverageFormat.hours` rounds differently from `formatOverviewHours` (two decimals, no trailing zeros,
   "7.27", "0.01" for 0.005); check against the contract's `formatOverviewHours` cases.
4. **Daily Overview leave rows (A2, §6).** Today: `annualLeaveRevampBlock` **963–983** loops `dayHolidays` and builds
   `OnHolidayRowView(booking:slotLabel:)` with `leaveRowSlotLabel` **957–961** (`leaveHalfDayLabel` under
   `payrollTimePolicy`, **76–78**, the day's policy — same as the rulebook); `OnHolidayRowView` **1649–1705** names the
   person itself (`displayName` **1658–1669**). Switch to the day's `leaveRows` (`{ id, personName, slotLabel }`, same
   order as `holidayIds`): pass `personName` and `slotLabel` into `OnHolidayRowView` and drop `displayName`'s lookup
   and `leaveRowSlotLabel`. Keep "Annual leave · {slotLabel}" (**1698**) and the initials and colours from the name.
   Visible change where the iPhone differs from web today: a user with no first name or surname shows their email only
   when it is not a bare role word (`rosterDisplayName`), an operatives row shows "First Last" from the row (not
   `operative.name`), an id found only through same-email ids now resolves, and a person on neither list reads
   "Team member" (was "On annual leave"). If Daily Overview is not on `dailyOverviewDay` yet, do this step with it.
5. **Tests.** `CrossPlatformContractTests` runs the new `ruleCalls`; add a Home date test for a late-evening UTC
   instant in Europe/London and Australia/Sydney (contract cases) and keep `Rulebook1200Tests` 174–176.

## New rulebook sections

- 1.121.3 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
