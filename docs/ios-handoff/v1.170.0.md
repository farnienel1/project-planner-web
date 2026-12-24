# iOS follow-on — rulebook 1.170.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.169.0 → 1.170.0
Packed hash: fa380b5c063bdf4f267174b7f1318d33f5a24a0d826ef463d714cd69c4f08082
Rulebook sha256: e5a4b1229f81482b840c0cb74738b8e2f929bc5b2921e00b20a773de8cb133a4
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: a5eb365974440a853b21aa489728aefd7494b5e911d9d9e7dd8203e954a7f5e3
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: NOTIFICATION_INBOX_LIMIT, OFFLINE_PENDING_BOOKING_OPERATIONS, SETTINGS_CLOCK_OPTIONS, SUPER_ADMIN_SUCCESSOR_EMPTY, TIMESHEET_REVISION_TOTAL_UNKNOWN, TOOLBOX_TALK_STATUS_TEXT, TOOLBOX_TALK_UPLOADED_TEXT, canChangeSuperAdmin, materialCutOffReminderInstants, notificationInboxQueryPlan, offlinePendingBookingOverlay, ownReadIdsForAccount, paymentRunScheduleRows, superAdminSuccessors
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/annualLeaveBalance.ts, lib/canonical/bookingPerson.ts, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/launchJ.samples.ts, lib/canonical/launchJ.test.ts, lib/canonical/leaveDeadlineTaskWords.samples.ts, lib/canonical/localReminderMoments.test.ts, lib/canonical/localReminders.ts, lib/canonical/notificationPreferences.ts, lib/canonical/offlinePendingBookings.samples.ts, lib/canonical/offlinePendingBookings.test.ts, lib/canonical/offlinePendingBookings.ts, lib/canonical/organizationSettings.ts, lib/canonical/paymentRuns.ts, lib/canonical/readsAndSettings.samples.ts, lib/canonical/readsAndSettings.test.ts, lib/canonical/staffAccess.ts, lib/canonical/superAdminChange.test.ts, lib/canonical/superAdminChange.ts, lib/canonical/timesheetRevisions.ts, lib/canonical/toolboxTalkLibrary.test.ts, lib/canonical/toolboxTalkLibrary.ts, lib/canonical/toolboxTalks.samples.ts
Done when:
- [ ] Packed hash in iOS equals fa380b5c063bdf4f267174b7f1318d33f5a24a0d826ef463d714cd69c4f08082
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 e5a4b1229f81482b840c0cb74738b8e2f929bc5b2921e00b20a773de8cb133a4)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.170.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.170.0

- **Notification inbox read** (P718, §1): new `notificationInboxQueryPlan`, `NOTIFICATION_INBOX_LIMIT`. Web `notificationStore.ts`; its own number is deleted. Same rows as before.
- **"Total not available (older export)"** (P703, §8): new `TIMESHEET_REVISION_TOTAL_UNKNOWN`. Web `timesheetRevisionCopy.ts`. Same words.
- **Already on this job, for managers** (P713, §37): `schedulablePeople` also takes `managerSiteBookings`. Nothing changes on the website: it passes no job or bookings and shows no such mark.
- **Edit user keeps a VAT number and UTR it could not read** (P719, §12, web only): before, both fields showed blank and a save erased the stored numbers. New `lib/sensitiveProfile/taxIdsForm.ts`; My Profile uses the same sentence.
- **This leave year's whole allowance** (P676, §4.4): `annualLeaveBalance` also answers `allowance`. Web `LeaveSummary` shows it instead of adding it up. Same figures.
- **Half-hour times in settings** (P677, §4): new `SETTINGS_CLOCK_OPTIONS`, in place of web's `MATERIAL_CUTOFF_TIME_OPTIONS` on the two pages that offered the same 48 times.
- **The payment runs on the phones' Weekly report** (P773, §4.5): new `paymentRunScheduleRows`, the iPhone's words. Phones only; the website lists the periods in its own picker.
- **Who is free, on the phone that made the change** (P152, P689, §2): new `offlinePendingBookingOverlay`, as the iPhone already does for labour bookings (`BookingStore.overlayingPendingOutbox`); of a manager's own bookings the iPhone lays only the waiting deletes over the server's (`ManagerScheduleStore.withoutQueuedDeletes`). Before, on Android, somebody booked with no signal could be booked again for the same day on the same phone. Phones only.
- **An operative in a second company sees their own bookings and leave** (P727, §9, §17): new `ownReadIdsForAccount`. Before, somebody with a login from before saw no bookings and no leave of their own in a company that is not their home company, once `enforcedReads` / `operativeOwnLeave` were on there. Web `readPlan.ts`, `holidayStore.ts`. Shown against the unchanged rules on the emulator.
- **Who may become Super Admin** (P695, §11): new `superAdminSuccessors`, `canChangeSuperAdmin`, `SUPER_ADMIN_SUCCESSOR_EMPTY` (`superAdminChange.ts`), moved from web. Web `EditUserProfile.tsx`, `DeleteAccountDialog.tsx`; `lib/staff/superAdminTransfer.ts` deleted.
- **Toolbox talk rows** (P667, §39): `toolboxTalkPicker` rows also give `purpose`, `tradeText`, `statusText`, `approved`, `uploaded`; new `TOOLBOX_TALK_STATUS_TEXT`, `TOOLBOX_TALK_UPLOADED_TEXT`. The fields they had are unchanged. No web screen uses the picker's rows.
- **The cut-off reminder's moments** (P680, §13): new `materialCutOffReminderInstants`. Phones only.
- **How long a missed reminder may still show** (P681, §13): new `endsAtMs` on `deadlineReminderNotices` and `qualificationExpiryReminders` rows and on the P680 moments. Words and times are unchanged. Phones only.
- Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.170.0

