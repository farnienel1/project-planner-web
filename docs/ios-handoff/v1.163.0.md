# iOS follow-on — rulebook 1.163.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.162.0 → 1.163.0
Packed hash: bf02602d82a334d8bfeb665350fc85c33896d7541a722c2982015abaebc4ad86
Rulebook sha256: 0b4ab4455d232568b06592eccdb2166a368ea3f80940ec8ea9d0ecc10f1b3b99
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d4a7e76e41b6388d014db24f6e18972bdf6f6161c6c7dbe9edd378833229331e
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: DEADLINE_ALL_LOCATIONS, DEADLINE_ALL_TRADES, DEADLINE_EVERYONE, DEADLINE_GROUPINGS, DEADLINE_LIST_COPY, DEADLINE_NO_FILTERS, DEADLINE_SORTS, DEADLINE_TIMELINE_DAYS, deadlineCard, deadlineEmptyText, deadlineFiltersActive, deadlineFloors, deadlineItemDisplay, deadlineList, deadlineLocationOptions, deadlineResponsibleOptions, deadlineShortDayText, deadlineTimeline, deadlineTradeOptions, filterDeadlines, groupDeadlines, sortDeadlines
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/deadline-list-samples.json, lib/canonical/deadlineList.samples.ts, lib/canonical/deadlineList.test.ts, lib/canonical/deadlineList.ts, lib/canonical/index.ts, lib/canonical/warningCards.test.ts, lib/canonical/warningCards.ts
Done when:
- [ ] Packed hash in iOS equals bf02602d82a334d8bfeb665350fc85c33896d7541a722c2982015abaebc4ad86
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0b4ab4455d232568b06592eccdb2166a368ea3f80940ec8ea9d0ecc10f1b3b99)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.163.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.163.0

- **A job's deadline list is a rulebook rule** (§23), moved from web: `deadlineList` (the whole screen) and its parts `deadlineCard`, `deadlineItemDisplay`, `deadlineFloors`, `deadlineShortDayText`, `deadlineTradeOptions`, `deadlineLocationOptions`, `deadlineResponsibleOptions`, `deadlineFiltersActive`, `filterDeadlines`, `sortDeadlines`, `groupDeadlines`, `deadlineTimeline`, `deadlineEmptyText`; the words and choices `DEADLINE_LIST_COPY`, `DEADLINE_GROUPINGS`, `DEADLINE_SORTS`, `DEADLINE_NO_FILTERS`, `DEADLINE_ALL_TRADES`, `DEADLINE_ALL_LOCATIONS`, `DEADLINE_EVERYONE`, `DEADLINE_TIMELINE_DAYS`.
- Two visible changes on web, both to follow rules already settled: a moved deadline reads "Moved 3 days from 27 Nov", or "Brought forward 3 days from 27 Nov" when it moved earlier (1.94.0 wording; it read "+3d slip" or "moved"), only "Moved" when no first due date is stored, and nothing once it is back on its first due date (it read "moved"); and a person filed under two ids is one choice in the Responsible filter and finds all their deadlines (every id a person goes by; before, two choices with half each). Everything else is as it was, locked by a record taken before the move (`deadline-list-samples.json`).
- An expired qualification's card on Warnings says "Dismissing hides this for everyone until a new expiry date is saved." (`warningCard`; P600); it said "on web and iOS". Wording only.
- Contract: `ruleCalls` for each.

## iOS work for 1.163.0

## iOS work (a job's deadline list)

Line numbers are iOS `main` at cd9b924f, in `Project Planner/Views/`.

**1. The list.** Call `deadlineList({ items, tab, search, trade, location, responsible, criticalOnly, grouping, sort, canManage, contextKind, roster, nowMs, timeZone })` once and draw its answer: `tabs` (with counts), `summary`, the three choice lists, `groups` (each with `rows` ready to draw), `timeline` and `empty`. `roster` is the company's users documents. The filters are fields of their own beside `items`; there is no `filters` key. `nowMs` is epoch milliseconds, `timeZone` the company's zone.

**The order of `items` matters.** Give each row of the stored `items` array through `parseDeadlineItem`, narrowed with `scopedDeadlines`, in the order they are stored. Do not sort them: the rule does. Null rows are left out by the rule. The iPhone reads the document with `parseDeadlineDocument` today (`FirebaseBackend.swift` 12993), which sorts by due date and then by id. With that list, two deadlines due at the same moment can come out the other way round from the website, in the sections, on the timeline and as the summary's "Next"; and a floor or a name stored in two spellings can read differently in the choices. The deadlines, counts and sections are the same. So an app that only has the `parseDeadlineDocument` list may pass it as it is until it can keep the stored order, but must not say it matches the website for those ties.

