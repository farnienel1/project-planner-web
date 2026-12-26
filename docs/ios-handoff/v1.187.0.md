# iOS follow-on — rulebook 1.187.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.186.0 → 1.187.0
Packed hash: 19f2eb1e05fa8e1e4f1fee49fb803ee1fa2e9a5d4cebf7ff0632f4fbb558811c
Rulebook sha256: f9d1284f2a0b7a269b3caca2886e606db18d801f97a8ee9e1a188c813b61ab06
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 57faf3f0af0df7870db40267d9763f2100ad9fa17ef20adf15127c584fa9c0a1
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: BOOKING_ADMINS_AND_MANAGERS_ONLY_MESSAGE, BOOKING_JOB_NOT_MANAGED_MESSAGE, DEADLINE_GENERAL_TRADE, FORMER_PERSON_LINK_FAILED_NOTE, MATERIAL_NO_DATE_TEXT, PROFILE_PHOTO_SPEC, SITE_AUDIT_PDF_PHOTO_SPEC, SUPER_ADMIN_CHANGE_SUBTITLE, TIMESHEET_UTR_BLANK_MESSAGE, bookingShiftLabel, deadlineFormTrades, onlineReplaceFailureMessage, orgComplianceShareLinksHeading, qualificationShownCode, sensitiveProfileBoxesShown, siteAuditPdfPhotosNotice, siteAuditPhotoAnswer, subcontractorDayPeopleText, subcontractorWeekRow, superAdminChangedText, variationLabourTwinWarning
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidLastPages.samples.ts, lib/canonical/androidLastPages.test.ts, lib/canonical/androidLastRules.test.ts, lib/canonical/bookingSaveText.ts, lib/canonical/bookingTimes.test.ts, lib/canonical/bookingTimes.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/claimEvidence.ts, lib/canonical/clashCardEntries.test.ts, lib/canonical/clashCardEntries.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/deadline-list-samples.json, lib/canonical/deadlineFormOverNewer.ts, lib/canonical/deadlineList.samples.ts, lib/canonical/deadlineList.test.ts, lib/canonical/deadlineList.ts, lib/canonical/deadlineWrites.ts, lib/canonical/deadlinesAndTasks.samples.ts, lib/canonical/fileReports.ts, lib/canonical/formerPeople.ts, lib/canonical/index.ts, lib/canonical/materialLines.ts, lib/canonical/orgComplianceShareLinks.ts, lib/canonical/orgSession.ts, lib/canonical/ownCompany.samples.ts, lib/canonical/ownCompany.test.ts, lib/canonical/peopleDocuments.ts, lib/canonical/peopleFilesAudits.samples.ts, lib/canonical/peopleFilesAudits.test.ts, lib/canonical/peopleSearch.ts, lib/canonical/profilePhoto.ts, lib/canonical/qualificationLibrary.samples.ts, lib/canonical/qualificationLibrary.test.ts, lib/canonical/sensitiveProfile.ts, lib/canonical/siteAuditLists.ts, lib/canonical/siteAuditPhotos.ts, lib/canonical/subcontractorBookingPeople.ts, lib/canonical/superAdminChange.ts, lib/canonical/taskViewing.ts, lib/canonical/timesheetClarity.ts, lib/canonical/userForms.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals 19f2eb1e05fa8e1e4f1fee49fb803ee1fa2e9a5d4cebf7ff0632f4fbb558811c
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 f9d1284f2a0b7a269b3caca2886e606db18d801f97a8ee9e1a188c813b61ab06)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.187.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.187.0

Twenty-five of the owner's smaller faults (list of 26 Dec): people and files, days and lists. No signed timesheet, no pay figure and no stored booking changes. Nothing to deploy; no migration.

