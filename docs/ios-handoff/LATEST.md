# iOS follow-on — rulebook 1.157.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.151.0 → 1.157.0
Packed hash: 2e13435b863601c5da308975607575e1bf698b1a21b50f245487b8332675157b
Rulebook sha256: 62593bcf3965acd36fae028a38e76d394b3de6a60e84712c2389b5c7884a1669
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 9cce1ad2c9819173357ea48106ec2aa408c4fca3f3693ef53013943ee1a39ce6
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: DEADLINE_ASSIGNED_NOTICE_TITLE, DEADLINE_DUE_BEFORE_START_MESSAGE, DEADLINE_DUE_REQUIRED_MESSAGE, DEADLINE_DUE_TITLE, DEADLINE_REMINDER_DAYS_BEFORE, DEADLINE_REMINDER_HOUR, DEADLINE_REMINDER_TITLE, DEADLINE_RESCHEDULE_SAME_DAY_MESSAGE, DEADLINE_START_REQUIRED_MESSAGE, DEADLINE_TITLE_REQUIRED_MESSAGE, LAST_SEEN_TIMINGS, LEAVE_CANCELLATION_WAITING_TEXT, LEAVE_PHONE_LIST_COPY, LEAVE_PHONE_STATUS_LABELS, LEAVE_SLOT_WORDS, MATERIAL_CATEGORY_CHIPS_MAX, MATERIAL_CUT_OFF_REMINDER_TEXT, MATERIAL_STATUS_LABELS, PAYE_CLAIM_REPORT_CAPTIONS, PAYE_PAGES_COPY, PAYRUN_SNAPSHOT_NO_RUN_ERROR, PAYRUN_SNAPSHOT_ROWS_FAILED_MESSAGE, PAYRUN_SNAPSHOT_SHEET_UNREAD_NOTE, POSTCODES_IO_BULK_LIMIT, POSTCODES_IO_BULK_URL, PUSH_TEST_NOTICE_MESSAGE, PUSH_TEST_NOTICE_TITLE, QUALIFICATION_REMINDER_HOUR, QUALIFICATION_REMINDER_WINDOWS, SCHEDULE_CALENDAR_COPY, SIGN_IN_EMAIL_INVALID_MESSAGE, SIGN_IN_EMAIL_REQUIRED_MESSAGE, SIGN_IN_PASSWORD_REQUIRED_MESSAGE, SITE_AUDIT_TYPES, SITE_MAP_LOOKUP_FAILED_TEXT, SUBCONTRACTOR_ALL_TRADES, SUBCONTRACTOR_CONTACT_POSITIONS, SUBCONTRACTOR_DEFAULT_POSITION, TASK_COMPLETED_NOTICE_TITLE, TASK_CREATED_NOTICE_TITLE, TOOLBOX_REMINDER_COPY, TOOLBOX_REMINDER_DEFAULT_TITLE, TOOLBOX_SCHEDULED_COPY, TOOLBOX_SIGNER_COPY, TOOLBOX_SIGN_STATE_LABELS, TOOLBOX_TALK_DEFAULT_TITLE, TRIAL_BLOCKED_LOGIN_MESSAGE, VARIATION_WORKBOOK_TEXT, WHOLESALER_RECENT_SENDS, annualLeaveDefaultsWriteFields, annualLeaveTeamPersonRow, canManageMaterialLine, canManageOrganisationQualifications, claimEvidenceHeadingText, coordinatesFromAddressText, deadlineAssignedNotices, deadlineCompleted, deadlineCreatedHistory, deadlineEditedHistory, deadlineFileAttached, deadlineFormSave, deadlineItemWriteFields, deadlineListSavePlan, deadlineNotAppliedMessage, deadlineProgressed, deadlineReminderNotices, deadlineReopened, deadlineRescheduled, deadlineSiteAuditTitle, displayTalkTitle, healthSafetyFileStoragePath, healthSafetyHubStats, isPlaceholderTalkTitle, leaveLastDayKey, leavePersonPageLists, leavePersonRow, leavePhoneLists, leaveRemainingAfterText, materialAddedNotices, materialCatalogueDuplicate, materialCatalogueDuplicateMessage, materialCatalogueItemFromLine, materialCategoryChips, materialCutOffReminderPlan, materialStatusLabel, materialsNearestDayWithLines, overtimeReportsNewestFirst, overtimeRequestTitle, parsePostcodesIoBulk, parseQualificationDocument, payeClaimEvidencePagesText, payeClaimReportNotice, payePayrunPaidText, payeRangeText, payrunSnapshotBookingChanges, payrunSnapshotRowHasUnreadSheet, payrunSnapshotSheetRun, payrunSnapshotSheetWithChange, qualificationExpiryReminders, resolveWarningDetectionRaw, savedReportTimeText, scheduleCalendarEvents, scheduleCalendarFileMessage, scheduleCalendarFileName, scheduleCalendarIcs, scheduleCalendarLeftOutMessage, scheduleCalendarName, scheduleCalendarPackedEvent, scheduleCalendarResultMessage, signInEmailMessage, signInFormMessages, siteAuditAuthoredJobIds, siteAuditListStats, siteAuditTypeChip, siteAuditsVisibleToViewer, siteMapJobShown, siteMapPlacement, siteMapPlacementUnplaced, siteMapPostcode, siteMapUnplacedReason, siteMapUnplacedText, subcontractorContactFields, subcontractorContactNameParts, subcontractorContactReady, subcontractorContactsWith, subcontractorFirmFields, subcontractorFirmInTrade, subcontractorFirmList, subcontractorFirmMatches, subcontractorFirmReady, subcontractorTrades, talkFileNameHint, taskAssigneeAccountIds, taskAttachmentFields, taskCompletedNotices, taskCreatedNotices, taskFileStoragePath, taskProofFields, teamLeaveHero, toolboxIssueIsOverdue, toolboxIssueIsScheduled, toolboxIssueTitle, toolboxReminderTalkTitle, toolboxRowsStillToSign, toolboxScheduledTalks, toolboxTalkAwaitingCount, toolboxTalkReminder, toolboxTalkSignOffTotals, toolboxTalkTradeText, toolboxTalksToSign, trialAccessBlocked, trialLoginBlockMessage, variationParentIdForms, variationWorkbookText, wholesalerActivity, wholesalerCity, wholesalerHistoryMatches, wholesalerList, wholesalerMatches, wholesalerSendSummary
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/claimEvidence.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/crossPlatformContract.ts, lib/canonical/dataParity.ts, lib/canonical/deadlineWrites.ts, lib/canonical/deadlinesAndTasks.samples.ts, lib/canonical/deadlinesAndTasks.test.ts, lib/canonical/derivedIds.ts, lib/canonical/emailChange.ts, lib/canonical/healthSafetyHub.test.ts, lib/canonical/healthSafetyHub.ts, lib/canonical/homeQuickActions.ts, lib/canonical/index.ts, lib/canonical/jobFilePaths.ts, lib/canonical/launchForms.test.ts, lib/canonical/launchJ.samples.ts, lib/canonical/launchJ.test.ts, lib/canonical/leaveDecisions.ts, lib/canonical/leaveDisplay.ts, lib/canonical/leaveLists.test.ts, lib/canonical/leaveLists.ts, lib/canonical/localReminders.ts, lib/canonical/materialDelivery.ts, lib/canonical/materialLines.ts, lib/canonical/notificationPreferences.ts, lib/canonical/notificationRecipients.ts, lib/canonical/offlinePolicy.ts, lib/canonical/operationsDocuments.ts, lib/canonical/operativeQualifications.ts, lib/canonical/orgComplianceReminders.ts, lib/canonical/organizationSettings.ts, lib/canonical/payeClaims.ts, lib/canonical/payeOvertime.ts, lib/canonical/payePages.test.ts, lib/canonical/payePages.ts, lib/canonical/payrunSnapshotChanges.test.ts, lib/canonical/payrunSnapshotChanges.ts, lib/canonical/peopleDocuments.ts, lib/canonical/recordsDocuments.ts, lib/canonical/scheduleCalendar.test.ts, lib/canonical/scheduleCalendar.ts, lib/canonical/signInForm.ts, lib/canonical/siteAuditLists.test.ts, lib/canonical/siteAuditLists.ts, lib/canonical/siteMapPlacement.test.ts, lib/canonical/siteMapPlacement.ts, lib/canonical/subcontractorForms.ts, lib/canonical/taskNotices.ts, lib/canonical/taskRules.ts, lib/canonical/toolboxTalkSigning.test.ts, lib/canonical/toolboxTalkSigning.ts, lib/canonical/trialAccess.ts, lib/canonical/variations.ts, lib/canonical/wholesalerScreen.ts, lib/canonical/writeRules.ts
Done when:
- [ ] Packed hash in iOS equals 2e13435b863601c5da308975607575e1bf698b1a21b50f245487b8332675157b
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 62593bcf3965acd36fae028a38e76d394b3de6a60e84712c2389b5c7884a1669)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.157.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.157.0

