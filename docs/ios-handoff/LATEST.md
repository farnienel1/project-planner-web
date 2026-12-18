# iOS follow-on — rulebook 1.130.0

Generated 2026-12-18 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.129.0 → 1.130.0
Packed hash: 41d1fa77c3be55f5f187c4f84431050dbf0143ac7fba20d5b75724b1ffd7cdce
Rulebook sha256: b702d08c6385570515d040510499957a66c2469adffd919f96c80ab03768f00f
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 547793eafb5e97e193ab516ad9d24bfff5aa0dfef9dcb405eb661bb462ecdbb7
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: HOME_COMPANY_ONLY_USER_FIELDS, ORGANIZATION_OPEN_REFUSED_MESSAGE, organizationOpenDecision, organizationSessionUser
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/orgSession.ts
Done when:
- [ ] Packed hash in iOS equals 41d1fa77c3be55f5f187c4f84431050dbf0143ac7fba20d5b75724b1ffd7cdce
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b702d08c6385570515d040510499957a66c2469adffd919f96c80ab03768f00f)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.130.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.130.0

- **Opening another company** (§14, Android P264, P265): `organizationSessionUser` (the session users document for a company that is not the home company: no home pay, employment or leave-allowance fields, this company's level, toggles and line manager, `HOME_COMPANY_ONLY_USER_FIELDS`) and `organizationOpenDecision` (`ORGANIZATION_OPEN_REFUSED_MESSAGE`): a cached membership is used; with no membership and no `members` entry a failed read refuses, never the home company's rights. Rules only: web and iOS still keep the home rights while a membership read is slow or failed (follow-up, hand-off).

## iOS work for 1.130.0

iOS work for 1.130.0 (Android P264, P265):

1. Build the session user for a company that is not the person's home company with `organizationSessionUser` (through `CanonicalBusinessEngine`), in place of the Swift shaping in `loadDeviceSessionProfile`. Pay comes from that company's pay profile; the leave allowance comes from its `annualLeaveDefaults`; notification preferences are kept.
2. When opening another company, follow `organizationOpenDecision`:
   - `open` uses the membership (a cached copy too);
   - `wait` shows loading for at most 4 seconds;
   - `refuse` shows `ORGANIZATION_OPEN_REFUSED_MESSAGE` with Retry.
   Remove the fallback to the home company's rights when the membership cannot be read.

## New rulebook sections

- 1.130.0 — 2026-12-18

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
