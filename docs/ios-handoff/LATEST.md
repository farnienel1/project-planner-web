# iOS follow-on — rulebook 1.140.0

Generated 2026-12-22 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.139.0 → 1.140.0
Packed hash: 7d2ef945bdaf9960d5f3758f8fad4911e65592edba6a9ade75eb064ee27bc3f9
Rulebook sha256: dc06132512562bc096b7048b149485db88d20c7904c7b6f1a5d6846c6e7bda1b
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: a33ae98bb939f3819c3c6f4c29e664003ec429b4c94a3181430da364a6d2c192
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TIMESHEET_AMOUNT_EDIT_REFUSAL_MESSAGES, TIMESHEET_ENTRY_AMOUNT_MAX, TIMESHEET_ENTRY_AMOUNT_TOLERANCE, timesheetEntryAmountEdit, timesheetReviewAmountEdit
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/timesheetAmountEdit.ts
Done when:
- [ ] Packed hash in iOS equals 7d2ef945bdaf9960d5f3758f8fad4911e65592edba6a9ade75eb064ee27bc3f9
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 dc06132512562bc096b7048b149485db88d20c7904c7b6f1a5d6846c6e7bda1b)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.140.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.140.0

- **A reviewer's new amount is a rulebook rule** (§8; Android launch P233), moved from web unchanged and locked by a golden record taken before the move (`lib/timesheets/p233Golden.test.ts`, 160 cases saved, read back and invoiced). New `timesheetEntryAmountEdit`, `timesheetReviewAmountEdit`, `TIMESHEET_ENTRY_AMOUNT_TOLERANCE`, `TIMESHEET_ENTRY_AMOUNT_MAX`, `TIMESHEET_AMOUNT_EDIT_REFUSAL_MESSAGES`. Web `extraReviewAfterSave` is gone.
- Web shows the rule's message when, while the amount box was open, the sheet was exported, the entry was removed, a late extra could no longer be reviewed, or the viewer stopped being the person's reviewer (before: a permission error, or nothing).
- Contract: `ruleCalls` for both and for `timesheetWriterIsReviewer`.

## iOS work for 1.140.0

## iOS work (a reviewer's new amount, rulebook §8)

**Nothing has to change for this release.** Web's ⚙ on a price work, expense or late-extra amount moved into the rulebook unchanged; the iPhone's own copy keeps working.

Wait for the owner's answers (`docs/OWNER_DECISIONS.md`, 22 Dec P233) before replacing it: they decide what a declined entry pays.

| Swift copy (`Views/InvoicingView.swift`) | Rulebook function | When |
|---|---|---|
| `applyExtraReviewSave` (price work, expense) | `timesheetReviewAmountEdit` (`list` `priceWorkEntries` / `expenseEntries`), or `timesheetEntryAmountEdit` for the decision alone | after the owner's answers |
| `applyLateExtraAmount` (late extra) | `timesheetReviewAmountEdit` (`list` `lateExtras`) | with it |

**Where the iPhone differs from the rule today:**
- `applyLateExtraAmount` never looks at the earlier decision, so a declined late extra given a new amount is `edited` and pays that amount. Web and `applyExtraReviewSave` make it `approved`, which pays the original amount.
- Both Swift functions round to pennies before comparing with the original amount; the rule compares first (40.0149 on £40.00: the rule £40.01, the iPhone £40.00).
- `TimesheetManagerAmountEditSheet` has no upper limit; the rule refuses more than `TIMESHEET_ENTRY_AMOUNT_MAX`.

**When adopting it:** pass the sheet as read, never the raw Firestore document: `reviewFingerprint` on each entry (`parseTimesheetEntries`, `parseTimesheetLateExtras`) and `lateState` on each late extra. A late extra without a fingerprint, or with a signed entry's id, is refused (`notReviewable`). Pass `writerIsReviewer` from `timesheetWriterIsReviewer`, show `message` when `refusal` is set, and save the returned `sheet`.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync; no Swift test changes.

## New rulebook sections

- 1.140.0 — 2026-12-22

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
