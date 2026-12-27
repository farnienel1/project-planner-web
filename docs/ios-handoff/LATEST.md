# iOS follow-on — rulebook 1.200.1

Generated 2026-12-27 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.200.0 → 1.200.1
Packed hash: f99831935b83adfb3c4845bd2d03c35a50508af12f07b8fb5a96a48378a3ee90
Rulebook sha256: 7db2a76b3dc72c9e878843ee77c92d9d611771801d5034143ffcef951c150847
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: a06421cd6074a8ff724d7c00dacb2eee0cbc46e688576b491b2ee1ed80aab383
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: bookingConflictAnswerHolds
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingReplace.ts, lib/canonical/bookingSavePlan.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts
Done when:
- [ ] Packed hash in iOS equals f99831935b83adfb3c4845bd2d03c35a50508af12f07b8fb5a96a48378a3ee90
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 7db2a76b3dc72c9e878843ee77c92d9d611771801d5034143ffcef951c150847)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.200.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.200.1

- **An answer to a double booking holds for the bookings it was given for** (§5; found by Android, P964). Android kept ✓ and Replace for the person and the day, so a colleague's booking that came in after the answer was booked over, or with Replace removed, without a question. `bookingSavePlan` takes `{ value, bookingIds }` as a decision and asks again when it no longer holds; the rule is `bookingConflictAnswerHolds` (new), which the website's Schedule form now calls in place of its own. A choice without ids is read as before, so nothing changes for an app that passes none. No page, button or step changes.

## iOS work for 1.200.1

An answer to a double booking (✓ or Replace) holds for the bookings it was given for. No page, button or step changes.

**iPhone** (nothing is needed before the sync; the answers it passes are read as before)

1. Schedule keeps ✓ per person and day while the form stays open (`ScheduleConflictRow.rowId`, suffix "clash"); Replace already removes only the bookings its row showed. After the launch, with the owner's yes: ask `bookingConflictAnswerHolds({ value, answeredFor, clashBookingIds })` when the bookings change, so a booking that came in after the answer is asked about.

**Android**

- Pass `{ value, bookingIds }` as the decision in `bookingSavePlan`: `bookingIds` are the row's `clashBookingIds` when the button was pressed. A row that comes back unresolved is asked again. Keep nothing of your own beside it.

## New rulebook sections

- 1.200.1 — 2026-12-27

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
