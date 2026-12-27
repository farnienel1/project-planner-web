# iOS follow-on — rulebook 1.199.1

Generated 2026-12-27 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.199.0 → 1.199.1
Packed hash: 87b45e78de2f5951cc2b066724f14a6c4082e64dd7a55d3df30b0bab52443d68
Rulebook sha256: e4c33794861fe3251e4e49cfcebef392a703213f3eb0c48248ee4381e51c0911
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: be90b3069326653c526bf7f38dd96c4482758717b398ca7fec9ffa8b44b2d34d
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/employmentChangeBack.samples.ts, lib/canonical/employmentChangeBack.test.ts, lib/canonical/userProfile.ts
Done when:
- [ ] Packed hash in iOS equals 87b45e78de2f5951cc2b066724f14a6c4082e64dd7a55d3df30b0bab52443d68
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e4c33794861fe3251e4e49cfcebef392a703213f3eb0c48248ee4381e51c0911)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.199.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.199.1

- **A change of employment type taken back before it has counted for a whole day stores no change** (§4.4, §8; the owner's decision of 13 November, item 18): `applyEmploymentTypeChange` answers no change when the stored one is still to come or is from today and the type before it is chosen again, whatever day is picked. An admin who planned "self-employed from 5 January" for somebody PAYE and took it back in December, or corrected a wrong choice the same day with Today or Tomorrow, stored "self-employed until that day": every earlier day then read as self-employed, stood on a timesheet, and the leave allowance began on that day. Only the script changes; both apps already hand it the stored change. As before: one record holds one change. A change that has counted for a day or more and is then taken back still gives the days before it the other type, and a new change replaces the older one; the cure for both is a list of changes, as for pay rates, in its own version.

## iOS work for 1.199.1

One repair of `applyEmploymentTypeChange`, for every app: a change of employment type that is taken back before it has counted for a whole day stores no change, whatever day is picked. Before, every earlier day read as the other type.

**Take the packed script, the contract file and the rulebook with the next sync.** An app without this script still stores the old answer, so the versions for the shops need it. No `minimumIosBuild`: an older build is not refused anything, and what it stores is what it stores today.

**iPhone**

- Nothing in Swift: `UserStore.withEmploymentType` already hands over `previousTransitionFrom` and `previousEffectiveAt`, and a missing answer already removes both stored fields.

**Android**

- Give `applyEmploymentTypeChange` the stored `employmentTypeTransitionFrom` and `employmentTypeEffectiveAt` as `previousTransitionFrom` and `previousEffectiveAt`, and when the answer holds null for both, remove both fields from the stored record (the person's, and the pay profile's).

## New rulebook sections

- 1.199.1 — 2026-12-27

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
