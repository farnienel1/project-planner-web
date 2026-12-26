# iOS follow-on — rulebook 1.198.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.197.0 → 1.198.0
Packed hash: 9fea4b0e1fbeb8aa657c1293bd02fc81a76c8fd8fc6603fe73312dafaa125235
Rulebook sha256: 40a6c1398971714a43d513dce686926b3cd27576e95bfa13b0dd52d256e39e3f
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: b8286c751f93f9b52806b441b122a985877262ec304c5dc1faa835955f759f2e
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: HEALTH_SAFETY_PAGE_FULL_MESSAGE, OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE, OVERTIME_GENERATE_CHECKING_MESSAGE, OVERTIME_GENERATE_UNREAD_MESSAGE, TOOLBOX_TAKE_BACK_COPY, healthSafetySignatureImageSpec, healthSafetySignaturePicture, managerCreatedNotices, offlineBookingRefusedReason, ownLeaveSlotChangeAllowed, siteAuditListOrder, toolboxTalkTakeBackRefusal
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bookingLeaveNotices.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/homeQuickActions.ts, lib/canonical/index.ts, lib/canonical/keepingWork.samples.ts, lib/canonical/launchJ.samples.ts, lib/canonical/leaveDecisions.ts, lib/canonical/leaveRequests.ts, lib/canonical/liveSources.ts, lib/canonical/memberDetails.samples.ts, lib/canonical/memberDetails.test.ts, lib/canonical/noticesAndAccess.samples.ts, lib/canonical/noticesAndAccess.test.ts, lib/canonical/notificationRecipients.ts, lib/canonical/offlineSyncResults.ts, lib/canonical/orgCompliance.test.ts, lib/canonical/orgCompliance.ts, lib/canonical/orgLineManagers.ts, lib/canonical/overtimeChoices.ts, lib/canonical/payProfile.ts, lib/canonical/payeOvertime.ts, lib/canonical/recordsDocuments.ts, lib/canonical/siteAuditLists.test.ts, lib/canonical/siteAuditLists.ts, lib/canonical/toolboxTalkSigning.test.ts, lib/canonical/toolboxTalkSigning.ts, lib/canonical/userForms.ts, lib/canonical/variationSaves.ts, lib/canonical/variations.test.ts, lib/canonical/worksCards.samples.ts, lib/canonical/worksCards.test.ts, lib/canonical/worksCards.ts, storage.rules
Done when:
- [ ] Packed hash in iOS equals 9fea4b0e1fbeb8aa657c1293bd02fc81a76c8fd8fc6603fe73312dafaa125235
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 40a6c1398971714a43d513dce686926b3cd27576e95bfa13b0dd52d256e39e3f)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.198.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.198.0

The third check of the website, the iPhone and Android against each other: everything follows live, two people at once lose nothing, and every page goes by the company that is open. Nineteen points were the owner's to decide (`docs/OWNER_DECISIONS.md`, 26 Dec).

**New functions, and answers that change only with a new input**

- **You've Been Booked** (§13, §37): `bookingCreatedNotice` and `bookingCreatedNotices` take `bookingIds`, the ids of the save's bookings, as part of the row id: a second booking of the same person on the same day and job, or one booked again after a cancel, is told too; the same save tried again or sent later is not. Without them as before. A booking that only moves between the two lists says nothing.
- **Leave** (§9, §13): `holidayBookedForYouNotice` takes `changedAtMs`, so somebody whose leave a manager changes to another day part is told, in a row of its own. New `ownLeaveSlotChangeAllowed(record, { selfBooks, viewer })`: an approved half day of one's own is not offered for change to somebody who may not book their own leave in the open company; a waiting one still opens. Removed leave and an accepted cancellation are told by the app notice, never by email.
- **A manager added** (§13): new `managerCreatedNotices`, the iPhone's words, one row for each other admin. The website sends it from Add user.
- **Site audits** (§29): new `siteAuditListOrder(audits, timeZone)`: a job's audits stand by the audit date, newest first, on every list and picker. "Last submitted" stays the audit made last.
- **Toolbox talk and RAMS signatures** (§1, §39): the picture is written once and small (`healthSafetySignatureWriteFields`: `arrayRow` without it; new `healthSafetySignatureImageSpec`), so a job has room for 150 signatures and more instead of 20 to 45. New `healthSafetySignaturePicture`; `parseHealthSafetyDocument` gives `signatureImageId`, `healthSafetySignatureRemovalWrites` gives `deletePaths`. Nothing writes `signatureImageId` yet: the readers come first.
- **Two people in one variation** (§22): `variationWriteFields`, `variationEditFields` and `variationLogEntryFields` take the stored variation as last argument; an edit is laid over it, so a line somebody else added, changed or took off meanwhile stays as they left it. The variation, its copy under the job and its log entry are one save. A variation with only its settings copies is made whole by the save that changes it.
- **Company documents** (§31): `orgComplianceUpdateWriteFields` and `orgComplianceReplaceWriteFields` take `opened`, the entry as the form opened it, and store only what was changed in the form.
- **Generate overtime report** (§25): `overtimeGenerateReady` takes `reportsState` (`reading`, `read`, `failed`): grey, with the reason and "Try again" (`retry`), until the server has given the saved reports of this person in this company. Without it as before.
- **Taking a toolbox talk back** (§39): a scheduled talk can be cancelled, or one person taken off it, on the website too; a talk that was sent only while nobody has signed it: new `toolboxTalkTakeBackRefusal`, words `TOOLBOX_TAKE_BACK_COPY`. When a job's Health & Safety page is full, every app says so in plain words (new `HEALTH_SAFETY_PAGE_FULL_MESSAGE`).