- An email is changed only in the person's own company (`homeCompanyEditRefusal`). A person's page shows no VAT and UTR boxes in another company: new `sensitiveProfileBoxesShown`; `editUserAccess` answers the same. Timesheets, invoices and exports are as before.
- New: `onlineReplaceFailureMessage`, `BOOKING_JOB_NOT_MANAGED_MESSAGE`, `BOOKING_ADMINS_AND_MANAGERS_ONLY_MESSAGE`, `qualificationShownCode`, `SUPER_ADMIN_CHANGE_SUBTITLE`, `superAdminChangedText`, `TIMESHEET_UTR_BLANK_MESSAGE`, `orgComplianceShareLinksHeading`, `variationLabourTwinWarning`, `PROFILE_PHOTO_SPEC`, `SITE_AUDIT_PDF_PHOTO_SPEC`, `siteAuditPhotoAnswer`.
- Moved from the website, one new input (`device`): `siteAuditPdfPhotosNotice`. It and `siteAuditPhotosNotLoadedText` now read right in the middle of the sentence and for one photo: "the photo … is shown as a grey box".
- Changed answers: `parseQualificationDocument` (no made up code), `fileReportAllowed` (one's own certificate yes, `uploading` no), `PROFILE_PHOTO_PHONE_REDRAW.maxLongEdge` 2560 → 512.
- A Full day without times on a Saturday is measured with Saturday's own hours on the clash card (`clashCardEntry`). The "Clash cards" golden file is recorded again: only Saturday cards changed.
- `materialDraftSend` opens the nearest day with a draft, only its drafts ticked. `MATERIAL_NO_DATE_TEXT` for lines with no day. `materialCatalogueCounts` counts a brand once whatever its capitals.
- Deadlines: trades ignore capitals (`deadlineTradeOptions`, `filterDeadlines`, `groupDeadlines`, `sortDeadlines`, `deadlineList`, new `tradeValue`); new `deadlineFormTrades`, `DEADLINE_GENERAL_TRADE`; `deadlineFormSave` keeps a deadline without a due date.
- `bookingShiftLabel` is in the bundle.
- Website: one people search (`peopleSearch`), "Last submitted" by when it was made, "Last order" for orders only, one row per firm on a job's week, job addresses looked up in the company's country, task filters remembered per company, proof photos stamped with the company's time.
- **Linking a former person never brings in a colleague's records** (§11): `formerPersonLinkWriteFields` takes `roster` and leaves out an id somebody else goes by since; `rosterUnread` links nothing; new `FORMER_PERSON_LINK_FAILED_NOTE` (the website's words). Found by the Android review.

## iOS work for 1.187.0

Twenty-five of the owner's smaller faults (list of 26 Dec): people and files, days and lists. No signed timesheet, no pay figure and no stored booking changes. Nothing to deploy; no migration.

For the first iPhone update after launch, unless a line says that the sync alone brings it.

**iPhone, part f**

1. **Change Super Admin**, the words only: subtitle and sentence (`ManageUsersView.swift` 4022, 4161) from `SUPER_ADMIN_CHANGE_SUBTITLE` and `superAdminChangedText`; same words.
2. **Email**: where an admin changes somebody's email, ask `otherCompanyEditRefusal(of:changedFields: ["email"])` before the first write, `isSelf` for one's own.
3. **VAT and UTR**: on a person's page only (`ManageUsersView.swift` 2383) ask `sensitiveProfileBoxesShown` with `organizationId` (the open company) and `homeOrganizationId` (`storedOrganizationId`); leave both rows out when `ownCompanyIsAnother` and it is not one's own page, instead of "Held by admin". `UserStore.canViewSensitiveProfile(of:)` and `InvoicingView.swift` (5832, 10181, 10272) stay as they are.
4. **Replace** (`FirebaseBackend.swift` 8573 to 8596, `Rulebook+BookingReplace.swift` 188 to 195, `Rulebook+JobAccess.swift` 714 to 737): the sentences are now in the script, `onlineReplaceFailureMessage`. Same words; nothing people see changes. The iPhone may keep asking before it writes.
5. **Qualification library**: nothing to do; the code is null after the sync (`QualificationsManagementView.swift` 351, `QualificationLibraryBrowser.swift` 64).
6. **Words now in the script, same as today**: `TIMESHEET_UTR_BLANK_MESSAGE` (`InvoicingView.swift` 10197), `orgComplianceShareLinksHeading` (`InsuranceAccreditationsView.swift` 283), `variationLabourTwinWarning` (`VariationEditorSheet.swift` 812 to 830).
7. **Report a problem**: `fileReportAllowed` with `uploading: item.isPending` (`VariationDetailView.swift` 382); own certificates stay (`OperativeQualificationsEditorView.swift` 499).
8. **Audit photos that are gone** (164): classify each failed download with `siteAuditPhotoAnswer` (object-not-found is 404, a refusal 403, no signal null; `drawable: false` when `UIImage` cannot read it) and show `siteAuditPdfPhotosNotice(..., device: 'phone')` in `SiteAuditPDFBuilder.swift` 199; delete the sentence built in Swift there (208). The words changed a little for one photo and after "but": "the photo … is shown as a grey box", "all 6 photos … are shown as grey boxes"; `SiteAuditPhotoLoadTests.swift` (14 to 18) expects the old ones.
9. **Photo sizes** (165): the profile photo upload (`FirebaseBackend.swift` near 3446, 3689) takes `PROFILE_PHOTO_PHONE_REDRAW` (512) in place of `StorageUploadPolicy.photoMaxPixelDimension`; personal audit photos (`PersonalSiteAuditViews.swift`) go through `SiteAuditMediaProcessor` with `SITE_AUDIT_PHOTO_SPEC` and the date stamp, drawn straight from the camera's picture (no 1200 first, never enlarged); both PDFs use `SITE_AUDIT_PDF_PHOTO_SPEC` (now 720 for a job, 1600 for a personal one, `PayeClaimsViews.swift` 1396).

