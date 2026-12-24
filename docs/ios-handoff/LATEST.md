# iOS follow-on — rulebook 1.172.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.171.0 → 1.172.0
Packed hash: 859194ab77213d689c818b7db53bd3c93fbe1193d8d61deafb62f0521a2746f6
Rulebook sha256: 76408deaf1eeee231e096e504ea0c74f0293bf5294294a7b05004ca05dc5a63f
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: ff06153aac7bc87dc34de58ed7125032529265a4bf6aae652cc4b2fdd6004298
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: HEALTH_SAFETY_DOCUMENT_SEARCH_COPY, PROFILE_PHOTO_PHONE_REDRAW, dayOvertimeIncludedText, deadlineReminderRowPlan, fileReportAllowed, healthSafetyDocumentSearch, organisationRoleCounts, overtimeLineDetailText, overtimeRequestLineText, parseUserEmailClaim, staffAccountRoleOf, storedFileTarget, userEmailClaimPath
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidLastPages.samples.ts, lib/canonical/androidLastPages.test.ts, lib/canonical/bookingHoursText.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/deadlineReminderRows.ts, lib/canonical/fileReports.ts, lib/canonical/healthSafetyDocumentSearch.ts, lib/canonical/index.ts, lib/canonical/inviteEmailClaim.ts, lib/canonical/organisationRoleCounts.ts, lib/canonical/payeOvertime.ts, lib/canonical/profilePhoto.ts, lib/canonical/storedFileTarget.ts
Done when:
- [ ] Packed hash in iOS equals 859194ab77213d689c818b7db53bd3c93fbe1193d8d61deafb62f0521a2746f6
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 76408deaf1eeee231e096e504ea0c74f0293bf5294294a7b05004ca05dc5a63f)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.172.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.172.0

Ten small shared rules for the Android app's last pages. Nothing people see or are paid changes on the website or the iPhone.
- **New:** `dayOvertimeIncludedText` (P688, §4.3), `organisationRoleCounts` (P23, §11), `deadlineReminderRowPlan` (P679, §13, §16), `healthSafetyDocumentSearch` with `HEALTH_SAFETY_DOCUMENT_SEARCH_COPY` (P748, §24), `PROFILE_PHOTO_PHONE_REDRAW` (P263, §36), `userEmailClaimPath` (P61, §14); `staffAccountRoleOf` (P775, §35) is now exported.
- **Moved from the website, which now calls them, same answers:** `parseUserEmailClaim` (P61, §14), `storedFileTarget` (P78, §24), `fileReportAllowed` (P80, §24), `overtimeLineDetailText` and `overtimeRequestLineText` (P769, §25).
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.172.0

Ten small shared rules for Android's last pages. For the iPhone nothing is urgent, and no screen, button or step changes. Each one replaces the iPhone's own code with the same answer; **wait** where it says so, because the owner has not answered.

1. **A day's overtime words** (P688): `MyScheduleView.swift` `overtimeIncludedLine` and the overtime sums of `mergedDaySegments` read `dayOvertimeIncludedText` (it also asks for more than 0.05h worked, as the card does). Give it the script's own `payrollHoursResult` answers: Swift's `PayrollHoursSegment` has no `workedHours`, and without it the line is always empty.
2. **User roles line** (P23): `OrganisationSettingsHubView.roleCountsSubtitle` reads `organisationRoleCounts(...).text`, given `organizationUsers` (already one row a person).
3. **Deadline inbox rows** (P679): `NotificationService.syncDeadlineInboxNotifications` writes `deadlineReminderRowPlan`, each row only when it is not there.
4. **Search on RAMS and Other documents** (P748): `ProjectHealthSafetyView` `filteredRamsDocuments` and `filteredOtherDocuments` and their words read `healthSafetyDocumentSearch`, `HEALTH_SAFETY_DOCUMENT_SEARCH_COPY`.
5. **Whose email is it** (P61): `FirebaseBackend+LinkedRosterRow.linkedRowEmailClaims` reads `userEmailClaimPath`, `parseUserEmailClaim`.
6. **Profile photo numbers** (P263): `StorageUploadPolicy` reads `PROFILE_PHOTO_PHONE_REDRAW`.
7. **How a stored file opens** (P78): `StoredFileLink.swift` `StoredFileTarget.target(for:)` → `storedFileTarget`. **Wait**: it would also open plain `http://` storage links, with their token or on `storage.googleapis.com`, which the iPhone shows as no file today.
8. **"Report a problem with this file"** (P80): `VariationDetailView`, `OperativeQualificationsEditorView` read `fileReportAllowed`; keep the check that the file is still uploading. **Wait** for the certificate: somebody who opens their own from Manage Users is offered the button today, and this would take it away.
9. **Overtime lines** (P769): `OvertimeViews.swift` `lineDetail` → `overtimeLineDetailText(line, line.timeSlot)`; `describe` → the day, " · ", then `overtimeRequestLineText(line)`.
10. `staffAccountRoleOf` (P775) is for Android: nothing to do.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.172.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
