# iOS follow-on — rulebook 1.100.0

Generated 2026-12-01 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.98.0 → 1.100.0
Packed hash: 879e868faadb1685d073b867f0be941d50b3aa3a6ca5bb860df65b4de480ea4f
Rulebook sha256: 57c681deb0d84a05f3e8e9720e58baf842929a9bd5287ebc6638ac748b59386f
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 713114761ecf204c48aba9480e004c0e725c00286dc2c9818f2574d36c98cf92
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TIMESHEET_REVIEWER_CHANGES_DEFAULT_NAME, TIMESHEET_REVIEWER_CHANGES_HEADING, timesheetReviewerChangesForPerson
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/timesheetClarity.ts, lib/canonical/timesheetReviewerChanges.ts
Done when:
- [ ] Packed hash in iOS equals 879e868faadb1685d073b867f0be941d50b3aa3a6ca5bb860df65b4de480ea4f
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 57c681deb0d84a05f3e8e9720e58baf842929a9bd5287ebc6638ac748b59386f)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.100.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.100.0

- **The person sees what the line manager changed on their bookings** (§8, owner bug 1 Dec: booking adjustments did not show for the user while price work / expense decisions did): new `timesheetReviewerChangesForPerson`, `TIMESHEET_REVIEWER_CHANGES_HEADING`, `TIMESHEET_REVIEWER_CHANGES_DEFAULT_NAME`, types `TimesheetReviewerChangeRow`, `TimesheetReviewerChanges` (`lib/canonical/timesheetReviewerChanges.ts`) — rows from the sheet's `reviewerBookingEdits` booking records of the current signature, before → after or Removed, with who made it. Display only. Web: a "Changed by your line manager" card on the person's timesheet period page and sign screen. No storage change (`before` already stored on every reviewer record since 1.90.0).

## iOS work for 1.100.0

## iOS work for 1.100.0 (owner bug 1 Dec)

1. **"Changed by your line manager" on My Timesheet.** Call `timesheetReviewerChangesForPerson({ sheet, liveBookings, jobs, roster, timeZone })` through `CanonicalBusinessEngine` on the person's own timesheet (and the sign screen), passing the sheet dictionary with `operativeSignedAt` and `reviewerBookingEdits` exactly as stored, the jobs (`id`, `jobNumber`, `name`), the roster rows (`id`, `firstName`, `surname`) and the organisation zone. Draw the result with the same card as "Changed since you signed" (`heading`, `summary`, rows: `dayLabel`, `title`, `beforeText` struck through → `afterText` bold, `chipLabel` with `tone`, `accessibilityLabel`; three rows then `showAllLabel`). Show it when `rows` is not empty; never on the reviewer's screen. No Swift wording of its own.
2. **Check `before` is written.** iOS reviewer booking writes must keep passing `before` (`timesheetReviewerEditBefore`) to `timesheetReviewerBookingEditRecord` for every ⚙ / ✕ / trim, not only in Make changes sessions — a record without it shows only the booking as left.

`minimumIosBuild`: not needed (display only).

## New rulebook sections

- 1.100.0 — 2026-12-01

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
