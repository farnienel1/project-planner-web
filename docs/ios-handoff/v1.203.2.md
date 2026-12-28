# iOS follow-on — rulebook 1.203.2

Generated 2026-12-28 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.203.1 → 1.203.2
Packed hash: 4ae17c38fd10576c65da9e310ce248e8c81492111890739f94930ef7d0b14800
Rulebook sha256: aa71906ab8dc5a831e44844241fd93b9f541aab146a7bb573b51c230c4147da1
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: da74410491c63e912abf3ef9257834a3faa9516d2726227faf73c48777addf3a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/documentBrandHeader.ts
Done when:
- [ ] Packed hash in iOS equals 4ae17c38fd10576c65da9e310ce248e8c81492111890739f94930ef7d0b14800
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 aa71906ab8dc5a831e44844241fd93b9f541aab146a7bb573b51c230c4147da1)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.203.2)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.203.2

- **The heading of the weekly report PDF** (§29.1; owner, 28 Dec): the company name at the left of the band, the logo alone on its tile at the right. Until now the rule said that the logo and the name stand side by side there (1.112.0). The iPhone drew it so until its launch version of 27 Dec, which took the website's heading; the website drew no logo. The website draws it now; nothing more changes on the iPhone; Android follows.
- Website only: "Skip this step" on each step of "Team & data" in the set-up of a new company (owner, 28 Dec).

## New rulebook sections

- 1.203.2 — 2026-12-27

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
