# iOS follow-on — rulebook 1.114.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.113.3 → 1.114.0
Packed hash: efcecd0c38fe87e7105ec33532c713338ca18cd16abffb63379cf03a967c336c
Rulebook sha256: 5d5c0e37fe56dae34d907a378992fb66b258654c9812c36ee9c3bda4eb6eb004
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
Web files that changed the rules: docs/RULEBOOK.md, storage.rules
Done when:
- [ ] Packed hash in iOS equals efcecd0c38fe87e7105ec33532c713338ca18cd16abffb63379cf03a967c336c
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 5d5c0e37fe56dae34d907a378992fb66b258654c9812c36ee9c3bda4eb6eb004)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.114.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.114.0

- **A company's creator not listed in its `members` map uploads site audit photos and claim evidence** (§26, §16, §24; owner decision 8 Dec: "yes"). Since 1.110.0 such a creator may write their personal audits, price work and expenses in Firestore (`payeClaimOwnerWriter`: the `'c'` claim, billing open), but Storage `orgMember` counted only the home company's users document or a `members` entry, so their photo and evidence uploads were refused. `orgMember` now also counts the organisation's `creatorUserId`, as `authClaimsForPerson` gives `'c'` (a members entry or the creator, the membership there not deactivated); the organisation document is the one `orgOpen` already reads. Unchanged: billing open (`orgOpen`, as Firestore `orgBillingOpen`), a deactivated membership, another company (being creator of one company gives nothing in another), size and type, own-folder checks on `personalSiteAudits/{uid}` and `payeClaims/{uid}`, and staff / admin paths (`staffLike`, `adminLike` read the members entry or the home users document, so the creator is not staff or admin there through this). Every member-level Storage path (site audits, tasks, H&S, qualification certificates, logo and profile reads) now admits such a creator, as Firestore `canAccessOrganization` already does. In practice a creator is in `members` (the create-company rule writes `members: {creator: 'admin'}`); this covers damaged or older data. Emulator suite `tests/creatorStorageUpload.rules.test.ts`. No `lib/canonical` function changed. **Storage rules deploy needed.** `minimumIosBuild` not needed (no app change).

## New rulebook sections

- 1.114.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
