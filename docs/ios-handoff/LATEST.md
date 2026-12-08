# iOS follow-on — rulebook 1.117.1

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.117.0 → 1.117.1
Packed hash: 74866d176bf13e11b085adf41584ecf6898decd905c4a8316640b708fe85bbf2
Rulebook sha256: dc37b2d568554529278e1b6ba28f283c1cdfc374415731cf188d023c87312a79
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
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPerson.ts, lib/canonical/canonical.test.ts, lib/canonical/formerPeople.ts, lib/canonical/payrunSnapshot.test.ts, lib/canonical/payrunSnapshot.ts
Done when:
- [ ] Packed hash in iOS equals 74866d176bf13e11b085adf41584ecf6898decd905c4a8316640b708fe85bbf2
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 dc37b2d568554529278e1b6ba28f283c1cdfc374415731cf188d023c87312a79)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.117.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.117.1

- **Hardening of 1.117.0, and merge of 1.116.0** (review of #538). The 1.117.0 roster index skips a malformed row (not an object) and reads `formerIds`, `aliasIds` and `personIds` only when they are arrays, and the former-people index is built only when an id matches no current person, so a malformed row never throws where the old scan did not reach it. `unbookedLabourRows` no longer throws on a row with a missing name (the shared collator reads it as text; `localeCompare` on a missing name threw). Well-formed data gives exactly the 1.115.1 outputs (the 1.117.0 sha256 tests are unchanged). Brings in 1.116.0 (§7 Payrun Snapshot links) from the integration branch. No stored field, rule or permission changes; no Firebase deploy; no `minimumIosBuild`.

## New rulebook sections

- 1.117.1 — 2026-12-08
- 1.116.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
