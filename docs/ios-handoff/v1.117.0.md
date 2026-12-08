# iOS follow-on — rulebook 1.117.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.115.1 → 1.117.0
Packed hash: c3abc1216db8818c2fc3d536b5918329e96aef94ae2e88a1655f9076241b0dcc
Rulebook sha256: 099726187cb09b3ff465024c936333c5bb4c824179527bb374c591ce9fc6145f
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
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPerson.ts, lib/canonical/canonical.test.ts, lib/canonical/formerPeople.ts, lib/canonical/index.ts, lib/canonical/scheduleSources.ts, lib/canonical/warningRows.ts
Done when:
- [ ] Packed hash in iOS equals c3abc1216db8818c2fc3d536b5918329e96aef94ae2e88a1655f9076241b0dcc
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 099726187cb09b3ff465024c936333c5bb4c824179527bb374c591ce9fc6145f)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.117.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.117.0

- **No behaviour change; faster lookup** (§5 warnings, owner instruction 8 Dec: iPhone Warnings load faster). `operativeClashGroups`, `managerClashGroups` / `personDayItems` and `unbookedLabourRows` gave the same rows as before but scanned the whole roster per booking. `bookingPersonResolver(people)` (`bookingPerson.ts`) indexes the accounts, catalogue, managers rows and former people once per call (first matching row per id and per email, in the given order, as `resolveBookingPerson` picks it; `formerPersonIndex` keeps the latest deleted, first on a tie) and answers exactly as `resolveBookingPerson`; `bookingPersonKeyOf` is `bookingPersonKey` from an already resolved person. `unbookedLabourRows` groups people by email once, formats each day's label once and sorts names with one collator (`localeCompare(…, undefined, { sensitivity: 'base' })` is defined as that collator's `compare`). Nothing is cached across calls or organisations. `canonical.test.ts` locks every output on a generated 300-person / ~2,900-booking roster with duplicate emails, former and alias ids, ghosts, deleted and inactive people, managers, case and whitespace differences against the outputs of 1.115.1. No stored field, rule or permission changes; no Firebase deploy; no `minimumIosBuild` (iOS takes the mirror sync only).

## New rulebook sections

- 1.117.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
