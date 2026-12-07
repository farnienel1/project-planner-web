# iOS follow-on — rulebook 1.112.1

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.109.0 → 1.112.1
Packed hash: e74fdfb45cb13f11b09c4199e2407bcd44ddd2f9ba2e79beaf32cf1a3e1d9332
Rulebook sha256: c628384151ac68c916a439ceb0f12606a8e70af69a0c0cdf9face8e10042bee3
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
Exports added: DOCUMENT_BRAND_HEADER, documentBrandInitials, documentBrandLogoSize, documentBrandRow, toolboxTalkAddedRecipients
Exports removed: SITE_AUDIT_REPORT_LOGO_BOX, siteAuditReportLogoPlacement
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/documentBrandHeader.ts, lib/canonical/index.ts, lib/canonical/notificationRecipients.ts, lib/canonical/siteAuditReport.ts, lib/canonical/siteAuditReportFixture.ts
Done when:
- [ ] Packed hash in iOS equals e74fdfb45cb13f11b09c4199e2407bcd44ddd2f9ba2e79beaf32cf1a3e1d9332
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 c628384151ac68c916a439ceb0f12606a8e70af69a0c0cdf9face8e10042bee3)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.112.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.112.1

- **Comment and merge only** (§29.1): the `documentBrandHeader.ts` doc comment now names the documents that use the brand row (the site audit report; the overtime, price work, expenses and PAYE claim reports and their evidence pages; the iOS weekly report) and says the personal site audit and the web weekly report draw no logo; brings in 1.110.x–1.111.2 from the integration branch above 1.112.0. No function, rule or layout changes; no Firebase rules deploy, no `minimumIosBuild`.

## New rulebook sections

- 29.1 The brand row on every document with a company logo (1.112.0)
- 1.112.1 — 2026-12-07
- 1.112.0 — 2026-12-07
- 1.111.2 — 2026-12-07
- 1.111.1 — 2026-12-07
- 1.111.0 — 2026-12-07
- 1.110.2 — 2026-12-07
- 1.110.1 — 2026-12-07
- 1.110.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
