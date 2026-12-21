# iOS follow-on — rulebook 1.134.0

Generated 2026-12-21 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.133.0 → 1.134.0
Packed hash: c29da4bdbf17c1af1a810d673fcc2b3cdf1949ad25865cf3065bf14882b48dcf
Rulebook sha256: 0e93b88d114cb84c33dbb9816344617faabfab85be4e68177186682e15911610
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 1d6fa4b24baf5daae10a0092c7d1bdc18eaafd6a10b3d225b3edf35bb2c18036
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: CLAIM_EVIDENCE_PHOTO_SPEC, NOTICE_PERSON_UNKNOWN_NAME, PAYE_CLAIM_REPORT_PDF_FAILED_MESSAGE, TIMESHEET_EXPORT_PAY_LOADING_MESSAGE, claimEvidencePhotoEncodeAttempts, claimEvidencePhotoStampScale, claimEvidencePhotoStampText, noticePersonName, paymentRunPeriodText, timesheetExportEmailBatches, timesheetExportPayWait
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/claimEvidence.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/notificationRecipients.ts, lib/canonical/payeClaims.ts, lib/canonical/timesheetExportDelivery.ts
Done when:
- [ ] Packed hash in iOS equals c29da4bdbf17c1af1a810d673fcc2b3cdf1949ad25865cf3065bf14882b48dcf
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0e93b88d114cb84c33dbb9816344617faabfab85be4e68177186682e15911610)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.134.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.134.0

- **Web / iPhone alignment, group 3** (owner decisions 20 Dec, `docs/WEB_IOS_ALIGNMENT.md` rows 10–15). Row 10 (Q66): one export email per pay run (`timesheetExportEmailBatches`). Row 11 (Q57): Export waits while anyone's pay details are loading (`timesheetExportPayWait`, `TIMESHEET_EXPORT_PAY_LOADING_MESSAGE`). Row 12 (Q62): claim evidence photos at the iPhone's size with web's stamp in the organisation zone (`CLAIM_EVIDENCE_PHOTO_SPEC`, `claimEvidencePhotoStampText`, `claimEvidencePhotoEncodeAttempts`, `claimEvidencePhotoStampScale`). Row 13 (Q63): `PAYE_CLAIM_REPORT_PDF_FAILED_MESSAGE`. Row 14 (Q55): `noticePersonName`, `NOTICE_PERSON_UNKNOWN_NAME`. Row 15 (Q56): `paymentRunPeriodText` (web's text, moved unchanged). The offline-action parity test no longer allows `annual_leave.remove_own` to be missing on iOS.

## New rulebook sections

- 1.134.0 — 2026-12-21

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
