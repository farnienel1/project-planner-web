# iOS follow-on — rulebook 1.131.0

Generated 2026-12-18 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.130.1 → 1.131.0
Packed hash: af4df9bf1594944810562588b6f9a5ef5ea64bc48fc889b4aabeb80771cada44
Rulebook sha256: c8dfc57a81a4506d38fbf5dd2a60bcf29efec09295cfd7f5edcea51b4bd02a63
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 867fe135bedfbf233e6fffc46f0f94f45c2a03ecd65fca07d80e5e6e88095590
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ANNUAL_LEAVE_ADJUSTMENT_COPY, ANNUAL_LEAVE_ADJUSTMENT_MIN_DAYS, ANNUAL_LEAVE_ADJUSTMENT_STEP_DAYS, HOLIDAY_DECISION_NOTICE_TITLES, HOLIDAY_DECISION_SERVER_TIME_FIELDS, annualLeaveAdjustedNotices, annualLeaveAdjustmentPreview, annualLeaveAdjustmentSuccessMessage, annualLeaveAdjustmentTitle, holidayCancellationRefusalWriteFields, holidayCancellationRequested, holidayDecisionDateText, holidayDecisionNotice, leaveDecisionActions, ownLeaveRowAction
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/holidayDocument.ts, lib/canonical/index.ts, lib/canonical/leaveDecisions.ts, lib/canonical/leaveRequests.ts, lib/canonical/offlinePolicy.ts
Done when:
- [ ] Packed hash in iOS equals af4df9bf1594944810562588b6f9a5ef5ea64bc48fc889b4aabeb80771cada44
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 c8dfc57a81a4506d38fbf5dd2a60bcf29efec09295cfd7f5edcea51b4bd02a63)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.131.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.131.0

- **Leave rules for every app** (§9, §4.4, §2, §13; Android P272, P274, P275, P280, P281; `lib/canonical/leaveDecisions.ts`): `holidayCancellationRequested` (one test; the reader now also reads a request stored with only `cancellationRequestedByUserId`), `ownLeaveRowAction`, `leaveDecisionActions`, `holidayDecisionNotice` / `holidayDecisionDateText` / `HOLIDAY_DECISION_NOTICE_TITLES` (web's words and de-dupe key), `holidayCancellationRefusalWriteFields`, `HOLIDAY_DECISION_SERVER_TIME_FIELDS`, `annual_leave.adjust` online only, `annualLeaveAdjustedNotices` (fixed ids), `annualLeaveAdjustmentPreview` and the adjustment form words. Web's My leave, leave calendars, decision queue and notices, and the adjustment form switch to them in this release; iOS follows (hand-off).

## iOS work for 1.131.0

Leave rules (Android P272, P274, P275, P280, P281), `lib/canonical/leaveDecisions.ts`:
- My leave rows: call `ownLeaveRowAction(record, { selfBooks })` for Remove / Request cancellation (no own test).
- Decisions: `leaveDecisionActions(viewer, record, roster)` for Approve / Decline / Approve cancellation / Keep booking; "Keep booking" writes `holidayCancellationRefusalWriteFields()` (both request fields null + write metadata); stamp `HOLIDAY_DECISION_SERVER_TIME_FIELDS` (`approvedAt`) with the server time.
- The requester's notice: `holidayDecisionNotice(...)` (title, message, type and id); recipient still `holidayDecisionRecipients`.
- A cancellation asked with only `cancellationRequestedByUserId` now reads as asked everywhere (`holidayCancellationRequested`).
- Adjustments: online only (`annual_leave.adjust`); form words `ANNUAL_LEAVE_ADJUSTMENT_COPY`, `annualLeaveAdjustmentTitle`, `annualLeaveAdjustmentSuccessMessage`, `annualLeaveAdjustmentPreview`; admins' rows `annualLeaveAdjustedNotices(...)` (fixed ids — replaces random ids).

## New rulebook sections

- 1.131.0 — 2026-12-18

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
