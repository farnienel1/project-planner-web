# iOS follow-on — rulebook 1.145.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.144.0 → 1.145.0
Packed hash: 919d011341ebd5ee64a3a6e83e5f3ef0ec9759a9489471aa16f311b5e12f7df9
Rulebook sha256: 0999cd0eda2dc60c2464523d2a385fe23bd5c0f1bb1aeac92ac7f022f3305ce5
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 664c58d542789e6bb424cf6a444eb4e1c60f316a548b3d8d5570bafe4855f886
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/timesheetAmountEdit.ts
Done when:
- [ ] Packed hash in iOS equals 919d011341ebd5ee64a3a6e83e5f3ef0ec9759a9489471aa16f311b5e12f7df9
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0999cd0eda2dc60c2464523d2a385fe23bd5c0f1bb1aeac92ac7f022f3305ce5)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.145.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.145.0

- **A declined item given a new amount pays the amount typed** (§8; owner decision 23 Dec, "yes pay £25"; answers the 22 Dec P233 bug). Price work, expenses and late extras: £40.00 declined with ✕, then £25.00 typed with ⚙, pays £25.00 (before: £40.00 the first time). `timesheetEntryAmountEdit` returned `approved` for every entry declined before, and an approved entry pays its own amount; it now returns `edited`, or `approved` when the original amount is typed. After a decline the 1p tolerance does not apply. Reading a stored sheet is unchanged. The other open questions of 22 Dec (1p, more than two decimals, the largest amount) are unchanged.
- Contract: `ruleCalls` for declined items (higher, lower, a penny more, back to the original, a late extra).

## iOS work for 1.145.0

## iOS work (a declined item given a new amount pays that amount, rulebook §8)

**This is a pay change and the iPhone must change.** Owner decision 23 Dec: £40.00 declined with ✕, then £25.00 typed with ⚙, pays £25.00. Today the iPhone pays £40.00 for price work and expenses.

All in `Project Planner/Views/InvoicingView.swift` (line numbers at iOS main `cd9b924f`):

| Swift function | Today | Change to |
|---|---|---|
| `applyExtraReviewSave(expenseId:priceWorkId:revisedAmount:)` (8756), the **expense** branch | `if prior == .declined \|\| unchanged` saves `.approved` with the amount beside it: pays £40.00 | the decision and amount from the rulebook's `timesheetEntryAmountEdit` |
| the same function, the **price work** branch | the same | the same |
| `applyLateExtraAmount(_:entered:)` (7683) | never looks at the earlier decision: £25.00 is right, but £40.01 typed after a decline pays £40.00 | the same call, then `updateLateExtraDecision` with its answer |

**How:**
1. Add a wrapper `timesheetEntryAmountEdit(priorDecision:originalAmount:revisedAmount:)` to `CanonicalBusinessEngine` (none exists), returning `managerDecision` and `managerRevisedAmount`. It is in the packed script since 1.140.0.
2. Call it three times and delete the three Swift copies of the test (`prior == .declined`, `abs(revised - amount) < 0.01`).
3. Pass `managerDecision.rawValue` of the entry **as it is before the change**, `amount` as the original, and the amount already rounded with `roundPennies`, as today. That keeps the iPhone's rounding, which is still an open owner question.
4. If the script does not answer, save nothing and show the failure. Never fall back to a Swift copy.

`updateExpenseDecision`, `updatePriceWorkDecision` and `updateLateExtraDecision` (✓ and ✕) do not change. Nor do the readers, totals, invoice or signed copy: they already read `edited`.

**Still open, do not change:** a 1p change on an item that was not declined, more than two decimals, and the largest amount.

**Tests to add:** for an expense, a price work entry and a late extra of £40.00: declined then £25.00 pays £25.00; declined then £55.50 pays £55.50; declined then £40.00 is approved and pays £40.00; declined then £40.01 pays £40.01; declined, £25.00, ✕ pays £0.00. The new `ruleCalls` in `CrossPlatformContract.json` run with the sync.

**Release:** raise `minimumIosBuild` to the build that ships this. Nothing stored is re-priced; an iPhone that has not updated reads a web edit correctly.

## New rulebook sections

- 1.145.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