**The names to pass and read.**
- `sort` is a key of `DEADLINE_SORTS`: `due`, `critical`, `leastProgress`, `trade`, `responsible`. The iPhone's `DLSort` calls the first two `dueDate` and `criticalFirst`; passed as they are, they silently give due-date order. `grouping` (`DEADLINE_GROUPINGS`) and `tab` (`DEADLINE_TABS`) have the iPhone's own keys.
- `responsibleOptions` are `{ value, label }`: draw the `label`, pass the `value`. A filter left out or blank is off; `DEADLINE_NO_FILTERS` holds the words for "all".
- Each of `groups` is `{ id, title, tone, showFloors, canCollapse, rows }`: `showFloors` false leaves the floors off its cards, `canCollapse` true gives it a Hide / Show button (it opens shown).
- `empty` is `{ title, message, action, actionLabel }`, `action` being `add`, `clearFilters` or null; it is null when there is a section to show.
- `timeline` is `{ days, startDayKey, todayAt, weeks, rows, empty }`: `todayAt` is where today's line goes, `weeks` the "w/c 18 Nov" headings, and each row has `whenText` for the words beside its title.
- A row's `id` is the deadline's stored id, not the id the iPhone makes in the app (`DLModels.swift`); open the deadline by the stored one.

**2. A person filed under two ids** is one choice and finds all their deadlines. `DLFilterSort.responsible(of:)` makes two choices today. Show `responsibleValue` as the chosen one, not the value that was picked: it can change once the users documents have loaded.

**3. The timeline.** `timeline.rows[].bar` is `{ from, days }` counted in days from the left edge, or null when none of it is in the six weeks; `dueAt` is where the ◆ goes. The iPhone pulls such a bar to the edge today.

**4. The moved tag** already uses `deadlineMovedNote`; it comes ready as `movedText`. One new case: a rescheduled deadline with no first due date stored says "Moved" (`DLModels.swift` `movedNote` 322 shows nothing).

**5. No due date.** The rule shows a deadline with no due date as "No due date", under Later and off the timeline. The iPhone fills in the moment it loads (`FirebaseBackend.swift` 13009, `?? Date()`), so it reads "Due today" and would still do so through the rule; the website does the same. Leave that line until the owner has answered (below), then pass the null.

**6. Warnings.** An expired qualification's note now reads "Dismissing hides this for everyone until a new expiry date is saved." The iPhone does not show this sentence today; it comes ready as `warningCard`'s `note` once Warnings calls it (v1.149.0 note).

| Swift copy | Rulebook |
|---|---|
| `DLModels.swift` `DLGrouping` 410, `DLFilter` 433, `DLSort` 452 | `DEADLINE_GROUPINGS`, `DEADLINE_TABS`, `DEADLINE_SORTS` |
| `DLFilterSort` 475–579 (`responsible(of:)` 478, `responsibleOptions` 497, `locationOptions` 511, `matches` 526, `sorted` 542) | `deadlineList` (parts: `deadlineResponsibleOptions`, `deadlineLocationOptions`, `filterDeadlines`, `sortDeadlines`) |
| `localFloorGroup` 346, `groups()` 728–805 (`dateGroups` 743, `floorGroups` 769, `keyed` 790) | `groupDeadlines` |
| trades 668, `clearFilters` 687 | `deadlineTradeOptions`, `DEADLINE_NO_FILTERS` |
| `DLDeadline.display` 312, `movedNote` 322, `DLTone` 582 | `deadlineCard` (`view`, `movedText`, `edge`) |
| `timelineItems()` 813; `DLComponents.swift` `offsetDays` 388 | `deadlineTimeline` |
| `DLScreens.swift` empty words 185–231; `DLComponents.swift` "Anyone" 766, `caption` 860 | `deadlineEmptyText`, `DEADLINE_LIST_COPY`, `dayText` |

**Differences waiting for the owner** (24 Dec): deadlines due the same day (iPhone A to Z), a job with no deadlines while a filter is on, bars outside the six weeks, the timeline's words, the small words, hiding completed deadlines, the date on a completed one, and a deadline with no due date. The rule follows the website until answered.

`minimumIosBuild` not needed: display only.

## New rulebook sections

- 1.163.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
