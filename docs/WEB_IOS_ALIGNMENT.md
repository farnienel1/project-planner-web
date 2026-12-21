# Web ↔ iPhone rule alignment — checked 20 Dec 2026

**Start here in the new chat.** The table is verified; the owner goes through it row by row before anything is built. Read this file, then `docs/OWNER_DECISIONS.md` and `docs/agent-rules/owner-working-style.md`. The Android team's launch list is `docs/android-launch/WEB_PROMPT_LAUNCH.md`.

## Why this exists

Some business rules are not yet in the shared rulebook (`lib/canonical`). The iPhone (Swift) and web (app code) each work them out in their own code, and in places they disagree. Android may only use the rulebook, so it has no single answer to copy.

The owner wants web and iPhone to align 100% on rules. The goal for each row:

1. Write the rule once in `lib/canonical`.
2. Switch both apps to call it.
3. Prove with tests that nothing else changes.
4. Give Android the update.

## How the rows were checked

Two rounds of read-only code checks on 20 Dec compared web `origin/main` b77b56c (rulebook 1.131.0) with iOS `main` 9ca3b11:

1. A first pass found each difference.
2. A second, independent pass tried to disprove each claim, tracing from the button on screen to the deciding code on both sides.

Only claims that survived both are below; the second pass's corrections are folded in. iOS's packed rulebook copy is **1.122.3**, nine versions behind web. Nothing was run on a device or in a browser. iOS paths are under `Project Planner/` (note `FirebaseBackend.swift` is at that root, not in `Core/`).

## Owner decision status