**The website follows live, and two people at once lose nothing**

- Open pages follow changed pay rates, working hours, payment runs, leave settings, bank holidays, warnings settings, qualifications, job types, the list of people, deadlines, sub contractor bookings, a stopped subscription and a deleted company. Awaiting, Signed off, Exported, their counts and My Timesheets update while they are open, never under somebody's finger or during an export. A pay rate changed while a generated weekly report is open is in every figure, the PDF, the Excel file and the print.
- An edit sends only what was changed since the form opened: booking times (always together), material lines, catalogue items, the Operatives entry after Edit user. A person's own overtime tick, cross or cog is refused when the booking changed meanwhile (`OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE`). A timesheet signature is checked and saved in one step.
- Dates and "today": certificate expiry, site audits, order delivery times and leave are the company's days, not the browser's. "Material order not placed" comes at the cut-off and goes when anybody sends the order.
- Pages: opening Notifications marks nothing as read; a row is read when it is opened, and "Mark all read" is a button. Warnings lists approved clashes with "Remove approval". Plain legal pages for the phones at `/in-app/privacy`, `/in-app/terms` and `/in-app/processors`. Store badges and "now on Android" are hidden until the apps are out (`APP_OUT`).
- "Needs a line manager" also names people who were invited and have not signed up yet. Own leave from half to full day has to fit the days left. A booking whose job id is stored as a project and as a small work gets no job kind, never a guess.

**The company that is open decides**

- A page open in a second tab stays in the company it was opened in until it is loaded again (§14). Another company than one's own opens with what that company says only: level, switches and active come from the membership there, live; while it cannot be read, "Couldn't load your account in this company. Check the connection and try again."
- Lists of people take level and switches from this company (`membershipTogglesHeld`), so a self-signed timesheet of somebody whose own company is another one counts as signed. "Change user type" opens on the switches held here.
- Job cards, the job page and the choice of job managers name everybody on the company's list, also somebody whose own company is another one (`jobManagerChoices`). `canViewPersonPay` takes `organizationId` and `viewerHomeOrganizationId`: pay the server refuses to a manager of another company is not offered. Without them as before.
- **Not synced** (§14): a new booking made without a signal and refused later is listed too, with the real reason (`offlineSyncResultRows` with kind `create`, `offlineBookingRefusedReason`).
- Server: the notices after a changed rate, changed hours or changed bookings of a signed timesheet, and the sign-off reminder, find people by this company's own records; the day somebody becomes PAYE is read as well. Functions deploy needed: see `docs/ios-handoff/notes/v1.198.0.md`.
- Firestore rules (§16): a right follows the role in the company that is open, also where leave is decided and where a timesheet's reviewer writes; a job's Health & Safety record is not deleted as a whole. The Storage rules read a line manager's level the same way. Rules deploy needed (Firestore and Storage); no index change.
- Contract: cases for every function named above. An app from before that sends none of the new inputs gets the answers of 1.197.0, but for `healthSafetySignatureWriteFields` (`arrayRow` without the picture) and job cards (names).

## iOS work for 1.198.0

The third check of the three platforms against each other: live everywhere, two people at once lose nothing, every page goes by the company that is open.

