# iOS follow-on — rulebook 1.164.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.163.0 → 1.164.0
Packed hash: 37c8596cd822ff0d54760dd362daf63a5b0bb1ea2cb047675bc1d4c4813fb8fe
Rulebook sha256: 0aeabecbf9e4461651cae7aa230a24bd624647926431739beb139aec8175a01b
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f2729a8f54d459711775501e01a27ca2f35a3d524c36ef275f8a12c1dfe7693d
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/cross-platform-contract.json, lib/canonical/deadlineList.samples.ts, lib/canonical/deadlineList.test.ts, lib/canonical/deadlineList.ts, lib/canonical/deadlineWrites.ts
Done when:
- [ ] Packed hash in iOS equals 37c8596cd822ff0d54760dd362daf63a5b0bb1ea2cb047675bc1d4c4813fb8fe
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0aeabecbf9e4461651cae7aa230a24bd624647926431739beb139aec8175a01b)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.164.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.164.0

- **The owner's answers on toolbox talks and the deadline list** (24 Dec, all eleven; §23, §39). Three change what the rule gives; the other eight confirm what 1.162.0 and 1.163.0 already do.
- Deadlines due on the same day go A to Z by title (`deadlineList`, `sortDeadlines`, `groupDeadlines`, `deadlineTimeline`); before, two due at the same moment stayed as they were stored and the hour counted. The summary's "Next", and which spelling of a floor or person the filters show first, follow the same order. `deadlineList` takes its `items` in any order; `sortDeadlines` takes the time zone as a third input.
- A job with no deadlines says "No deadlines yet" on All, and each other tab its own words, even with a filter on (`deadlineEmptyText` input `noDeadlines`; `deadlineList` gives it).
- A deadline with no due date reads "No due date" on the website too: the page no longer fills in the moment it was opened, and no longer saves that moment as the due date or in the history (`deadlineItemWriteFields` keeps a missing `due` and `from` null).

## iOS work for 1.164.0

The owner answered all eleven toolbox talk and deadline questions on 24 Dec: the recommendation each time. With this version the rule gives every answer; the iPhone gets them by calling `deadlineList` (hand-off v1.163.0) and the toolbox functions (v1.162.0). Nothing in those two notes waits for the owner any more.

**1. No due date: pass the null.** `FirebaseBackend.swift` (about 13009, `?? Date()`) fills in the moment of loading, so the deadline reads "Due today" every day, and a save stores that moment. `DLDeadline.due` becomes optional: a missing date stays missing, on screen, in what is saved (`due: null`) and in the history lines (`created` and `rescheduled` `from`). The rule then says "No due date", puts it under Later, last, and leaves it off the timeline. Editing it asks for a due date (`deadlineFormSave` refuses without one); Reschedule sets the first one, with "No due date" as the current date.

**2. Two due the same day** go A to Z by title. `deadlineList` does it; give `items` in any order. Called on its own, `sortDeadlines(items, sort, timeZone)` now takes the time zone.

**3. A job with no deadlines** says "No deadlines yet" on All even with a filter on (the other tabs keep their own words, such as "Nothing overdue"), as the iPhone already does. `deadlineList` gives it as `empty`; called on its own, `deadlineEmptyText` takes `noDeadlines: true`.

**4. The other eight answers** are what the rules already do, and what the iPhone changes to:
- a talk is not offered to someone who has not finished signing up (`toolboxTalkRecipientChoices`);
- the talk library is in the rulebook's order (`toolboxTalkPicker`), which replaces the iPhone's own order ("My uploads" last, newest first);
- people are told about a scheduled talk as soon as it is saved (`toolboxTalkIssueWrite`);
- the timeline lists a deadline outside its six weeks with no bar (`bar` null);
- beside each deadline on the timeline, `whenText`;
- "Due date", "Add deadline" and "Everyone" (`DEADLINE_GROUPINGS`, `DEADLINE_LIST_COPY`, `DEADLINE_EVERYONE`);
- Completed on All has Hide / Show (`canCollapse`);
- a completed deadline shows the day it was finished (`dayText`).

`minimumIosBuild` not needed: display only.

## New rulebook sections

- 1.164.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
