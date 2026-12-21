# iOS follow-on — rulebook 1.133.0

Generated 2026-12-20 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.132.0 → 1.133.0
Packed hash: d715ea020fb8d227db892f4c76c22103439629a8861c7f4afff9968d5211b435
Rulebook sha256: 0a5efa0ae3c000fbd512ffe05cfa11decdf77b7136fd5d7c4791174eec1146a9
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f152355ac984b55810d17ae2d0725ce7cf8f3021e9513b404fe55ea08710e8b8
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: LEAVE_DECISION_NOTE_LABEL, MENU_ITEM_LABELS, NAVIGATION_PAGE_LABELS, OWN_LEAVE_REMOVE_COPY, OWN_LEAVE_REMOVE_FAILED_MESSAGE, leaveCheckPersonForBooking, leaveDecisionNoteText, leaveReportFirstDayKey, menuItemLabel, ownLeaveRemoveOutcomeText
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPerson.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/leaveDecisions.ts, lib/canonical/leaveReport.ts, lib/canonical/menuLabels.ts, lib/canonical/offlinePolicy.ts
Done when:
- [ ] Packed hash in iOS equals d715ea020fb8d227db892f4c76c22103439629a8861c7f4afff9968d5211b435
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0a5efa0ae3c000fbd512ffe05cfa11decdf77b7136fd5d7c4791174eec1146a9)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.133.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.133.0

- **Web / iPhone alignment, group 2** (owner decisions 20 Dec, `docs/WEB_IOS_ALIGNMENT.md` rows 4, 6–9). Row 4 (P155): one set of menu words, the iPhone's (`MENU_ITEM_LABELS`, `NAVIGATION_PAGE_LABELS`, `menuItemLabel`); web stops writing its default words into `settings.uiLabels.navigationLabels` on an admin's sign-in and ignores stored labels. Row 6 (P76): `leaveCheckPersonForBooking` — a row tied to an account by its stored link counts as that person for the leave check (more purple rows, never fewer). Row 7 (P29 pt 3): `leaveReportFirstDayKey` (web's rule, moved). Row 8 (P159): `leaveDecisionNoteText`, "Manager note: …". Row 9 (P300): `ownLeaveRowAction` offers a self-booker remove only on upcoming, not rejected leave; `OWN_LEAVE_REMOVE_COPY`, `ownLeaveRemoveOutcomeText`, `OWN_LEAVE_REMOVE_FAILED_MESSAGE`; `annual_leave.remove_own` allowed offline on iOS / Android.

## New rulebook sections

- 1.133.0 — 2026-12-20

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
