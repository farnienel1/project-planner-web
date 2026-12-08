# iOS follow-on — rulebook 1.120.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.119.0 → 1.120.0
Packed hash: 6dfb07474f3a65daabc8d64dc100c5f394c9356a644d166e2c73d5ce01aeafeb
Rulebook sha256: 0cd8007b8ea4fffd24d5585367ddba3530848fa7fe5feff977b2a8492b288ee9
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
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/offlinePolicy.ts
Done when:
- [ ] Packed hash in iOS equals 6dfb07474f3a65daabc8d64dc100c5f394c9356a644d166e2c73d5ce01aeafeb
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0cd8007b8ea4fffd24d5585367ddba3530848fa7fe5feff977b2a8492b288ee9)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.120.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.120.0

- **Site audits in the offline table** (§2, §29; owner decision 8 Dec 2026, Android): `OFFLINE_ACTIONS` gains `site_audit.submit: 'allowedOffline'`. iOS already kept a submitted project site audit and its photos on the phone and sent them later (`SiteAuditOfflineStore`, §29), but the table had no row, so `offlineAvailability` answered online only and Android, which reads the table, would have refused it offline. Only project site audits: personal site audits (§26) are not in the table, so online only on the phones. iOS queues project audits without reading the row; Android reads it. Materials, material orders and deadlines stay online only (owner decision 8 Dec; iOS already disables them offline). Web is online only and changes nothing on screen. No security rule change, no Firebase deploy; `minimumIosBuild` not needed.

## New rulebook sections

- 1.120.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
