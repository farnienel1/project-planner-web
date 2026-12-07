# iOS follow-on — rulebook 1.112.0

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.109.0 → 1.112.0
Packed hash: 84fb7d8ebe4930bb8f1cb691ae3fe7360bf7c895dbb0a25e610ec8534a3ff8ff
Rulebook sha256: a50e32826d63ceec33f859784fce3291e54000bad3f9bdcb6e00025be8784431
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
Exports added: DOCUMENT_BRAND_HEADER, documentBrandInitials, documentBrandLogoSize, documentBrandRow
Exports removed: SITE_AUDIT_REPORT_LOGO_BOX, siteAuditReportLogoPlacement
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/documentBrandHeader.ts, lib/canonical/index.ts, lib/canonical/siteAuditReport.ts, lib/canonical/siteAuditReportFixture.ts
Done when:
- [ ] Packed hash in iOS equals 84fb7d8ebe4930bb8f1cb691ae3fe7360bf7c895dbb0a25e610ec8534a3ff8ff
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 a50e32826d63ceec33f859784fce3291e54000bad3f9bdcb6e00025be8784431)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.112.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.112.0

- **The logo and the company name on one row on every document** (new §29.1; owner report 7 Dec with a site audit PDF: the name sat left-aligned under a right-aligned logo). New `documentBrandRow`, `documentBrandLogoSize`, `documentBrandInitials`, `DOCUMENT_BRAND_HEADER` (`lib/canonical/documentBrandHeader.ts`). `siteAuditReportLayout` draws its header with it: the logo (or initials badge) and the company name side by side at the top right, vertically centred, "SITE AUDIT REPORT" on the same row at the left, the type, subtitle and title below at full width (the header band is taller, so later page breaks can move; the shared fixture is regenerated). The logo now fits within 150 × 44 points plus its 6-point tile padding (was 110 × 64 less padding). `SITE_AUDIT_REPORT_LOGO_BOX` and `siteAuditReportLogoPlacement` are removed (no caller outside the layout); `SITE_AUDIT_REPORT_LOGO_PADDING` stays. Web `InvoiceFamilyPdf.titleBlock` (overtime, price work, expenses, evidence pages) and iOS `OvertimeReportPDFLayout`, `PayeClaimReportPDF` and the weekly report PDF use the same row. Display only: no stored field, rule or permission changes. No Firebase rules deploy, no `minimumIosBuild` (an older iPhone draws its own, older header until it updates).

## New rulebook sections

- 29.1 The brand row on every document with a company logo (1.112.0)
- 1.112.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
