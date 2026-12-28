# iOS follow-on — rulebook 1.203.3

Generated 2026-12-28 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.203.2 → 1.203.3
Packed hash: 054767c9124d214cf6ea5068808af707e05ced14d7850efb675700d384b51d42
Rulebook sha256: bb086303f1655d2af39218ee410d24dee0457f8f32e7da7828eafe259280397a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 148bc460a62bd9f758d8ce4e8fcf53812b79e1d880c3cc6970be45cecdf04df0
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: offlineLookIsFinal
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingTombstones.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/offlineLook.samples.ts, lib/canonical/offlineLook.test.ts, lib/canonical/offlineReplace.ts
Done when:
- [ ] Packed hash in iOS equals 054767c9124d214cf6ea5068808af707e05ced14d7850efb675700d384b51d42
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 bb086303f1655d2af39218ee410d24dee0457f8f32e7da7828eafe259280397a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.203.3)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.203.3

- **A booking made and then deleted without a signal does not come back** (§2; Android P971; owner, 28 Dec). "Its create is still queued" now says what it means: never given to Firestore. New `offlineLookIsFinal` says when a look on the server is the last word for a queued delete or Replace. The owner's decision of 4 Nov stays for what the person sees: the booking stays deleted. When Firestore held the create, the server has the booking for a moment before it is deleted there: by §13 the booked person may be told that they are booked and not that it was cancelled, and the job's other managers may be told of a cancellation. Phones only; the website is online only and does not change. The iPhone takes it with its first update after the launch.

## New rulebook sections

- 1.203.3 — 2026-12-28

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