**For the iPhone app that launches.** Take the packed script, the contract file and the rulebook with the next sync. Every iPhone change below is already in the draft for the launch; the sync makes the parts marked * work.

**iPhone**

1. * You've Been Booked: the ids of the save's bookings go in (`bookingIds`).
2. * Leave a manager changed to another day part: `holidayBookedForYouNotice` with `changedAtMs`, once the server has taken it and only when the day part is another one. `ownLeaveSlotChangeAllowed(record, { selfBooks, viewer })` for one's own approved half day.
3. * Two people in one variation: the stored variation as last argument of `variationWriteFields`, inside the transaction.
4. * `overtimeGenerateReady` with `reportsState`; the reason and "Try again" beside the grey button.
5. * `siteAuditListOrder` for a job's audits; `healthSafetySignatureImageSpec` for the picture of a talk or RAMS signature.
6. No email about removed leave: the app notice only. The server keeps the template `leave_cancelled` for older versions.
7. `managerCreatedNotices`: Create Manager can take it in place of its own words (the same words). Whether Add user tells too is a question to the owner.
8. Company documents: `opened` on Edit details and on Replace file.

9. Opening another company: not a member there (the server says there is no membership and refuses the company's document) → "Switch organisation" on that page opens their own (on the website "Try again" does too). Until this company's creator is known, the Super Admin mark of the own company does not count here. A membership that names no level gives the level on this company's list, else the lowest.

**Android**

- `bookingIds` in every place that writes You've Been Booked, with the id the booking is stored under, also when it is sent later.
- Variations: one transaction: read the variation, `variationEditFields(base, next, stored)`, then the variation, its copy under the job and the log entry. `base` is the variation as the form opened it. A new one is never read first: the rules refuse the read of one that is not there.
- `ownLeaveSlotChangeAllowed`, `holidayBookedForYouNotice` with `changedAtMs`, `overtimeGenerateReady` with `reportsState` (`read` only when the answer is not from the phone's own copy), `siteAuditListOrder`, `managerCreatedNotices`, company documents with `opened`.
- Talk and RAMS signatures: write the row from `arrayRow` (it comes without the picture now), draw the picture by `healthSafetySignatureImageSpec()`, read it through `healthSafetySignaturePicture(row)`: `here`, `elsewhere` (read `organizations/{orgId}/{path}`) or `none`. "Has signed" never asks for a picture. Removing a talk or person also deletes each of `deletePaths`.
- Edit user: the copy onto the Operatives entry is the account as read after the save, never the page. An empty stored list of job types means that the last one was deleted.
- An operative reads the note of their own booking on its row in My Schedule, read only.

**Answers changed on purpose**

- `healthSafetySignatureWriteFields`: `arrayRow` comes without the picture; `parseHealthSafetyDocument` gives `signatureImageId`; `healthSafetySignatureRemovalWrites` gives `deletePaths`.
- `usersMissingLineManager` did not change; the website now shows its answer whole.
- Everything else answers as before unless the new input is given: `bookingIds`, `changedAtMs`, `stored`, `opened`, `reportsState`.
- New, so nothing to compare with: `ownLeaveSlotChangeAllowed`, `managerCreatedNotices`, `siteAuditListOrder`, `healthSafetySignatureImageSpec`, `healthSafetySignaturePicture`, `toolboxTalkTakeBackRefusal`, `TOOLBOX_TAKE_BACK_COPY`, `HEALTH_SAFETY_PAGE_FULL_MESSAGE`, `offlineBookingRefusedReason`; `offlineSyncResultRows` knows the kind `create`.
- Job cards and the job page name every manager on the company's list, also one whose own company is another one (`worksCards` samples).
- `canViewPersonPay`: pass `organizationId` and `viewerHomeOrganizationId`; without them as before.

**Server functions to publish after the merge (by the owner)**: `sendEmail`, `timesheetPayRateChangedNotice`, `timesheetWorkingHoursChangedNotice`, `timesheetBookingsChangedNotice`, `timesheetManagerBookingsChangedNotice`, `timesheetSignOffReminders`, `overtimeReportIntegrityCheck`.

**Order email, iPhone and Android:** `material_request` takes an optional `recipientNames` inside `data`: `{ "<address as in to, trimmed, lower case>": "<name>" }`, for every address. Each supplier is then greeted by their own name; without it as before.

## New rulebook sections

- 1.198.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
