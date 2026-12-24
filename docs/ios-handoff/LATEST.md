# iOS follow-on — rulebook 1.175.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.174.0 → 1.175.0
Packed hash: 6527f959922d7792c9915183a8a1f77d1e7890f101fd0ba715af9a09d211381e
Rulebook sha256: 719346e69358d8d0ff65336133992affca8885febc164bb74542faf154b1bef4
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: dc6b2860c563670b455a518f93d75cbf6007b894714a5ebace633eb7496e8eaa
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: LEAVE_DAYS_PER_YEAR_MAX, LEAVE_DAYS_PER_YEAR_MESSAGE, OFFLINE_REPLACE_OF_UNSENT_REPLACE_MESSAGE, OFFLINE_REPLACE_WHILE_SENDING_MESSAGE, annualLeaveDaysPerYearCheck, jobTypeNameRefusal, overtimePendingRequests
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidScreenChecks.samples.ts, lib/canonical/androidScreenChecks.test.ts, lib/canonical/annualLeaveBalance.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/offlineReplace.ts, lib/canonical/operationsDocuments.ts, lib/canonical/payeOvertime.ts
Done when:
- [ ] Packed hash in iOS equals 6527f959922d7792c9915183a8a1f77d1e7890f101fd0ba715af9a09d211381e
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 719346e69358d8d0ff65336133992affca8885febc164bb74542faf154b1bef4)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.175.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.175.0

Four small rules the last Android pages needed. The website calls them in place of its own code, with the same answers; nothing changes on the website or the iPhone.
- **Days of leave a year** (§4.4, P678): `annualLeaveDaysPerYearCheck`, `LEAVE_DAYS_PER_YEAR_MAX`, `LEAVE_DAYS_PER_YEAR_MESSAGE`. 20,000 random entries read as before.
- **A job type typed again** (§1, P655): `jobTypeNameRefusal`. What happens to one that is removed while a job has it is written down as both apps do it.
- **Overtime requests still waiting** (§25, P97): `overtimePendingRequests`.
- **Offline Replace refused on the device** (§2, P60): `OFFLINE_REPLACE_OF_UNSENT_REPLACE_MESSAGE`, `OFFLINE_REPLACE_WHILE_SENDING_MESSAGE`, the iPhone's words.
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.175.0

Four small rules for Android's last pages. For the iPhone nothing is urgent, and no screen, button or step changes.

1. **Offline Replace** (P60): `OfflineOutboxStore.replaceOfUnsentReplaceMessage` and `replaceWhileSendingMessage` read `OFFLINE_REPLACE_OF_UNSENT_REPLACE_MESSAGE` and `OFFLINE_REPLACE_WHILE_SENDING_MESSAGE`. Same words.
2. **Job types** (P655): `AddJobTypeView.addJobType` reads `jobTypeNameRefusal(typed, shown)` with `projectStore.jobTypes`. Same words.
3. **Overtime** (P97): `OvertimeViews.swift` lines 685 to 686 read `overtimePendingRequests(requests, range)` and line 449 `overtimePendingRequests(requests)`: the same rows in the same order (`listenOvertimeRequests` already puts the newest first).
4. **Days of leave a year** (P678): **wait**. `annualLeaveDaysPerYearCheck` refuses more than 365; today `OrganizationAnnualLeaveDefaults.init` cuts more than 366 down to 366 without a word (`AnnualLeavePolicy.clampDaysPerYear`). With the owner.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.175.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