**All 18 rows, the 2 iPhone-only bugs and the 3 shared bugs were decided by the owner on 20 Dec, row by row.** Each decision is a row in `docs/OWNER_DECISIONS.md` ("20 Dec decisions"); where it differs from the "Suggested" column below, the decisions file wins. Rows 10–15 are built in rulebook 1.134.0 (web + rulebook, PR #576; the iPhone follows in the 1.134 iOS PR); see `docs/OWNER_DECISIONS.md` for the status of the other rows. The "Suggested" column is only a starting point.

The 14 Dec ruling: where web and iPhone differ, follow the iPhone, except that dates always use the organisation's zone. Where one app is plainly wrong, use the better rule.

## A. Proven differences (18), verified twice

| # | P / Q | What | Web (file:line) | iPhone (file:line) | Example | Suggested |
|---|---|---|---|---|---|---|
| 1 | P284 | Add user's starting line manager when adding an operative from Operatives "+" | `components/users/AddUserScreen.tsx:232` starts with nobody; nothing seeds it. `addUserDefaultLineManagers` (`lib/canonical/userForms.ts:149-156`) has no caller outside lib/canonical | `Views/OperativesView.swift:91-100,123` → `Views/AddUserView.swift:331-336` (mode `.managerAddingOperative`) sets the adder; type locked to operative (:629) | An admin or manager adds an operative: web, no line manager; iPhone, the adder | iPhone. The owner already decided this 18 Dec |
| 2 | P282 | Edit user, the organisation's creator with no `isSuperAdmin` stored | `components/users/EditUserProfile.tsx:2150` shows the card on the stored flag only. (`editUserAccess` is used, via `lib/staff/userEditPermissions.ts:56`, to decide whether the page can be edited, not which card shows) | `Views/ManageUsersView.swift:1728-1730,4167`: stored flag OR `isOrganizationCreator` | Creator, no flag: web, normal permission rows (disabled); iPhone, the Super Admin card | iPhone |
| 3 | P82 | Catalogue CSV limit text | `components/materials/MaterialCatalogueScreen.tsx:638`: "max 2 MB · 10,000 items" | `Views/MaterialsCatalogueFlow.swift:1075`: "Max 5MB · 5,000 items". The check itself is the rulebook's 2 MB / 10,000 (`Core/MaterialCatalogCSV.swift:112,128`) | The iPhone text promises 5 MB, but files over 2 MB are refused | Web (the iPhone text is wrong) |
| 4 | P155 | Menu labels | `lib/navigation/dashboardNavigation.ts`: "Small Works" (76), "Manage Operatives" (86), "Sub Contractors" (268), "Help" (328). Site audit key `dashboard_site_audit` (190); custom label on every item (431) | `Navigation/MainMenuCatalog.swift`: "Small works", "Operatives", "Sub contractors", "Help & support" (168,179,303,356). Custom labels on 6 ids only, Site audit key `site_audit` (444-454) | A custom label under `dashboard_site_audit` shows on web only | iPhone words; custom labels on every item under one key |
| 5 | P165 | "User type partly saved" warning | `ManageUsersScreen.tsx:326-337`, `EditUserProfile.tsx:414-421` skip the check when the organisation has no `members` map; rule reads `person.id` only (`lib/canonical/permissionLevels.ts:707`) | `FirebaseBackend.swift:534` turns a missing map into `[:]`, so every admin is flagged; also accepts a `sameEmailUserIds` id (`Core/Rulebook+PermissionLevels.swift:587-605`; `ManageUsersView.swift:373`) | Org with no `members`: web flags nobody; iPhone flags every active admin | Rulebook: missing map flags nobody; accept the same-email id |
| 6 | P76 | Leave warning when booking a person filed under an Operatives row linked by `linkedUserId` (the row's email differs from the account's) | Week grid, Schedule and My Schedule find no leave (`ProjectScheduleWeekOverview:322`, `ScheduleScreen:135` → `leaveCheckPersonForBookingId` → `resolveBookingPerson`, matched by email only). **But** the Daily Overview change-booking sheet does find it (`DailyOverviewBookingSheet:225-229,305-310` via `bookingRowUserId`, `dailyOverviewPeople.ts:268`) | Edit and Book labour find it (`BookingLeaveConflictInputs.person`, `userId: operative.linkedUserId`; `BookingConflictRowsView:514`; `BookLabourFlowView:1969,2261`) | Row R (r@x), `linkedUserId` U (u@y), leave under U, booking under R: web week grid, no leave row; iPhone, purple row | iPhone (and web's own screens made consistent) |
| 7 | P29 pt 3 | Annual leave report, earliest year offered | `lib/annualLeave/annualLeaveReport.ts:57-75`: the earliest of `employmentStartDate` and every leave record's start | `Views/HolidayReportView.swift:66-72,96-104`: the Operatives row `startDate`, else account `createdAt`; leave records not looked at | Account made 2025, leave in 2024: web offers 2024–26; iPhone 2025–26 (2024 leave unreachable) | Web (all leave reachable) |
| 8 | P159 | Manager's decision note | `PersonalLeave.tsx:673-675`: "Manager note: {note}" on any status | `Views/HolidayView.swift:2352-2357`: "Note: {note}", hidden while pending | Approved with note "Crew covered": "Manager note: Crew covered" vs "Note: Crew covered". (The pending case: no normal flow leaves a note on a pending record, so likely never seen) | iPhone wording |
| 9 | P300 | Self-booker removing their own leave | `PersonalLeave.tsx:567-579` (via `AnnualLeaveScreen.tsx:43,174`): confirm "Remove this booking?" (Keep it / Remove); toast "Annual leave removed." only after success; any upcoming non-rejected row; online only | `Views/HolidayView.swift:2198-2210`: approved rows only, no confirm, toast even if refused; second path `:536-553` (✕ in self-booked list) no confirm, no toast; queued offline (`HolidayStore.swift:714-725`) | Tap Remove on approved leave: web asks first; iPhone deletes at once | Mixed: web's confirm and honest toast; offline queue allowed |
| 10 | Q66 | Exporting several pay runs at once | `TimesheetsScreen.tsx:762-885`: one email for every run | `Views/InvoicingView.swift:5956-5984`: one email per pay run (`TimesheetExportHelper.deliver`, :10782) | 1–15 and 16–31 Dec together: web 1 email, iPhone 2 | iPhone · **Built in 1.134.0** (web + rulebook, PR #576); iPhone in the 1.134 iOS PR |
| 11 | Q57 | Export when ONE person's pay is still loading | `TimesheetsScreen.tsx:537,795,817,823`: skips that person, exports the rest, names them ("Not exported — the bookings or pay settings were still loading; export again."). (Both apps stop the whole export when organisation-wide pay inputs aren't ready, :765-767) | `InvoicingView.swift:5795-5800`: stops the whole export, "Loading pay details…" (`Core/OwnPayOverlay.swift:170`) | A ready, B loading: web exports A and names B; iPhone exports nobody | Web · **Built in 1.134.0** (web + rulebook, PR #576); iPhone in the 1.134 iOS PR |
| 12 | Q62 | Claim evidence photo | `ClaimEvidencePicker.tsx:172` → `lib/siteAudit/prepareAuditPhoto.ts:27-73`: max 1280 px, JPEG 0.72, date/time stamp drawn on the photo | `ClaimEvidenceEditor.swift:140-153` → `Core/StorageUploadPolicy.swift:327-364`: max 2560 px, target 2.5 MB, qualities 0.85…0.12, then shrink to ≥480 px; no stamp | 4032×3024 photo: web 1280×960 stamped; iPhone 2560×1920 unstamped | iPhone · **Built in 1.134.0** (web + rulebook, PR #576); iPhone in the 1.134 iOS PR |
| 13 | Q63 | Claim report notice | `PayeClaimsScreen.tsx:492`: "Report downloaded. …" | `Views/Overtime/PayeClaimReportPDF.swift:338-343`: "Report ready. …"; plus "The report was saved but the PDF could not be made." (web shows the error text instead) | Same second sentence; first word differs | Each app its own first word; one failure sentence · **Built in 1.134.0** (web + rulebook, PR #576); iPhone in the 1.134 iOS PR |
| 14 | Q55 | "Hours changed" notice for a person with no names | `lib/overtime/overtimeData.ts:463-464`: "Someone …" | `Core/NotificationService.swift:1767` → `Models/AppModels.swift:662` `fullName` falls back to the email | No names, jo@x.com: "Someone changed…" vs "jo@x.com changed…" | iPhone · **Built in 1.134.0** (web + rulebook, PR #576); iPhone in the 1.134 iOS PR |
| 15 | Q56 | Pay-run dates in the line-manager peer notice and the export email | `lib/timesheets/paymentRunCopy.ts:59`: "1 – 15 December 2026", organisation zone (`timesheetNotifications.ts:191,202`; `TimesheetsScreen.tsx:777,870`) | `Core/TimesheetPayrollPolicy.swift:38-42,115-120` `Date.formatted(date: .abbreviated)`: the phone's locale and **phone time zone** (`InvoicingView.swift:8850,10867`) | London org, run 1–15 Dec: web "1 – 15 December 2026"; UK iPhone "1 Dec 2026 - 15 Dec 2026"; iPhone in New York "30 Nov 2026 - 14 Dec 2026" (wrong days); US iPhone "Dec 1, 2026 - Dec 15, 2026". The peer notice's de-dupe id includes this text, so the apps write different ids | One rulebook text in the organisation zone · **Built in 1.134.0** (web + rulebook, PR #576); iPhone in the 1.134 iOS PR |
| 16 | Q8 | Deleting a booking from a clash card | `components/warnings/WarningsScreen.tsx:563` → `app/dashboard/warnings/page.tsx:713-748`: deletes the booking only | `Views/WarningsDetailView.swift:686,695,1247` → `dismissWarning` → `Core/WarningResolutionStore.swift:376-379,435-446`: dismisses the cluster and every pair, even when the delete was refused | Cluster A–B, B–C; delete A on iPhone: B–C (still real) hidden on both apps | Web |
| 17 | Q59–61, Q67 | Weekly report export | `lib/weekly-report/weeklyReportSections.ts`: (a) "Approved clashes" section (:81-88); (b) one Project Breakdown per project plus "All Project Work" (:92-118); (c) file `WeeklyReport-YYYYMMDD`, first day, org zone (`WeeklyReportScreen.tsx:465,478`); (d) header in the org zone; (e) Sub Contractors has a People column; PAYE overtime / Price work / Expenses say "Job Number" | `Views/WeeklyReportView.swift`: (a) only approved *manager* clashes, no approved operative clashes (:988); (b) one combined section (:1154-1175); (c) `WeeklyReport-{unix seconds}` (`Core/WeeklyReportExportBuilder.swift:43-46`); (d) header in the phone zone (:424-428); (e) no People column (:1033); "Job No." in those three tables | (Both apps use "Job No." in the Project and Sub Contractor tables, and both use emoji section titles: not differences) | Per part: (a), (c), (d), (e) web; (b) to decide |
| 18 | P241 | Two people editing one job's deadlines | `lib/stores/deadlineStore.ts:140-185` (no transaction) + `lib/deadlines/logic.ts:526`: different deadlines are both kept, but the same deadline edited by both → later save wins; a deadline someone deleted comes back; if the re-read fails, the whole local list is written | `FirebaseBackend.swift:13129+,13300-13335`: transaction; applies only rows still as loaded; keeps deletions | A deletes D, then B (loaded earlier) edits X: web brings D back; iPhone keeps it deleted | iPhone |

Also proven, iPhone-only bugs (web is correct):

- **P220:** `Views/ScheduleSubcontractorView.swift:388,634-652` offers Custom but has no time fields, so a sub contractor Custom booking is saved with no times. Web stores them (`ScheduleSubcontractorForm.tsx:201-209`).
- **P26 item 36:** with `enforcedReads` on, the iPhone loads only an operative's labour-booking jobs (`FirebaseBackend+ReadPlans.swift:148` ← `Core/BookingStore.swift:54` ← `Core/Rulebook+JobAccess.swift:538-544`, with `managerBookings: []`). It misses jobs reached through tasks, deadlines and manager site bookings. Web includes them (`lib/access/readPlanSync.ts:42-62`).

## B. Bugs both apps share (verified)

- **P31 hide a job from an operative:** both ticks compare the exact id (web `components/projects/ProjectVisibilityPage.tsx:91,97`; iPhone `Views/ProjectDetailView.swift:3423-3434`), but the rule (`lib/canonical/worksLists.ts` `idKey`, `hiddenFrom`) ignores case and `user:`. With a stored "user:abc123" and user "abc123", both screens say visible and the rule hides the job; unticking doesn't un-hide it. Fix: one rulebook function for the tick and the toggle.
- **P299 (rulebook 1.131.0):** `parseHolidayDocument` (`holidayDocument.ts:182-196`) keeps only the boolean, dropping `cancellationRequestedAt`. So a parsed record with only the time reads as "not requested" in `leaveDecisionActions` and `leaveDecisionQueue`. It's latent: web fills the time from raw data (`converters.ts`, `holidayApprovalUtils.ts:171`), and iOS uses its own model. Fix in the rulebook.
- **organizationSwitcherRows** (`lib/canonical/orgSession.ts:14,172`) trims but doesn't lower-case; both apps lower-case but don't trim (`lib/orgMembership/organizationTrialPolicy.ts:38-39`, `OrganizationMembershipSupport.swift:117-118`). Neither app calls the rule. Fix: the rule does both, and the apps call it.

## C. Not differences

- Q58 exporting a superseded version: same in practice (the iPhone has an extra guard that can't fire).
- Q54 sign and export times: both use the device clock.
- P261 trial label: same logic (only the label layout differs).
- Q147 job week day list: the first pass found neither app shows one; the second pass did not re-prove this.

## Plan (proposed, owner to confirm)

1. The new chat has **write access to both repos** (web and iOS), so each fix lands in the rulebook, web and the iPhone together.
2. Release groups, in order, one PR per group per repo, each with a version bump, changelog, tests that record today's answers first, `npm run build:canonical`, `npm run rulebook:handoff`, independent review and owner OK:
   1. Rulebook bugs and people/admin: P299, P31, rows 1–5.
   2. Leave: rows 6–9.
   3. Timesheets and export: rows 10–15. This overlaps P232–P236 on the Android list; build them together.
   4. Weekly report: row 17 (P236).
   5. Warnings, deadlines, sub contractors and job access: rows 16, 18, P220, P26.
3. First bring the iPhone's rulebook copy up from 1.122.3 to web's version (iOS `scripts/sync-rulebook-from-web.sh` plus the hand-offs `docs/ios-handoff/notes/v1.123.0.md`… `v1.131.0.md`), so both apps run the same rulebook.
4. Where a fix changes pay, hours or permissions (rows 1, 5, 11 and 18 may), raise `minimumIosBuild` before switching it on.
5. Then tell the Android chat which versions to pick up.

## P232 work in progress (not committed)

Branch `w1132-payroll-lines` in this session's local worktree only; nothing was pushed. Findings so far:

- Almost all of web's `lib/timesheets/timesheetPayrollCollector.ts` already calls rulebook functions: `payRateOnDay`, `bookingPayrollHours`, `payrollMultipliedHours`, `payrollLineClockRanges`, `overlappingBookingIds`, `overtimeBookingFingerprint`, `timesheetDaysForPerson`, `employmentTypeOnDay`.
- What is left to move is the glue:
  - person and booking matching (`bookingIdsForAccount`, `findOperativeForUser`, `personRateHistoryIds`);
  - job labels;
  - `scheduleLabel`;
  - `formatTimesheetHours`;
  - line assembly and sorting.
- Plan: `timesheetPayrollLines` (plain JSON), with web's collector becoming a wrapper, and golden tests on web's current output.
