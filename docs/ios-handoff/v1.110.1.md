# iOS follow-on — rulebook 1.110.1

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.110.0 → 1.110.1
Packed hash: 1573775d5668a305d4ad6538ee4fc724ca89e3129f96a631ce73580df65b1e32
Rulebook sha256: 19b80e25d2d3ce143bde89831f1b9a7748689274576e8fe0906f751456b61c1d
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
Web files that changed the rules: docs/RULEBOOK.md
Done when:
- [ ] Packed hash in iOS equals 1573775d5668a305d4ad6538ee4fc724ca89e3129f96a631ce73580df65b1e32
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 19b80e25d2d3ce143bde89831f1b9a7748689274576e8fe0906f751456b61c1d)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.110.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.110.1

- **Review of 1.110.0 (personal site audits save, §26).** A "saved already?" check that is refused or cannot answer never stops the save: the app saves anyway, and the web outbox writes the audit's own created time (not server time), so a second write is identical. Before that check, a Retry by someone other than the audit's maker saves nothing and says "Sign in as the person who made this audit, then retry." The creator change of 1.110.0 is Firestore only: Storage uploads (audit photos, claim evidence) still need a listed, active membership (`storage.rules` `orgMember`), pending an owner decision. Accepted: a member's get can tell a missing audit id from another person's (no content revealed). No `lib/canonical` function changed; no new rules change beyond 1.110.0 (the same Firestore rules deploy). `minimumIosBuild` not needed.

## New rulebook sections

- 1.110.1 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
