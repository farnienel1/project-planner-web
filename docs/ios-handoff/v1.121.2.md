# iOS follow-on — rulebook 1.121.2

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.121.1 → 1.121.2
Packed hash: 9c68a86415123e33d6f010838ea1322e4c4972543bc4b2dc5020b84ae8fd6afc
Rulebook sha256: 73a878ce382dc615cef1a02f2c31888d21dba5fa0a8cab596711831a8d5ab5fa
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: abc50d4964198ae3a51ed3cca951527f27d0158530979831bae442fc4fd6e668
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: compareEnglishText
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/dailyOverview.ts, lib/canonical/englishText.test.ts, lib/canonical/englishText.ts, lib/canonical/index.ts
Done when:
- [ ] Packed hash in iOS equals 9c68a86415123e33d6f010838ea1322e4c4972543bc4b2dc5020b84ae8fd6afc
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 73a878ce382dc615cef1a02f2c31888d21dba5fa0a8cab596711831a8d5ab5fa)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.121.2)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.121.2

- **Review of #552.** Daily Overview's job, custom-place and name order go back to `localeCompare` (as before 1.121.0); `compareEnglishText` is removed (it was never shipped). Its accent folding did not fold letters such as Ł, Ø, Æ, Đ, ß or Þ, so names like Łukasz or Ødegaard sorted last, and case and punctuation ties flipped. A name order that is the same on every engine is a follow-up. Wording made exact: an unpadded or junk day key gives '' from `formatLongDayKey` / `dayLabel` (§1); web's `holidayMatchesRegion` accepts a row without `countryCode` (§4.1); a Daily Overview booking is always echoed with `date` and never `dateMs` (§6, now also when both are sent).

## iOS work for 1.121.2

Review of #552. Nothing new to build on iOS beyond `notes/v1.121.0.md`, with these corrections:
- `compareEnglishText` is gone (never shipped); Daily Overview's order is `localeCompare` again, so do not call it.
- An unpadded or junk day key gives '' from `dayLabel` / `formatLongDayKey`; iOS day keys are `%04d-%02d-%02d`, so no
  change is expected.
- `dailyOverviewDay` echoes every booking with `date` and never `dateMs`, also when both are sent.

## New rulebook sections

- 1.121.2 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
