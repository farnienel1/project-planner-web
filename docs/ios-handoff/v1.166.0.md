# iOS follow-on — rulebook 1.166.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.165.0 → 1.166.0
Packed hash: d6fd2336159fb6a3d9bf434c01f1b42778fa9bd63755b18da04289e18179bab2
Rulebook sha256: e43ed8047948214d049776fdbc39466d51d9295a48cbd0743385257d9a946929
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 705247c94020b123213d7c6f8e89bf83cb9d14f5e54e776ede41decc198bf7fc
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TIMESHEET_EXPORT_FILE_NAME_MAX, canManageDeadlines, documentDayKey, fileNameSafeText, toolboxTalkNotNotifiedText
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/dayKeys.ts, lib/canonical/index.ts, lib/canonical/launchR4.test.ts, lib/canonical/operationsDocuments.ts, lib/canonical/operativeRowsTidy.ts, lib/canonical/payeClaims.ts, lib/canonical/peopleDocuments.ts, lib/canonical/permissionLevels.ts, lib/canonical/personalSiteAudits.ts, lib/canonical/recordsDocuments.ts, lib/canonical/reportPay.ts, lib/canonical/storedTimes.test.ts, lib/canonical/timesheet-save-samples.json, lib/canonical/timesheetClarity.ts, lib/canonical/timesheetDocument.ts, lib/canonical/timesheetExport.test.ts, lib/canonical/timesheetExport.ts, lib/canonical/timesheetPeriod.ts, lib/canonical/timesheetReviewerChanges.ts, lib/canonical/timesheetSignOffReminder.ts, lib/canonical/toolboxTalkIssuing.test.ts, lib/canonical/toolboxTalkIssuing.ts, lib/canonical/toolboxTalks.samples.ts, lib/canonical/weeklyReportData.ts, lib/canonical/weeklyReportPay.ts, lib/canonical/weeklyReportSections.ts, lib/canonical/weeklyReportTimesheetFeed.ts, lib/canonical/weeklyReportTimesheets.test.ts, lib/canonical/weeklyReportTimesheets.ts, lib/canonical/workDocumentReaders.ts
Done when:
- [ ] Packed hash in iOS equals d6fd2336159fb6a3d9bf434c01f1b42778fa9bd63755b18da04289e18179bab2
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e43ed8047948214d049776fdbc39466d51d9295a48cbd0743385257d9a946929)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.166.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.166.0

- **A plain day is that day in every time zone** (§1). New `documentDayKey(value, timeZone)`, one function in place of the copies each file had. For a company in New Zealand, Fiji or Tonga the Weekly report read a plain day as the day after, so the first day of a signed week was left out: £800 of £1,000. The other readers of a stored day (jobs, price work, expenses, deadlines, employment start and change days, the start of a pay rate, timesheets, tasks, claims, reports) use it too; labour and manager bookings stay as they were. Nothing changes from the Americas to Sydney, but one: a pay run start typed as a plain day (`timesheetStoredStartDayKey`; no app writes one) is that day in the Americas too, not the day before.
- **A stored signature time keeps its part of a second** (§8; Android P602). `timesheetTimestampMs` dropped the nanoseconds of `{ seconds, nanoseconds }`. When somebody signed again in the same second as an earlier counter-signature, a phone took the sheet as counter-signed and did not show that its pay had changed. A phone's save of a timesheet also wrote the time back cut to the second; it stays whole now. The website and the server hold exact times already, and no notice id changes.
- **A name can no longer stop a pay run's email** (§8; Android P652). `timesheetExportFileName` cleans "/", "\", a double quote and the other characters `timesheetGeneratedFileName` already cleans (`fileNameSafeText`, new, one list), and cuts a name too long for the email. Any other name gives the same file name as before.
- **A repeated toolbox talk Issue says what it came to** (§39; Android P610): `sameTalk` and `notOnIssueUserIds` on `toolboxTalkIssueWrite`, `addedUserIds` and `earlierTry` on `toolboxTalkAddRecipientsWrite`, so a lost answer leaves nobody untold and tells nobody twice. The words are proposed. Nothing stored changes, and the website does as before.
- **`canManageDeadlines(user)`** (§23; Android P630): one function for a question each app asked itself. The answer is the same for everybody.
- **Midnight on the finish wheel** (§37; owner 24 Dec): `bookingWheelTimes` also gives `midnightFinish`, true only for a stored finish of 24:00, so an app can offer 24:00 there and nowhere else.
- **Bookings and jobs that could not be loaded** (§7): `reportReadsCheck` takes `bookingsFailed`, for a report that would otherwise be built from the phone's own copy. Without it the answer is as before.
- Website only, no new rule (§1, §9). Leave booked for somebody else passes the company's zone, so a New York company's 24 Dec is no longer stored as London midnight and read as 23 Dec. The leave calendars mark a stored day on its own square, whatever the computer. A booking made on a computer east of the company (Madrid for a London company) was stored, and its clashes, leave, duplicates and overtime rate checked, for the day before: scheduling a job (staff and firms) and booking yourself on My Schedule now use the company's midnight of the picked day (`organizationMidnightOfCalendarDate`, `lib/orgTime/organizationWeek.ts`). With the computer in the company's zone nothing changes. Stored records are not touched. Also: the job week grid and both My Schedules show the bookings `bookingOccupiesDay` counts, as the phones do (a cancelled booking no longer shows, a completed one does); an operative's My Schedule shows leave kept under their second record; a site audit saved under the job id in capitals shows on its job (deadlines, Site audits).

## iOS work for 1.166.0

Seven requests from the Android chat. No screen, button, step or word changes on the iPhone, and nothing stored has a new shape.

**1. Nothing to do, comes with the packed file.** A plain day is that day in New Zealand, Fiji and Tonga too (the Weekly report paid £800 of £1,000 there), and a signature time keeps its part of a second (`timesheetTimestampMs`). A phone with the older copy goes on reading documents of this version exactly as it does today. A phone's save writes a signature time back whole now; the older copy cut it to the second.

**2. A stored day** is `documentDayKey(value, timeZone)`. Do not take the day of a reader's `…Ms` field when the reader gives a day key. Labour and manager bookings read their day as before.

**3. The exported timesheet's file name** has to come from `timesheetExportFileName(personName, paymentRunStamp)`. `InvoicingView.swift` builds it itself today ("… timesheet for payment run date …"), so a name with "/", "\" or a double quote still makes the whole pay run's email fail there. For every other name the file name is the same.

**4. Toolbox talks, for a try again after a lost connection.** `toolboxTalkIssueWrite` says with `none` whether the talk is the stored one (`sameTalk`) and who picked now is not on it (`notOnIssueUserIds`). `toolboxTalkAddRecipientsWrite` gives `addedUserIds`; pass `earlierTry: { nowMs, addedUserIds }` only when an earlier try of the same press got no answer. The words (`TOOLBOX_ISSUE_COPY`, `toolboxTalkNotNotifiedText`) wait for the owner: **show none of them yet.**

**5. `canManageDeadlines(user)`** gives what `!userStore.isOperativeMode()` gives in `ProjectDeadlinesView.swift`, for everybody.

**6. Midnight as a finish.** `bookingWheelTimes(start, end)` gives `midnightFinish`: 24:00 is offered at the end of the finish wheel only when it is true (owner, 24 Dec). `BookLabourFlowView.swift` offers 24:00 on its End wheel for every booking today (`allowedRange` up to 24 × 60).

**7. `reportReadsCheck`** takes `bookingsFailed`, for a report whose bookings or jobs came only from the phone's own copy. Leave it out and the answer is as before.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.166.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