Small shared rules Android asked for. For the iPhone nothing is urgent, and no screen, button or step changes. Each one replaces the iPhone's own code with the same answer; **wait** where it says so, because the owner has not answered.

1. **Notification inbox** (P718): `NotificationService.startNotificationsListenerIfNeeded` takes field, order and limit from `notificationInboxQueryPlan`.
2. **"Total not available (older export)"** (P703): `Rulebook+TimesheetRevisions.swift` (`TimesheetExportedVersionRow.rows`) reads `TIMESHEET_REVISION_TOTAL_UNKNOWN` instead of swapping the word.
3. **Leave allowance** (P676): `Models/AnnualLeavePolicy.swift` `entitlementDays` reads `annualLeaveBalance.allowance`.
4. **Half-hour times** (P677): `OrganisationMaterialCutOffSettingsView.materialCutOffTimeOptions` and `OrganisationInvoicingSettingsView.timesheetClockOptions` read `SETTINGS_CLOCK_OPTIONS`; the second keeps adding a stored time that is not on the half hour.
5. **An operative in a second company** (P727): `JobAccessContext.updateOwnAccount` keeps the ids from `ownReadIdsForAccount`, one list per switch, with the home company from `users/{uid}.organizationId`; both plans take them. Until then an iPhone in the second company stays as it is today.
6. **Change Super Admin** (P695): `superAdminTransferCandidates` (`ManageUsersView.swift`) → `superAdminSuccessors`; `canOfferChangeSuperAdmin` and `UserStore.transferSuperAdmin` → `canChangeSuperAdmin`. **Wait** (the order of the names; the company's founder).
7. **Already on this job** (P713): `schedulablePeople` takes `managerSiteBookings`. **Wait** (the "On this job" filter).
8. **Toolbox talk rows** (P667) and **reminders** (P680, P681): nothing to do.
9. **Billing details that could not be read** (P719): **wait**.

10. **Bookings waiting on the phone** (P152): for labour bookings the iPhone already does this. When convenient, `BookingStore.overlayingPendingOutbox` (with `pendingLabourBookings`) reads `offlinePendingBookingOverlay`; leave `userId` out, so what shows stays as it is. **Wait** with a manager's own bookings (`ManagerScheduleStore` hides waiting deletes only, so a waiting create or edit leaves the page at the next load and comes back once sent), and with Daily Overview and My Schedule (the iPhone counts waiting bookings there; §2 says they are not recalculated): both would change what shows.
11. **Invoicing Period card** (P773): `InvoicingPeriodResolver.scheduleRows` and the weekly row in `WeeklyReportView.invoicingPeriodCard` read `paymentRunScheduleRows`. Same words.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.170.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
