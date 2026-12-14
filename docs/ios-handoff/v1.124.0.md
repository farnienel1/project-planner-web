# iOS follow-on — rulebook 1.124.0

Generated 2026-12-14 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.123.0 → 1.124.0
Packed hash: c99558338689b8522c430a4692d75e8d3cdf878ab114d3b1e6d5db4d32b63ecb
Rulebook sha256: 6608fc4e9498666c6190fbad413d752f05a33ffc1a8c285d0495b6adb429058a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f6d457a83d4bc61a0f0cf010ae59bd4db5ce3a1976f90ded376dbbe453799686
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ACCOUNT_DELETION_CONFIRM_MESSAGE, ACCOUNT_DELETION_GENERIC_MESSAGE, ACCOUNT_DELETION_NOT_ACCEPTED_MESSAGE, ACCOUNT_DELETION_NOT_COMPLETED_MESSAGE, ACCOUNT_DELETION_PASSWORD_REJECTED_MESSAGE, ACCOUNT_DELETION_SIGN_IN_AGAIN_MESSAGE, ACCOUNT_DELETION_TIMEOUT_MESSAGE, ACCOUNT_DELETION_TIMEOUT_SECONDS, ACCOUNT_DELETION_TRY_LATER_MESSAGE, DEFAULT_ADMIN_OVERVIEW_METRICS, HOME_OVERVIEW_CATALOG_TITLES, HOME_OVERVIEW_METRICS_MAX, HOME_OVERVIEW_METRIC_IDS, HOME_OVERVIEW_PILL_TITLES, LATE_REFUSAL_MESSAGE, LATE_REFUSAL_TITLE, LEAVE_YEAR_UNKNOWN_MESSAGE, ORGANIZATION_SWITCHER_TEXT, PROFILE_PHOTO_OBJECT_NAME, PROFILE_PHOTO_PROCESS_FAILED_MESSAGE, PROFILE_PHOTO_TOO_LARGE_MESSAGE, PUSH_TOKEN_STORED_LIMIT, READ_TIMED_OUT_MESSAGE, SCHEDULE_QUICK_SELECT_OPTIONS, SIGN_OUT_FINISHING_SYNC_TEXT, WRITE_METADATA_BY_BUILDER, WRITE_TIMED_OUT_MESSAGE, WRITE_TIMINGS, accountDeletionOutcome, annualLeaveAdjustmentsCard, appleMapsUrlForProject, bookingWriteWaitSeconds, builderWritesMetadata, extractUkPostcode, formatPostcodeForDisplay, formatPostcodeForSave, formatSiteAddress, formatUkPostcode, googleMapsCoordinateUrl, googleMapsSearchUrl, holidayCancellationRequestWriteFields, holidaySlotChangeWriteFields, homeOverviewChosenMetrics, homeOverviewMetricValue, homeOverviewMetricsStorageKey, homeOverviewPills, homeTodayStatus, homeUpNextDayHeading, homeUpNextLabourRowText, homeUpNextManagerRowText, homeWarningsStatusLabel, isMappableSiteAddress, isUkPostcode, leaveSlotIncreaseCheck, leaveSlotIncreaseRefusalText, managerSiteBookingCreateDocument, nameInitials, nextStoredPushTokens, normalizeUkPostcode, openMapsForProject, organizationRoleDisplayName, organizationSessionProfile, organizationSwitcherRows, postcodeInputValue, postcodeLookalikesToX, profilePhotoStoragePath, profilePhotoWriteFields, projectLocalityText, pushPayloadRow, pushTokensReplacedBy, pushTokensToRemoveOnSignOut, resolveStoredCoordinates, scheduleBookingClientLine, scheduleQuickSelectDays, settingsHeaderText, signOutConfirmationText, tidyUkPostcodesInText
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/accountDeletionOutcome.ts, lib/canonical/annualLeaveAdjustments.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/createWrites.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/homeCards.ts, lib/canonical/index.ts, lib/canonical/jobLocation.ts, lib/canonical/leaveOwnChanges.ts, lib/canonical/orgSession.ts, lib/canonical/profilePhoto.ts, lib/canonical/pushTokens.ts, lib/canonical/scheduleQuickSelect.ts, lib/canonical/writeRules.ts
Done when:
- [ ] Packed hash in iOS equals c99558338689b8522c430a4692d75e8d3cdf878ab114d3b1e6d5db4d32b63ecb
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 6608fc4e9498666c6190fbad413d752f05a33ffc1a8c285d0495b6adb429058a)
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

## New rulebook sections

- 36. Rules for every app's own screens and writes (1.124.0)
- 1.124.0 — 2026-12-14

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
