# iOS follow-on — rulebook 1.124.0

Generated 2026-12-14 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.124.0 → 1.124.0
Packed hash: e02dcb8b017964a07bc189331ead1daacf886f1a561bf4e459a3aaf0becffd8b
Rulebook sha256: 68ac062b0a6e6bdec45e7d1b3f7dd2f9b4d8326ef72e7599f5b9cbf4e73b86fc
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: c4b9506a0827768b92493e038d917f857a7123f4c6455db65ef6b63a8a36ed36
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/accountDeletionOutcome.ts, lib/canonical/annualLeaveAdjustments.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/orgSession.ts, lib/canonical/writeRules.ts
Done when:
- [ ] Packed hash in iOS equals e02dcb8b017964a07bc189331ead1daacf886f1a561bf4e459a3aaf0becffd8b
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 68ac062b0a6e6bdec45e7d1b3f7dd2f9b4d8326ef72e7599f5b9cbf4e73b86fc)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.124.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.124.0

- **Android writes release 2** (new §36; Android chat P37–P59, owner decisions 9 and 14 Dec): `managerSiteBookingCreateDocument`, `scheduleQuickSelectDays` (skips bank holidays; web chips call it), `holidayCancellationRequestWriteFields`, `holidaySlotChangeWriteFields`, `leaveSlotIncreaseCheck`, `profilePhotoStoragePath`, `profilePhotoWriteFields`, `nextStoredPushTokens`, `pushTokensReplacedBy`, `pushTokensToRemoveOnSignOut`, `pushPayloadRow`, `WRITE_TIMINGS`, `bookingWriteWaitSeconds`, `signOutConfirmationText`, `WRITE_METADATA_BY_BUILDER`, `organizationSessionProfile`, `organizationSwitcherRows`, `settingsHeaderText`, `accountDeletionOutcome`, the job location rule (moved from web unchanged), `annualLeaveAdjustmentsCard`, the Home helpers. `OFFLINE_ACTIONS` gains `works.my_list`, `notifications.mark_read` (allowed offline), `annual_leave.cancel_request`, `annual_leave.change_slot` (online only).
- Owner decisions 14 Dec: Home "Up next" places use the website's words; job location follows the website's rule.
- iPhone behaviour that breaks a rule and changes (hand-off): the Saturday + Sunday refusal; a slot change counted on weekends; a `members`-only "member" with no toggles; leave adjustment dates in the phone's zone; "Checking…" for warnings.
- Web: date chips skip bank holidays; Home "Up next" shows a manager booking with no times as "Full day" (was the stored word, e.g. "FULL_DAY"); `lib/maps` re-exports the rulebook.


## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
