# iOS follow-on — rulebook 1.192.1

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.192.0 → 1.192.1
Packed hash: b410cdb5d6708e126cdc519311baf7c4af811ec2ca0e7a11f1b3743fe6c6ffd9
Rulebook sha256: 042d84b511e86aaa7a16780d6114542e444cd6dbc766e92598460c992979f591
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 50fe35b0344efa289b026fee44b8764886cb0cc6f7ef211165e3c5fd85523e17
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules
Done when:
- [ ] Packed hash in iOS equals b410cdb5d6708e126cdc519311baf7c4af811ec2ca0e7a11f1b3743fe6c6ffd9
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 042d84b511e86aaa7a16780d6114542e444cd6dbc766e92598460c992979f591)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.192.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.192.1

Firestore rules: company ids.

- **Company ids** (§16): `orgIdsMatch` compares two ids as text, and the id of a new company is a UUID, all in capitals or all in small letters, that no company has yet in either form. Every id the apps make is of that form, so nothing changes for anybody using them. Companies that exist keep their id. No app code.
- **Deploy:** the Firestore rules, right after the merge, by the Firebase rules deploy workflow. No index, Storage or Functions change. `minimumIosBuild`: no.

## iOS work for 1.192.1

Firestore rules only: company ids are compared as text, and a new company's id is a UUID, all in capitals or all in small letters, that no company has yet in either form (§16).

**iPhone and Android: no code change.** Both already make such ids (a UUID). Take the packed script, the contract file and the rulebook with the next sync, as usual.

## New rulebook sections

- 1.192.1 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
