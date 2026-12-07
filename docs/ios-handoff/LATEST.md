# iOS follow-on — rulebook 1.111.0

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.109.0 → 1.111.0
Packed hash: ce6905c4d168e6454737b6dab673c35d9d856fc2940b61de8421727355d8b43a
Rulebook sha256: 76aaaa9781faba3a164dbe80f33d77352080852b950c78ad61868ffb0bf43f0b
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
Exports added: toolboxTalkAddedRecipients
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/notificationRecipients.ts
Done when:
- [ ] Packed hash in iOS equals ce6905c4d168e6454737b6dab673c35d9d856fc2940b61de8421727355d8b43a
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 76aaaa9781faba3a164dbe80f33d77352080852b950c78ad61868ffb0bf43f0b)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.111.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.111.0

- **People added to an issued toolbox talk are told** (§13; owner report 7 Dec: the person a talk was sent to heard nothing until "Remind pending"). "Send to further operatives" wrote the new signature rows but no notice on web or iOS. New `toolboxTalkAddedRecipients(currentIds, addedIds, issuer, roster)` → the newly added accounts without the issuer and without anyone already on the issue; each gets one `toolbox_talk_issued` (same title, message, `relatedId` and `catalogue` as the first issue). The first issue (`toolboxTalkRecipients`) and "Remind pending" (`hs_toolbox_reminder`, unsigned people only) are unchanged. Version 1.110.0 is taken by an open change. iOS: call `toolboxTalkAddedRecipients` after `addRecipients` (tracking and scheduled talks) and write the notice through `NotificationService`.

## New rulebook sections

- 1.111.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