`minimumIosBuild` not needed.

**Android, part f**

- 163: `fileReportAllowed` says yes for one's own certificate, no with `uploading: true`.
- 165: `PROFILE_PHOTO_PHONE_REDRAW` is 512 px; `SITE_AUDIT_PHOTO_SPEC` with `siteAuditPhotoStampText` also for personal audits; `SITE_AUDIT_PDF_PHOTO_SPEC` for both PDFs.
- P130 f: `siteAuditPhotoAnswer` and `siteAuditPdfPhotosNotice` with `device: 'phone'`. Its words and those of `siteAuditPhotosNotLoadedText` changed a little for one photo: "the photo … is shown as a grey box".
- 91: `editUserAccess` with `organizationId`, or `sensitiveProfileBoxesShown`, for the boxes on a person's page only; the timesheet export keeps `canViewSensitiveProfile`. 92: ask `homeCompanyEditRefusal` with `email`.
- 152, 156, 157, 159, 162: the words above.

**iPhone, part d**

1. 101: Edit deadline shows an empty due box for a deadline without one and saves without a date (`deadlineFormSave` takes `dueDayKey` null or "").
2. 106: a proof photo taken with the camera is stamped with `claimEvidencePhotoStampText(at: capturedAt)` in the company's zone, drawn as `StorageUploadPolicy.stampedClaimPhoto`; delete `addTimestampWatermark` / `watermarkText` in `ProjectDetailView.swift` (~6185 to 6225, the phone's own clock).
3. 109: lines whose `dayKey` is null go under "No date" (`MATERIAL_NO_DATE_TEXT`) below the days, not on today, and saving one writes no day.
4. 120: search wholesalers with `wholesalerMatches` (finds a contact's phone), positions `SUBCONTRACTOR_CONTACT_POSITIONS`, trades `subcontractorTrades`.
5. 123: do not pass `statusLine` to `deadlineReopened`; offer `deadlineFormTrades(current)`.
6. 124: use `deadlineTradeOptions` / `deadlineList` and show `tradeValue` as the chosen trade.
7. 125: `pruneTaskFilters` at every change once loaded, `creators` over every task the person can see, `personKeys` as today. Filters are per company already.
8. 133: "Draft ready to send" goes to `dayKey` and ticks only `lineIds`.
9. 160: `bookingShiftLabel(timeSlot)` for an overtime booking with no times: text or null in, text out, "FULL DAY" gives "Full day".
10. Already so, nothing to do: 103, 104, 115, 126. 102 comes with the rulebook.

**Android, part d**

- 101: `deadlineFormSave` accepts `dueDayKey` null or "" for a stored deadline without a due date. A new deadline still needs one.
- 106: use `claimEvidencePhotoStampText(atMs, timeZone)`, the same text as `siteAuditPhotoStampText`. No new function.
- 120: `materialCatalogueCounts` counts a brand once whatever its capitals. Same input and output.
- 124: `deadlineTradeOptions`, `filterDeadlines`, `groupDeadlines`, `sortDeadlines` and `deadlineList` ignore capitals. New output field `tradeValue` of `deadlineList`. New `deadlineFormTrades(current)` → string[].
- **125: the answers of `pruneTaskFilters` with `personKeys` do not change. Android may use them now.**
- 133: `materialDraftSend` keeps `{ show, dayKey, lineIds }`; `dayKey` is now the nearest day with a draft.
- 109: `MATERIAL_NO_DATE_TEXT`.
- 160: `bookingShiftLabel(timeSlot)` is in the bundle.

**Every phone: linking a former person when adding a user**

Give `formerPersonLinkWriteFields` the whole `roster` (every account of the company, unfolded) and `rosterUnread: true` when it was not read whole from the server; nothing back with `rosterUnread` means: say `FORMER_PERSON_LINK_FAILED_NOTE`. Without a roster the function cannot leave out a colleague's id.

**Every phone: small parts.** A camera photo of a task leaves out `added` of `claimEvidencePhotoStampText` (that is the website's, which cannot tell when a photo was taken). `subcontractorWeekRow` and `subcontractorDayPeopleText` (one row per firm on a job's week) are in the script; the phones show one row already.

## New rulebook sections

- 1.187.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
