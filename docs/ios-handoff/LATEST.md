# iOS follow-on — rulebook 1.126.0

Generated 2026-12-16 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.125.0 → 1.126.0
Packed hash: 4d1cbe1af02b711246d639c6e1af54211a91c9037004f6f0444ac52bc95999f5
Rulebook sha256: 90abfa18bdebb5632c05444850ae1d2fbd66c073669f36e5af4f42b4e87a1f9a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 2608858784b636fc4dccfc857eec2b2f1e19d2ad856571df63b2e14fe938fc24
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: HOME_QUICK_ACTIONS_BARRED, HOME_QUICK_ACTION_TILES, HOME_TASK_LIMIT_ROWS_MAX, HOME_TASK_LIMIT_TITLE, JOB_TASK_LIMIT, JOB_TASK_LIMIT_MESSAGE, canAddPeople, canAddWork, canOpenQualificationsHub, canOpenSiteAudit, canOpenTimesheets, customHoursTimesError, homePendingTasks, homeQuickActionChoices, homeQuickActionDefaults, homeQuickActionEligible, homeQuickActionLayout, homeQuickActionRemovable, homeTaskLimitBanner, jobTaskLimitError, operativesManagerWritesAccepted
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/navigationPages.ts, lib/canonical/homeQuickActions.ts, lib/canonical/homeTasks.ts
Done when:
- [ ] Packed hash in iOS equals 4d1cbe1af02b711246d639c6e1af54211a91c9037004f6f0444ac52bc95999f5
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 90abfa18bdebb5632c05444850ae1d2fbd66c073669f36e5af4f42b4e87a1f9a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.126.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.126.0

- **Home quick actions** (new §38, P207): `HOME_QUICK_ACTION_TILES`, `HOME_QUICK_ACTIONS_BARRED`, `homeQuickActionEligible`, `homeQuickActionDefaults`, `homeQuickActionChoices`, `homeQuickActionLayout`, `homeQuickActionRemovable`; gates `canOpenSiteAudit`, `canOpenQualificationsHub`, `canAddWork`, `canOpenTimesheets`, `canAddPeople`, `operativesManagerWritesAccepted`. Owner 16 Dec: "General app" is gone from the website; an operative's standard tiles always show.
- **The Home Tasks count** (§23, P208): `homePendingTasks` — the iPhone's count on every app (owner). Web counted every visible open task for admins and managers, and overdue plus due today for operatives.
- **The task limit** (§34, P209): `JOB_TASK_LIMIT` (500), `jobTaskLimitError`, `homeTaskLimitBanner`. Owner: the limit and the banner on every app. Web had the banner and now also refuses; the iPhone's banner gains small works.
- **Custom times** (§37, P206): `customHoursTimesError`. Web now refuses a finish that is not after the start on the booking edit sheet, Quick Add, My Schedule, the Schedule wizard and the subcontractor booking form, which saved it as a booking past midnight.
- P196 needs nothing more (withdrawn by the Android chat); `customHoursBookingFields` stays. The six 1.125.0 judgement calls are owner-confirmed.

## iOS work for 1.126.0

Checked against iOS 9ca3b11. Do the 1.123.0, 1.124.0 and 1.125.0 hand-offs first. Each row: the new export → the Swift it replaces.

| Export | Replace in iOS |
|---|---|
| `customHoursTimesError(start, end, { allowOvernight })` | `Views/BookingHoursEditSheet.swift` ~1465–1495 (both picker checks; one message now) and ~1830–1838 (pass `allowOvernight: allowsOvernight`; `overnightTimesError` goes), `Views/ScheduleQuickAddSheet.swift` ~333 |
| `homeQuickActionEligible`, `homeQuickActionDefaults`, `homeQuickActionChoices` | `HomeQuickActionRegistry.isEligible`, `defaultOrderedIds`, `allEligibleIds` in `Views/HomeQuickActionRegistry.swift`. Pass `permissionSubject` plus the stored top-level flags as `storedTopLevelFlags`, `homeOrganizationId` and `employmentType`; options `profileLoading: isHomeProfileLoading`, `hasMyTimesheets: canAccessMyTimesheets()`, `organizationId`. Keep the enum ids, symbols and tints |
| `HOME_QUICK_ACTION_TILES`, `HOME_QUICK_ACTIONS_BARRED` | the titles and `barredFromHome` in the same file; `isGeneralAppQuickActionTitle` in `HomeView.swift` goes |
| `homeQuickActionLayout`, `homeQuickActionRemovable` | `HomeView.swift` ~957–1020 and ~1236 (`mergeOperativeHomeDefaultsIfNeeded`, `displayedQuickActionIds`); keep storing the raw saved list. Show no remove badge when not removable |
| `canOpenSiteAudit`, `canOpenQualificationsHub`, `canAddWork`, `canOpenTimesheets`, `canAddPeople` | `UserStore.canViewSiteAudit`, `QualificationsAccessPolicy.canOpenQualificationsHub`, `canManageWorkCatalogue`, `canAccessTimesheetsSurface`, the Add user condition |
| `homePendingTasks` | `HomeView.swift` `assignedTasksCount`, `pendingHolidayApprovalsCount`, `operativeQualificationExpiryReminderCount` (~1575–1618); the chip text is `label`. Figures unchanged |
| `jobTaskLimitError` | the `>= 500` check and `TaskLimitError` in `Core/ProjectTaskStore.swift` ~153 |
| `homeTaskLimitBanner` | `HomeView.swift` `taskLimitWarningBanner` (~1620). Pass projects **and** small works |

What people will notice on the iPhone: an Operatives manager's "Manage users" tile goes (owner 17 Nov; Operatives and Add user stay); the banner reads "Task limit reached" and also covers small works; one message for wrong times; no ✕ on an operative's standard tiles.

## New rulebook sections

- 38. Home quick actions (1.126.0)
- 1.126.0 — 2026-12-16

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
