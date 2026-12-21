# iOS follow-on — rulebook 1.135.0

Generated 2026-12-21 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.134.0 → 1.135.0
Packed hash: db61d0fdc0512111e21a2c1c34b935d00714ac3d82f4ae5c6a1a5d961eaf6575
Rulebook sha256: e5db3253a5f49a3e470fc7a043bfe6127febc0b43bb661b4adcf471fb54b47db
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 9221e286611f1b8b9bd0e2037aea2c6d8329c0845ab5227668ce09fc0229309a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE, MATERIAL_ORDER_ONE_WHOLESALER_TITLE, MATERIAL_RESEND_REVIEW_COPY, materialOrderWholesalerCheck, partitionMaterialsForResend, resendHeadline, resendSubheadline
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/materialDelivery.ts, lib/canonical/materialSendReview.ts
Done when:
- [ ] Packed hash in iOS equals db61d0fdc0512111e21a2c1c34b935d00714ac3d82f4ae5c6a1a5d961eaf6575
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e5db3253a5f49a3e470fc7a043bfe6127febc0b43bb661b4adcf471fb54b47db)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.135.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.135.0

- **Material order emails, Release 1** (owner decision 21 Dec: Quote and Order ship on 1 Jan; §28). P400: `materialOrderWholesalerCheck`, `MATERIAL_ORDER_ONE_WHOLESALER_TITLE`, `MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE` — an order goes to one wholesaler. P401: `partitionMaterialsForResend`, `resendHeadline`, `resendSubheadline`, `MATERIAL_RESEND_REVIEW_COPY` — the "Review materials" step, status read with `normalizeMaterialWorkflowStatus`. Both moved from web `lib/materials/sendListLogic.ts` (now thin wrappers; same behaviour and words, which already matched the iPhone). P440 (bug): `materialDeliveryInstant` builds the wall-clock time on the day in the organisation zone (`wallTimeInZone`); on 29 Mar and 25 Oct (Europe/London) the order's delivery time was an hour out on every app when the person picked that day in the time picker. The default (`defaultMaterialDeliveryRequiredAt`, next working day 08:00) was never affected in GB, IE or the US: clock changes fall on a Sunday and the default skips weekends.

## iOS work for 1.135.0

Material order emails, Release 1 (P400, P401, P440). The iPhone's behaviour and words are the rule; nothing changes on screen for iPhone users except the delivery time on clock-change days.
- `Project Planner/Views/MaterialsSendListSheet.swift` `beginSend`: replace the `wholesalerIds.count > 1` check with `materialOrderWholesalerCheck({ requestType, wholesalerIds })` (the alert title `MATERIAL_ORDER_ONE_WHOLESALER_TITLE`, message from the result or `MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE`); replace the `.sentForQuote` / `.ordered` / `.draft` filters and `needsDialog` with `partitionMaterialsForResend(lines: [{ id, status }], requestType)` and map the ids back to the lines.
- `MaterialsResendIncludeExcludeSheet`: headline `resendHeadline(quoted, ordered)`, subheadline `resendSubheadline(requestType)`, words from `MATERIAL_RESEND_REVIEW_COPY` (title, three section titles, hint, Cancel, Continue) instead of Swift literals.
- No Swift change for P440: `CanonicalBusinessEngine.materialDeliveryInstant` and `defaultMaterialDeliveryRequiredAt` call the script, so the sync fixes the hour on 29 Mar / 25 Oct. Check the delivery picker shows 09:00 on 29 Mar 2026 after picking 09:00.
- Contract: `ruleCalls` adds `materialOrderWholesalerCheck`, `partitionMaterialsForResend`, `resendHeadline`, `resendSubheadline`, `materialDeliveryInstant` (an ISO string after the JSON round trip).
- Android: same exports through RulebookEngine; Order can be turned on once this is synced.

## New rulebook sections

- 1.135.0 — 2026-12-21

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
