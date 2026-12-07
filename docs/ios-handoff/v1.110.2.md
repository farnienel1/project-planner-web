# iOS follow-on — rulebook 1.110.2

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.110.1 → 1.110.2
Packed hash: 2d79c12866c71adb31470c4bbc88452b5caf803ce4f89c1f1a6acde3ce8d27d2
Rulebook sha256: fac93a1d3338d6d9f2812eb2659562d6d642effee45c3e5f97cb2954e968763c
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
- [ ] Packed hash in iOS equals 2d79c12866c71adb31470c4bbc88452b5caf803ce4f89c1f1a6acde3ce8d27d2
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 fac93a1d3338d6d9f2812eb2659562d6d642effee45c3e5f97cb2954e968763c)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.110.2)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.110.2

- **Review of 1.110.1 (§26).** "Save anyway" after a failed "saved already?" check is narrowed: only a **personal** audit, and only when the check is **refused** (permission-denied). A check that cannot reach the server (offline, unavailable, deadline exceeded, a timeout) keeps the audit "Not sent" with its error for Retry, as before 1.110.1, so an unreachable server never leaves it stuck on sending; a project audit is never saved after a failed check, refused or not (a stored copy may have been edited since, and a stale outbox copy must not merge over it). The wrong-person message reads "Photos uploaded, but the audit was not saved. Sign in as the person who made this audit, then retry." (no doubled "Retry"). No `lib/canonical` function or rules change. `minimumIosBuild` not needed.

## New rulebook sections

- 1.110.2 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