- **Where a job sits on the site map** (§21; Android P28; new `lib/canonical/siteMapPlacement.ts`, moved from web `lib/maps/siteMapPlacement.ts` unchanged, web's copy deleted): `siteMapPlacement`, `siteMapPlacementUnplaced`, `siteMapPostcode`, `coordinatesFromAddressText`, `siteMapJobShown`, `siteMapUnplacedReason`, `siteMapUnplacedText`, `SITE_MAP_LOOKUP_FAILED_TEXT`, `parsePostcodesIoBulk`, `POSTCODES_IO_BULK_URL`, `POSTCODES_IO_BULK_LIMIT`. Fetching and remembering postcodes stays each app's (web `lib/maps/siteMapPostcodeLookup.ts`). Reuses `worksTab`, `jobWorkStatus`.
- **Site audit lists and figures** (§29; P28; new `lib/canonical/siteAuditLists.ts`): `siteAuditsVisibleToViewer`, `siteAuditAuthoredJobIds` (moved from web), `siteAuditTypeChip`, `siteAuditListStats`, `SITE_AUDIT_TYPES` (web's second list in `lib/ios-parity/enums.ts` gains the missing "Pre-Start"; only an unused schema read it). Every screen shows the figures it showed; web's Site audit page now always takes "Last submitted" from the newest audit date (it took the first row it held, which a partly refreshed list could leave out of order); the screens' three ways of reading an unknown audit type are kept as named readings (`stored`, `grouped`, `general`) until the owner picks one.
- **Health & safety hub figures** (§21; P28; new `lib/canonical/healthSafetyHub.ts`): `healthSafetyHubStats`, moved from web `ProjectHealthSafetySection.tsx` and added up from the toolbox talk rules (`toolboxIssueIsScheduled`, `toolboxTalkSignOffTotals`, `toolboxTalkAwaitingCount`), so there is no second test of a scheduled talk. It takes the `roster`: someone who signed under another of their ids is not waited for, as since 1.152.0. Web's `trackingAwaitingCount` is deleted, and the Scheduled and Active lists and the figures now read one clock time, so a figure always matches its list.
- **Variations filed under an older job id** (§1; P28): `variationParentIdForms(jobId)` lists the ids to read, the stored one first. For the phones; web still reads the stored id only (owner question).
- **Submitting a new site audit offline** (§2, §29; P10): `site_audit.submit` is `allowedOffline` in `OFFLINE_ACTIONS`, as both phones already do; `site_audits.save` (changing a saved audit) stays online only.
- **Material status words** (§28; P510): `materialStatusLabel`, `MATERIAL_STATUS_LABELS`, replacing web's `lib/maps/siteLocation.ts` copy: the same words, but a stored status is now read with `normalizeMaterialWorkflowStatus`, so a word nobody knows ("Delivered") reads "Draft" where web's copy echoed it. Web shows no difference, because its store already normalises the status. The resend review's statuses were already `partitionMaterialsForResend` (1.135.0).
- **Variations Excel words** (§22; P140): `variationWorkbookText`, `VARIATION_WORKBOOK_TEXT` (sheet names, Company / Job / Generated, "Totals (3)"), moved from web's workbook; the web file is byte-identical.
- **Operatives' jobs and the warning settings** (§4.6, §21; P26): the jobs of a person's bookings, tasks and deadlines were already loaded by `operativeJobIds` → `jobQueryPlan({ documentIds })` (tests and fixture added); `resolveWarningDetectionRaw` is now packed, unchanged.
- **Test notification words** (§13; P270): `PUSH_TEST_NOTICE_TITLE`, `PUSH_TEST_NOTICE_MESSAGE`, web's words.
- **Last active timings** (§36; P390): `LAST_SEEN_TIMINGS` (15 minutes, never twice within 2 minutes), web's values.
- **Reminders a phone sets on itself** (§13; P243; new `lib/canonical/localReminders.ts`, phones only): `materialCutOffReminderPlan`, `qualificationExpiryReminders`, `deadlineReminderNotices`, from the iPhone's words and windows, every day and time in the organisation zone; a person is named by `noticePersonName`, and `materialCutOffReminderPlan` is null until the organisation's settings have loaded (`{}` for a company that stored none: 16:00, Monday to Friday). The timesheet reminder's audience was already `timesheetParticipant`; §13 now says so.
- **Signed-out email forms** (§14; P12; new `lib/canonical/signInForm.ts`): `signInEmailMessage`, `signInFormMessages` and their three messages, the iPhone's words. The pattern is the one the login-email change already used (`EMAIL_SHAPE`, `emailChange.ts`); web's server email check calls it, with the same answers. How the sign-in page looks is not a rule.
- **Data check with nothing compared** (§27; P117): `dataParitySummary` says "Data check: no lists could be compared this time (checked 14:05)" with one line per reason, instead of claiming every list matches. The panel is hidden (`dataCheckPanel` off).
- Contract: `ruleCalls` for every new function (`launchJ.samples.ts`).

## iOS work for 1.157.0

# iPhone and Android notes (1.157.0)

Line numbers are iOS `origin/main` on 23 Dec 2026. Nothing below is urgent: no pay, hours or write shape changes. Where an owner question is open (J-Q1 to J-Q6), keep the iPhone as it is.

## iPhone copies to replace

| Swift | Call instead | Watch for |
|---|---|---|
| `Core/SiteMapPlacement.swift` `SiteMapPlacementRules` (63–180) | `siteMapPlacement`, `siteMapJobShown`, `siteMapUnplacedText`, `siteMapUnplacedReason`, `parsePostcodesIoBulk` | iPhone takes typed coordinates only with a comma (web also with a space, J-Q4); reads address line 1, then the formatted address, not the stored `siteAddress`. The Apple lookup (`appleGeocode`, :234) and the cache stay phone code: put its answers in the `postcodes` map. |
| `Views/SiteAuditView.swift:214` `siteAuditsForCurrentUser` | `siteAuditsVisibleToViewer(audits, { operativeMode, viewerIds })` | It matches one id; pass every id the person goes by. An operative may then see more of their own old audits, never fewer. |
| `Views/SiteAudit/SiteAuditRevampViews.swift:20–61` | `siteAuditListStats(audits, { typeReading: 'general' })` | Use `itemCount` for "Photos" and `lastByCreated`, which are what the iPhone shows today (J-Q1 to J-Q3). |
| `Views/ProjectHealthSafetyView.swift:407–421, 647` | `healthSafetyHubStats({ issues, signatures, ramsDocuments, nowMs, roster })` | Pass the `roster` (every users document of the company), so someone who signed under another of their ids is not waited for. The "to sign" lists (:1381, :1389) are the 1.152.0 toolbox rules. |
| `Core/FirebaseBackend+Variations.swift:1481` | `variationParentIdForms(jobId)` | Same ids as today, stored one first. |
| `Core/VariationWorkbookBuilder.swift:62, 101–158, 205, 336` | `variationWorkbookText`, `VARIATION_WORKBOOK_TEXT` | "Sept", not "Sep", in the generated line. |
| `Models/MaterialsModels.swift:17–24` `displayLabel` | `materialStatusLabel(raw)` | An unknown stored word reads "Draft". |
| `Core/Offline/OfflinePolicy.swift` | new action `site_audit.submit` | `RulebookParityTests` compares the table, so this case is needed with the sync. |
| `Core/Rulebook+JobAccess.swift:538`, `Core/FirebaseBackend+ReadPlans.swift:148` | `operativeJobIds` → `jobQueryPlan(viewer, { documentIds })` | P26 item 36, needed before `enforcedReads` is switched on. |
| Organisation settings reader for `warningDetection` | `parseWarningDetection(resolveWarningDetectionRaw(topLevel, settings.warningDetection))` | P26 item 38. |
| `Core/AuthFormValidation.swift` (whole file) | `signInEmailMessage`, `signInFormMessages` | Same words and pattern. |
| `Core/NotificationService.swift:190–222`, `Core/LocalNotificationService.swift:263, 386–440` | `materialCutOffReminderPlan` | Two real differences: the iPhone fires on the phone's clock, the rule is the organisation's; the audience is the user level, so a person with no level and an admin with a stray operative-mode flag now get it, and an operative-role person with a manager flag no longer does. Pass null until the organisation document has loaded (no reminder), and `{}` when it holds no cut-off settings (16:00, Monday to Friday). |
| `Core/NotificationService.swift:317–495` | `qualificationExpiryReminders` | Pass each person's `firstName`, `surname` and `email`; the line manager's text names them by `noticePersonName`. Dates read "31 May 2026" instead of the phone's locale format. Who gets their own reminders follows the user level: a person whose role is operative but who has no operative-mode flag now gets their own (nothing today), and an admin with a stray flag gets their reports' reminders, not their own. |
| `Core/NotificationService.swift:1129–1175`, `Core/WorkAccess.swift:314–440` | `deadlineReminderNotices` | The date in the message is the organisation's (the alerts already fire on the organisation's day). The alert on the phone matches one id only: match every id of the person, as the inbox rows already do. |
| `Core/NotificationService.swift` (~1955) | `PUSH_TEST_NOTICE_TITLE`, `PUSH_TEST_NOTICE_MESSAGE` | |
| `ContentView.swift:1233` `LastSeenHeartbeat` | `LAST_SEEN_TIMINGS` | |

## Android

| Android | Call |
|---|---|
| `core/data/.../SiteMapData.kt`, `app/.../ui/site/SiteMapScreen.kt` | `siteMapPlacement`, `siteMapJobShown`, `siteMapUnplacedText` |
| `app/.../ui/site/SiteAuditScreens.kt`, `core/data/.../SiteAuditData.kt` | `siteAuditListStats` (`general`), `siteAuditsVisibleToViewer`; submit with `site_audit.submit` (it asks `site_audits.save` today) |
| `app/.../ui/site/HealthSafetyHub.kt` | `healthSafetyHubStats` (with the `roster`) |
| `app/.../ui/site/VariationWorkbook.kt` | `variationWorkbookText` |
| `app/.../ui/auth/AuthFormValidation.kt` | `signInFormMessages` |
| `core/data/.../push/PushTestSender.kt` | `PUSH_TEST_NOTICE_TITLE`, `PUSH_TEST_NOTICE_MESSAGE` |
| `core/data/.../LastSeenHeartbeat.kt` | `LAST_SEEN_TIMINGS` |
| Reminders (not built yet) | `materialCutOffReminderPlan`, `qualificationExpiryReminders`, `deadlineReminderNotices` |

## New rulebook sections

- 39. Toolbox talks: what a person is asked to sign, and reminding (1.152.0)
- 1.157.0 — 2026-12-23
- 1.156.0 — 2026-12-23
- 1.155.0 — 2026-12-23
- 1.154.0 — 2026-12-23
- 1.153.0 — 2026-12-23
- 1.152.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
