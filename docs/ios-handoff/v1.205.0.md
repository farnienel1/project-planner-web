# iOS follow-on — rulebook 1.205.0

Generated 2026-12-30 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.204.0 → 1.205.0
Packed hash: a4463c01f3a840e8c6f85a3d11c2116a3f903875035adf54c0ad969bfca01774
Rulebook sha256: ab45ab32ef6d7b85d7e260b8496a78b8582648f12139cd55f14b6e70805f17cd
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: dc4277b4894d45de9cd1ed2868e1f5fd068bac4640f2500556d43da833aef269
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: weeklyReportWorkbookMoneyFormat, weeklyReportWorkbookSheets
Exports removed: weeklyReportSheetRows
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/weeklyReport.test.ts, lib/canonical/weeklyReportSections.ts, lib/canonical/weeklyReportWorkbook.ts
Done when:
- [ ] Packed hash in iOS equals a4463c01f3a840e8c6f85a3d11c2116a3f903875035adf54c0ad969bfca01774
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 ab45ab32ef6d7b85d7e260b8496a78b8582648f12139cd55f14b6e70805f17cd)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.205.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.205.0

- **The Weekly report's Excel file is laid out to be read** (§7; owner, 30 Dec: "clear with totals for projects, then the users at the bottom, all really clearly displayed with space rows between and totals in bold"; new `weeklyReportWorkbookSheets`, `weeklyReportWorkbookMoneyFormat`). It was one sheet of narrow columns that cut the text off, began with every warning, had no colours, and held its hours and pay as text that Excel cannot add up. Now each project and each person has their own section with a bold total and a blank row after it, the people stand at the bottom, the warnings on a second sheet, and hours, days and money are numbers. No figure changes; the screen and the PDF stay as they are.
- **Working hours history on the phones** (§4.3; owner, 30 Dec): a drop-down, closed when the screen opens. It filled the first screen above the settings. The website, where it stands under them, does not change.
- Removed: `weeklyReportSheetRows`. An app that drew it draws the new sheets. The iPhone's own layout of the file goes too.
- **Nothing to deploy.** `minimumIosBuild` not needed: a file somebody downloads, no pay, hours or write change.

## New rulebook sections

- 1.205.0 — 2026-12-30

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
