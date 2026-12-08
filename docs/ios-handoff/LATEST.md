# iOS follow-on — rulebook 1.113.4

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.113.3 → 1.113.4
Packed hash: 050d2146222efd72255e39fd81fd67ef640873d14ffb6b110231f28087b38caa
Rulebook sha256: 7cb01fafb6041a098948ab251c27be772ceccf5557111687867fb0c3632d9303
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
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/siteAuditReport.ts, lib/canonical/siteAuditReportFixture.ts
Done when:
- [ ] Packed hash in iOS equals 050d2146222efd72255e39fd81fd67ef640873d14ffb6b110231f28087b38caa
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 7cb01fafb6041a098948ab251c27be772ceccf5557111687867fb0c3632d9303)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.113.4)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.113.4

- **Site audit report: the company name beside the logo is no longer cut to one word or spilled under the header** (§29, §29.1; owner decision 8 Dec, checklist 1.215, after a render check of every logo PDF). `siteAuditReportLayout` gives the brand row the band's width to the right of the "SITE AUDIT REPORT" label (24 points clear of it; the type, subtitle and title sit below the row) instead of half the content width, and no longer asks `documentBrandRow` for `nameOverflow: 'continue'`: a name longer than two lines ends "…" as on the overtime, price work, expenses and iOS weekly reports, and nothing of it is printed in the body under the band. With a wide logo an ordinary name such as "Raccord MEP Ltd" now prints whole (it was "Raccord MEP" in the band and "Ltd" below it). The shared fixture is regenerated (the header can be shorter, so later page breaks can move). Display only: no stored field, rule or permission changes; no Firebase rules deploy, no `minimumIosBuild` (an older iPhone draws the 1.113.3 header until it updates).

## New rulebook sections

- 1.113.4 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
