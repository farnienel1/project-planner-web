# iOS follow-on — rulebook 1.110.0

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.109.0 → 1.110.0
Packed hash: 4238c859636d6033a0e43363d01cfd659d3ad74d171c751503b7f778bd06aef9
Rulebook sha256: 63aff7d6fe578d5a3d117de4d53e7890139b2e5f1f4fac7cf996c46b61dec4b7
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
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules
Done when:
- [ ] Packed hash in iOS equals 4238c859636d6033a0e43363d01cfd659d3ad74d171c751503b7f778bd06aef9
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 63aff7d6fe578d5a3d117de4d53e7890139b2e5f1f4fac7cf996c46b61dec4b7)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.110.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.110.0

- **A personal site audit saves, and Retry saves it** (§26, §16; owner report 7 Dec: "Site Temps · 2026-12-07", 4 of 4 photos uploaded, refused with "Missing or insufficient permissions" on every Retry, while a project audit saved). Cause: before writing, the web outbox asked the server whether the audit was saved already with a plain get of `personalSiteAudits/{id}`, and the read rule (owner only, through `resource.data.ownerUserId`) refuses a get of an audit that does not exist yet (`resource` is null), for every person, so the save never ran (web since 1.68.0, #389; iOS has no such check). Rules: `personalSiteAudits` `get` now answers a member "not there" for an audit not saved yet (`resource == null`; an existing audit is still the owner's only; `list` unchanged), and `payeClaimOwnerWriter` (personal audits, price work, expenses, their reports) is the `canAccessOrganization` membership (`'c'` claim, billing open) instead of a non-empty organisation role, so a company's creator who is not in its `members` map is no longer refused while they can read. Web: the "saved already?" check asks the owner's query, which the current rules allow, so a stuck "Not sent" audit saves on Retry as soon as the web release is live, before the rules deploy. No shared function changed. **Firestore rules deploy needed.** `minimumIosBuild` not needed.

## New rulebook sections

- 1.110.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
