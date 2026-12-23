# iPhone and Android notes (x.y.z)

Line numbers are iOS `origin/main` on 23 Dec 2026. Nothing below is urgent: no pay, hours or write shape changes. Where an owner question is open (J-Q1 to J-Q6), keep the iPhone as it is.

## iPhone copies to replace

| Swift | Call instead | Watch for |
|---|---|---|
| `Core/SiteMapPlacement.swift` `SiteMapPlacementRules` (63–180) | `siteMapPlacement`, `siteMapJobShown`, `siteMapUnplacedText`, `siteMapUnplacedReason`, `parsePostcodesIoBulk` | iPhone takes typed coordinates only with a comma (web also with a space, J-Q4); reads address line 1, then the formatted address, not the stored `siteAddress`. The Apple lookup (`appleGeocode`, :234) and the cache stay phone code: put its answers in the `postcodes` map. |
| `Views/SiteAuditView.swift:214` `siteAuditsForCurrentUser` | `siteAuditsVisibleToViewer(audits, { operativeMode, viewerIds })` | It matches one id; pass every id the person goes by. An operative may then see more of their own old audits, never fewer. |
| `Views/SiteAudit/SiteAuditRevampViews.swift:20–61` | `siteAuditListStats(audits, { typeReading: 'general' })` | Use `itemCount` for "Photos" and `lastByCreated`, which are what the iPhone shows today (J-Q1 to J-Q3). |
| `Views/ProjectHealthSafetyView.swift:407–421, 647` | `healthSafetyHubStats` | Overdue and "to sign" lists (:1381, :1389) belong to the toolbox signing release, not here. |
| `Core/FirebaseBackend+Variations.swift:1481` | `variationParentIdForms(jobId)` | Same ids as today, stored one first. |
| `Core/VariationWorkbookBuilder.swift:62, 101–158, 205, 336` | `variationWorkbookText`, `VARIATION_WORKBOOK_TEXT` | "Sept", not "Sep", in the generated line. |
| `Models/MaterialsModels.swift:17–24` `displayLabel` | `materialStatusLabel(raw)` | An unknown stored word reads "Draft". |
| `Core/Offline/OfflinePolicy.swift` | new action `site_audit.submit` | `RulebookParityTests` compares the table, so this case is needed with the sync. |
| `Core/Rulebook+JobAccess.swift:538`, `Core/FirebaseBackend+ReadPlans.swift:148` | `operativeJobIds` → `jobQueryPlan(viewer, { documentIds })` | P26 item 36, needed before `enforcedReads` is switched on. |
| Organisation settings reader for `warningDetection` | `parseWarningDetection(resolveWarningDetectionRaw(topLevel, settings.warningDetection))` | P26 item 38. |
| `Core/AuthFormValidation.swift` (whole file) | `signInEmailMessage`, `signInFormMessages` | Same words and pattern. |
| `Core/NotificationService.swift:190–222`, `Core/LocalNotificationService.swift:263, 386–440` | `materialCutOffReminderPlan` | Two real differences: the iPhone fires on the phone's clock, the rule is the organisation's; the audience is the user level, so a person with no level and an admin with a stray operative-mode flag now get it, and an operative-role person with a manager flag no longer does. Pass null until the organisation document has loaded (no reminder), and `{}` when it holds no cut-off settings (16:00, Monday to Friday). |
| `Core/NotificationService.swift:317–495` | `qualificationExpiryReminders` | Pass each person's `firstName`, `surname` and `email`; the line manager's text names them by `noticePersonName`. Dates read "31 May 2026" instead of the phone's locale format. |
| `Core/NotificationService.swift:1129–1175`, `Core/WorkAccess.swift:314–440` | `deadlineReminderNotices` | The due day is the organisation's, not the phone's; match assignees under every id. |
| `Core/NotificationService.swift` (~1955) | `PUSH_TEST_NOTICE_TITLE`, `PUSH_TEST_NOTICE_MESSAGE` | |
| `ContentView.swift:1233` `LastSeenHeartbeat` | `LAST_SEEN_TIMINGS` | |

## Android

| Android | Call |
|---|---|
| `core/data/.../SiteMapData.kt`, `app/.../ui/site/SiteMapScreen.kt` | `siteMapPlacement`, `siteMapJobShown`, `siteMapUnplacedText` |
| `app/.../ui/site/SiteAuditScreens.kt`, `core/data/.../SiteAuditData.kt` | `siteAuditListStats` (`general`), `siteAuditsVisibleToViewer`; submit with `site_audit.submit` (it asks `site_audits.save` today) |
| `app/.../ui/site/HealthSafetyHub.kt` | `healthSafetyHubStats` |
| `app/.../ui/site/VariationWorkbook.kt` | `variationWorkbookText` |
| `app/.../ui/auth/AuthFormValidation.kt` | `signInFormMessages` |
| `core/data/.../push/PushTestSender.kt` | `PUSH_TEST_NOTICE_TITLE`, `PUSH_TEST_NOTICE_MESSAGE` |
| `core/data/.../LastSeenHeartbeat.kt` | `LAST_SEEN_TIMINGS` |
| Reminders (not built yet) | `materialCutOffReminderPlan`, `qualificationExpiryReminders`, `deadlineReminderNotices` |
