# iOS follow-on — rulebook 1.116.0

Generated 2026-12-08 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.115.1 → 1.116.0
Packed hash: 4af41b444fc82fd397f2cb4bc83283f220c1544d62d907e8138a48e7be4262b0
Rulebook sha256: 716cbe99ac22f96af6840312e8b1d8d089c10e866d42689f5ebd621091aaf1dc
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
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/payrunSnapshot.test.ts, lib/canonical/payrunSnapshot.ts
Done when:
- [ ] Packed hash in iOS equals 4af41b444fc82fd397f2cb4bc83283f220c1544d62d907e8138a48e7be4262b0
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 716cbe99ac22f96af6840312e8b1d8d089c10e866d42689f5ebd621091aaf1dc)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.116.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.116.0

- **Payrun Snapshot: a cell links only to a page that shows that person; otherwise its label is plain text** (§7; owner report 8 Dec: clicking "Report generated: No" opened Users' Overtime, which said "This person is not one you can see here"; owner: "not sure it needs to be a page? it should just be text?"). `payrunSnapshotRows` takes the `viewer` and `timesheetSubjectIds` (`userTimesheetSubjects`) and decides each link from the destinations' own rules: the viewer's own row opens My Timesheets or (with `overtimeHubAccess` `mine`) My Overtime, Expenses & Price Work (`scope: 'mine'`); anyone else opens User Timesheets / Users' Overtime, Expenses & Price Work only when `timesheetSubjectIds` / `overtimeUserSubjects` list them (`scope: 'users'`); every other cell is plain text (`link: null`) — inactive, pending and deleted people listed for their records, PAYE ghosts' claim cells, and people a line manager does not manage. New `PayrunSnapshotLink.scope` (`PayrunSnapshotLinkScope`, `users` for every link without a viewer). Labels, states, tones and who is listed are unchanged. Display only: no stored field, Firestore or Storage rule changes; no Firebase deploy. `minimumIosBuild` not needed (an older iPhone keeps its links until it updates).

## iOS work for 1.116.0

Payrun Snapshot links (§7). A patch is prepared on branch `fix/payrun-snapshot-links-viewer` (iOS); open the PR after the sync.

1. `Project Planner/Core/Rulebook+PayrunSnapshot.swift`: `PayrunSnapshotLink` gains `scope: String?` (`mine` | `users`; missing = `users`) and `opensOwnPage`. `CanonicalBusinessEngine.payrunSnapshotRows(...)` gains `viewer: [String: Any]?` and `timesheetSubjectIds: [String]`, passed to the script as `viewer` (NSNull when nil → no links) and `timesheetSubjectIds`.
2. `Project Planner/Views/PayrunSnapshotView.swift`: pass `viewer: userStore.displayUser.map { PayrunSnapshotPeople.person($0) }` and `timesheetSubjectIds: UserTimesheetAccessRulebook.subjectUserIds(viewer:members:)` (the list `OperativeTimesheetsView` uses). In `destination(_:)`, `link.opensOwnPage` opens `MyTimesheetView(settings:week:)` for a Timesheet cell and `OvertimeLinesView` / `PayeClaimsRangeView` with `scope: .mine` for the others; otherwise as before (`.review`). A nil link already renders as plain text (no chevron, no button) — no change there.
3. `Project Planner/Views/InvoicingView.swift`: `MyTimesheetView` from `private` to internal so the Snapshot can open it.
4. Tests: `ProjectPlannerTests/Rulebook1330OvertimeTests.swift` (`testPayrunSnapshotPeriodsRowsAndLinks` passes the viewer; links carry `scope`), new `ProjectPlannerTests/Rulebook1160Tests.swift` (owner's case links to `users`; own row `mine`; inactive and ghost rows nil; nil viewer gives no links).
Ways in to check: Weekly Report → Payrun Snapshot, each cell kind (Timesheet, Overtime, Expenses, Price work) on your own row, an active person's row, an inactive person's row.

## New rulebook sections

- 1.116.0 — 2026-12-08

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
