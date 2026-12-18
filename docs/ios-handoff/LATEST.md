# iOS follow-on — rulebook 1.130.1

Generated 2026-12-18 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.130.0 → 1.130.1
Packed hash: 9c9623c85c0331539a5838319f6245eb2835a540250d0e5b811d5545d95c0594
Rulebook sha256: 92babbe61ad52de7d411b38c5015c494356579e81436821ff8a3612279c85828
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 9290110b2c787b694e09848bf23585b110523ab53170a604150d87e527eb7ed9
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ORGANIZATION_NOT_MEMBER_MESSAGE
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/orgSession.ts
Done when:
- [ ] Packed hash in iOS equals 9c9623c85c0331539a5838319f6245eb2835a540250d0e5b811d5545d95c0594
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 92babbe61ad52de7d411b38c5015c494356579e81436821ff8a3612279c85828)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.130.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.130.1

- **Review of #571 (1.130.0 was not shipped; a patch).** Only the company's creator is the Super Admin in that company (a membership's `isSuperAdmin` never counts; `organizationSuperAdmin` written with it); the creator opens as `creator`; a read that answered with no membership refuses with `ORGANIZATION_NOT_MEMBER_MESSAGE`; the pay wording says "while private pay is on".

## iOS work for 1.130.1

Review of #571 (1.130.0 not shipped):
- `organizationSessionUser`: a membership's `isSuperAdmin` never makes the person the Super Admin in that company; only its creator is. The result now also sets `organizationSuperAdmin`. Do not copy the home company's `organizationSuperAdmin` into another company.
- `organizationOpenDecision`: the creator opens as `source: 'creator'` (checked before a membership). A read that answered (`loaded`) with no membership and no `members` entry refuses with the new `ORGANIZATION_NOT_MEMBER_MESSAGE` ("You're not a member of this company."), not the connection message. `open` does not mean active: check `organizationSessionUser(...).profile.isActive` and show the deactivated screen when it is false.

## New rulebook sections

- 1.130.1 — 2026-12-18

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
