## Summary

The last shared rules several Android screens wait on: where a job sits on the site map, site audit and health & safety figures, the Variations Excel words, material status words, phone reminders, and a few small words and timings (Android P10, P12, P26, P28, P117, P140, P243, P270, P390, P510). Web code was moved into the rulebook and its copies deleted. On web only the words of the hidden Data check panel change, and the Site audit page's "Last submitted" now always takes the newest audit date (it took the first row it held, which a partly refreshed list could leave out of order). [Likely]

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | Calls the rulebook for all of these; own copies deleted; no visible change except the hidden Data check panel and "Last submitted" on a list held out of order; `lib/ios-parity/enums.ts` audit types gain "Pre-Start" (read only by an unused schema) | `components/site-map/useSiteMapJobs.ts`, `components/home/dashboard/SiteMapHomeCard.tsx`, `app/dashboard/site-map/page.tsx`, `components/site-audit/SiteAuditScreen.tsx`, `components/projects/features/*`, `components/projects/materials/MaterialsSendListSheet.tsx`, `lib/variations/variationWorkbook.ts`, `lib/notifications/pushTest.ts`, `lib/security/validation.ts`, `components/auth/LoginBrandScreen.tsx`, `lib/stores/authStore.ts`, `components/shell/AppShell.tsx` |
| iOS | Not changed here; hand-off lists each Swift copy to replace | hand-off notes |
| Shared rule | New `siteMapPlacement.ts`, `siteAuditLists.ts`, `healthSafetyHub.ts`, `signInForm.ts`, `localReminders.ts`; additions in `variations.ts`, `operationsDocuments.ts`, `notificationPreferences.ts`, `writeRules.ts`, `offlinePolicy.ts`, `dataParity.ts` | `lib/canonical/*`, `docs/RULEBOOK.md` §1, §2, §4.6, §13, §14, §21, §22, §27, §28, §29, §36 |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 23 Dec | P8 dropped | ✓ not built |
| 23 Dec | J-Q1 to J-Q6: where web and the iPhone differ | ✗ not decided; each app unchanged |
| 23 Dec | P5 Android app-icon number | ✗ needs an owner deploy; steps in the report |

Judgement calls to confirm: the Data check words, the reminders' time zone and "Sept", who gets the cut-off reminder, `site_audit.submit`.

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| web `useSiteMapJobs.ts`, `SiteMapHomeCard.tsx`, `app/dashboard/site-map/page.tsx` | `siteMapPlacement`, `siteMapJobShown`, `siteMapUnplacedReason`, `siteMapUnplacedText` ✓ |
| web `SiteAuditScreen.tsx`, `ProjectSiteAuditSection.tsx` | `siteAuditListStats`, `siteAuditTypeChip`, `siteAuditsVisibleToViewer` ✓ |
| web `ProjectHealthSafetySection.tsx` | `healthSafetyHubStats` ✓; the Scheduled / Active list filters stay inline ✗ (the toolbox signing release replaces them) |
| web `ProjectMaterialsSection.tsx`, `MaterialsSendListSheet.tsx` | `materialStatusLabel` ✓ (an unknown word now reads "Draft"; not visible, the store already normalises) |
| web `lib/variations/variationWorkbook.ts` | `variationWorkbookText` ✓ |
| web `lib/notifications/pushTest.ts`, `authStore.ts`, `AppShell.tsx` | `PUSH_TEST_NOTICE_*`, `LAST_SEEN_TIMINGS` ✓ |
| web `lib/security/validation.ts`, `publicFormSchemas.ts`, `LoginBrandScreen.tsx` | `signInEmailMessage` and its words ✓ |
| web `lib/legal/ageConfirmation.ts`, `lib/interest/registration.ts` | own email patterns ✗ (follow-up: they accept or refuse a few different addresses, so a switch is a behaviour change) |
| web variation store reads | stored job id only ✗ (J-Q5) |
| iOS and Android | own copies ✗ (follow-up: hand-off) |

## Ways in checked

By reading the code, not in a browser: site map from the sidebar and the Home card; site audits from the hub and a job's tab; a job's Health & safety, Materials and Variations pages; Settings test notification; the sign-in page.

## Screen map rows updated

Data health; Job materials; Send order to wholesaler; Site audit hub; New site audit; Job site audits tab; Job variations; Job health & safety; My notifications; Site map; Sign in.

## Deploy needed

Nothing to deploy (hosting only).

## minimumIosBuild needed

No: no pay, hours or write change.

## Not done / follow-ups

- Owner questions J-Q1 to J-Q6.
- P5 (Android app-icon number): `functions/index.js` change and an owner deploy.
- P8 dropped. P12 has no rule for how the page looks. P26 deadline part shipped in 1.148.0.
- At merge with the toolbox signing release: `healthSafetyHubStats` should call its `toolboxIssueIsScheduled`; expect conflicts in `ProjectHealthSafetySection.tsx` and `lib/healthSafety/hsTracking.ts`.
- Audit visibility compares ids exactly as stored, as today; rulebook §1 says without letter case.
- Email patterns in `ageConfirmation.ts` and `registration.ts`.
- iOS and Android copies.

## What I did NOT check

- No browser run, no phone build, no production data.
- Full suite: left to GitHub. Two known local failures and four type errors come from the missing `xlsx` package here.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [x] Every way in opened and matched (by code reading, listed above)
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
