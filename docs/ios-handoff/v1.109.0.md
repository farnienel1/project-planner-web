# iOS follow-on — rulebook 1.109.0

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.108.0 → 1.109.0
Packed hash: ff2312558b741f10b8ef9148c1756de70c05d12503449bd2f45f705822666041
Rulebook sha256: e9291e99bec94dc037d7502cb69db9314b312ebced84b2763754907dd270dafc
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
Exports added: variationNumberReuseSentConfirm
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/recordsDocuments.ts, lib/canonical/variationNumbers.ts, lib/canonical/variations.test.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals ff2312558b741f10b8ef9148c1756de70c05d12503449bd2f45f705822666041
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e9291e99bec94dc037d7502cb69db9314b312ebced84b2763754907dd270dafc)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.109.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.109.0

- **A number sent to the client may be used again on an open variation, after a question** (§22; owner decision 7 Dec on job C646 1 Carnaby Street, which has no VO-001: VO-003 → VO-002 was refused as "retired"). `variationNumberChangeChoice` no longer refuses a number because a variation that was sent to the client held it: a number another LIVE variation holds now is still taken (`variationNumberTakenMessage`, any status); any other number may be used, and when it was on a variation sent to the client (removed since, or renumbered since) the new question `variationNumberReuseSentConfirm(number, nowNumber)` is asked first ("VO-002 was on a variation sent to the client that has since been removed. The client may already have a VO-002. Use VO-002 again for this variation?"; "… that is now VO-006. …"). The sent question wins over the never-sent ones. `variationNumberRetiredMessage` is no longer returned (kept for older callers). `variationRenumberPlan` keeps such a reused number on the open variation whose own last renumber gave it (its last `numberHistory` `to`; a removed variation is read as removed whatever its status), still repairs any other open holder of that number (older duplicates), and never hands it, or any other number ever issued, to another variation; `nextVariationNumber`, `variationNumberTaken`, the pinned / order-locked / permission / format checks and `variationNumberChangeWriteFields` / `variationNumberChangeSequence` are unchanged. New wording for `VARIATION_REMOVE_NUMBER_TEXT` (`variationRemoveConfirmText`), `VARIATION_TRACKER_NUMBER_NOTE` and `VARIATION_NUMBER_HELP_TEXT`. Wording fix: the `variations` passed to the number change are the stored variations of the job, removed included, plus any shown variation stored only in its settings copies. Wording: the Remove question, the tracker note and Help say the admin or manager is asked first whenever another variation had the number (sent or not). No Firebase rules deploy. **`minimumIosBuild`: raise it to the iOS 1.109.0 sync build** (`platformConfig/app`, §18) when that build ships: an iPhone on 1.108.0 that opens the tracker of a job after a sent-number reuse shows a renumber plan at once (C646: VO-002 → VO-004, VO-004 → VO-005) and any drag saves it. Web and iOS ship together.

## iOS work for 1.109.0

Mirror sync (`scripts/sync-rulebook-from-web.sh`), then fix one iOS test. No Swift logic change is needed: the tracker already shows any `needsConfirm` question the rulebook returns.

Owner decision 7 Dec (job C646 1 Carnaby Street, no VO-001): changing VO-003 to VO-002 was refused with "VO-002 was on a variation sent to the client, so it can never be used again". From 1.109.0 a number that is not on any LIVE variation now may be used again; when it was on a variation sent to the client (removed since, or renumbered since) the app asks first.

Rulebook functions (call through `CanonicalBusinessEngine`; thin Swift wrappers only):

- `variationNumberChangeChoice(...)` — unchanged inputs. Now: a number a live variation holds now → refused with `variationNumberTakenMessage` (whatever its status); a number on a variation sent to the client that was removed or renumbered → `.allowed(number:, needsConfirm:)` with the new question `variationNumberReuseSentConfirm(number, nowNumber)`:
  - "VO-002 was on a variation sent to the client that has since been removed. The client may already have a VO-002. Use VO-002 again for this variation?"
  - "VO-002 was on a variation sent to the client that is now VO-006. The client may already have a VO-002. Use VO-002 again for this variation?"
- `variationNumberRetiredMessage` is no longer returned by the choice (kept in the script for older callers).
- `variationRenumberPlan` keeps such a reused number on the open variation whose own last renumber gave it (last `numberHistory` `to`), even when a removed Submitted / Closed variation holds it; any other open holder of that number is still moved. Nothing to change in Swift.
- New wording (shown through the existing wrappers): `VARIATION_REMOVE_NUMBER_TEXT` / `variationRemoveConfirmText`, `VARIATION_TRACKER_NUMBER_NOTE`, `VARIATION_NUMBER_HELP_TEXT`.

Where:

- `ProjectPlannerTests/VariationNumberChangeTests.swift` `testNumberOfARemovedVariationThatWasSentIsRetired` expects `.refused(variationNumberRetiredMessage)`; after the sync it gets `.allowed(number: "VO-003", needsConfirm: variationNumberReuseSentConfirm("VO-003"))`. Rename and update it (same fixture: C removed, its status history says it was submitted). Add one for a live Submitted VO-002 → `variationNumberTakenMessage`. The wording tests that compare `variationRemoveConfirmText` / the note / Help with fixed text (if any) need the 1.109.0 text.
- `Project Planner/Core/Rulebook+Variations.swift` doc comment on `RulebookVariationNumberChoice` ("a removed or renumbered-away number never sent to the client") — wording only.
- `Project Planner/Views/Variations/VariationTrackerView.swift`: nothing; the Change number sheet already shows `needsConfirm` with "Use it again". Check on a device: removed sent VO-002, Change number VO-003 → 2 → the sent question, Use it again → VO-002, and a drag afterwards keeps VO-002.

Firebase: no new fields. No rules deploy (the current rules accept the number change; they do not check reuse).

**Ship with web; `minimumIosBuild` goes up to this sync build.** An iPhone still on 1.108.0 that opens a job's tracker after web reused a sent number SHOWS a renumber plan straight away. On the owner's C646 case (removed Submitted VO-002; open X changed VO-003 → VO-002; open y VO-004) that plan is X VO-002 → VO-004 and y VO-004 → VO-005, and any drag on that iPhone saves it. Its own Change number still refuses the reuse. The web merge is held until this iOS sync PR is ready; then the platform owner raises `platformConfig/app.minimumIosBuild` (§18) to this build's `CFBundleVersion`.

Tests to add on iOS (through the script): the C646 plan after the reuse has no `changed` row; a second open variation holding VO-002 with no history (older duplicate) is moved to a new number while X keeps VO-002.

## New rulebook sections

- 22. Variations: numbers, line items, totals, export and the tracker (1.22.0, 1.52.0, 1.107.0, 1.108.0, 1.109.0)
- 1.109.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
