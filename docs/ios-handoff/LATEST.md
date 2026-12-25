# iOS follow-on — rulebook 1.181.0

Generated 2026-12-25 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.179.0 → 1.181.0
Packed hash: 6499f84e6b7c0d7346ba079063e206bd64a924c10ed9281d2f49293cbd765405
Rulebook sha256: 02a9673114312e3a2e1bf0cee6642df6ba185febd22798f183c983ed9d90a326
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d4932a6d939c6e3bc13b4bbc78630fe0421ae9734561ac0543a9642abf7b76a4
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: SNAPSHOT_BEING_REBUILT_NOTE, SNAPSHOT_BEING_REBUILT_SELF_SIGNED_NOTE, TIMESHEET_GENERATE_COUNTER_SIGN_AGAIN_TEXT, TIMESHEET_GENERATE_SIGN_AGAIN_TEXT, TYPED_MONEY_UNCLEAR_MESSAGE, deadlinePeopleForJob, moneyFieldValue, newTaskAssignees, siteAuditPhotoStampText, taskOwnPerson, timesheetGenerateButton, typedMoney, variationHourShortcuts
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/androidSignOffAndDelete.samples.ts, lib/canonical/androidSignOffAndDelete.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/deadlinePeople.ts, lib/canonical/formsAuditsDeadlines.samples.ts, lib/canonical/formsAuditsDeadlines.test.ts, lib/canonical/index.ts, lib/canonical/inviteAccept.ts, lib/canonical/orgCompliance.ts, lib/canonical/payProfile.ts, lib/canonical/payRate.ts, lib/canonical/payeClaims.ts, lib/canonical/siteAuditPhotos.ts, lib/canonical/taskPeople.ts, lib/canonical/timesheetClarity.ts, lib/canonical/timesheetEntryDraft.ts, lib/canonical/timesheetGenerateButton.ts, lib/canonical/timesheetNotices.ts, lib/canonical/typedMoney.ts, lib/canonical/userDelete.ts, lib/canonical/variationHourShortcuts.ts, lib/canonical/variations.ts
Done when:
- [ ] Packed hash in iOS equals 6499f84e6b7c0d7346ba079063e206bd64a924c10ed9281d2f49293cbd765405
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 02a9673114312e3a2e1bf0cee6642df6ba185febd22798f183c983ed9d90a326)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.181.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.181.0

Differences between the website, the iPhone and Android that the owner settled on 25 Dec. What is paid, counted and deleted is worked out as before. The number 1.180.0 was skipped: that change is still being checked and gets a later number.
- **Money as it is typed** (§4.2, P778, P497): new `typedMoney` and `moneyFieldValue`, for every pay rate and amount. "1,250" is 1,250 everywhere (the iPhone saved 1.25). "1,25", "1.250,50" and letters are refused with one sentence; the website used to read "1,25" as 125 in a timesheet and "1e3" as 1,000. More than two decimals ("18.555", "1.250") are refused too, where a typed rate used to be saved as typed; a rate stored with more (18.375) opens and is saved unchanged while nobody edits it.
- **Hours buttons of a variation** (§22, P592): new `variationHourShortcuts`: Half day, Full day and Day + 2 from the company's own hours, as on the iPhone.
- **A new task starts with the person who makes it** (§21, P767): new `newTaskAssignees`, `taskOwnPerson` ("Me", moved from web).
- **The date on a site audit photo** (§29, P700): new `siteAuditPhotoStampText`: "21 Dec 2026, 14:05" in the company's time zone.
- **Who a deadline can be given to** (§23, P631, P632): new `deadlinePeopleForJob`, the iPhone's list, people who have not joined yet included.
- **"Resend sign-up email"** (§11, P694): the same invitation again on every app (`pickOpenInvitation`, 1.178.0). The website does not change.
- **The question before a person is deleted** (§11, P483): `deleteUserQuestion` says what happens to the bookings.
- **After a line manager signs** (§13, P671): the other line managers' notice opens the signed timesheet; `timesheetSignedNotices` no longer reads `otherLineManagersOpenSheet`. **A grey "Generate Timesheet"** (§8, P765) always says why, the one in the status card at the top and the one below: new `timesheetGenerateButton`.
- **Fixed. The first rate of somebody who also works for another company** (§8, P811): `payEditorStartingValues` takes `organizationId`, the open company. While `privatePay` is on, the rate on the account of a person whose own company is another one is that company's: it is no longer a starting value of a pay editor, nor the "previous" row of the rate history; only the open company's pay profile counts (`organizationPayPerson`, 1.176.0). Before, the first rate typed there also stored the other company's rate as the earlier one, and the Weekly report priced earlier days with it instead of "Rate not set". Without `organizationId` the answer is as before. Read `record`, whichever the `source` is. `payRateRequiredError` takes `visitor`: such a person with no rate here can still have their name or line manager changed; a rate is asked for once their pay or type is touched. The Operatives and Managers forms compare the account behind the entry with this company's rate, so an amount that happens to be the other company's is saved too; saving an entry without touching its pay no longer changes the account's rate, for anybody. Web `payProfileOverlay.ts`, `linkedPayBaseline.ts`, `EditUserProfile.tsx`.
- **Deploy:** the website only. No Firestore rules, Storage rules, index or function change; no migration. `minimumIosBuild` not needed: everything an older iPhone saves is still taken. Until the iPhone follows, pay rates are typed there without a comma.

## iOS work for 1.181.0

The owner's answers of 25 Dec to the differences between the website, the iPhone and Android. On the iPhone nothing changes beyond the points below: no other screen, button, step or way in.

1. `scripts/sync-rulebook-from-web.sh`.
2. **Money as it is typed** (§4.2, P778, P497): a pay rate typed as "1,250" is saved as 1.25 today. Read every typed amount of money with `typedMoney(typed)` → `{ amount, error }` and show `error` in the place of the form's other messages; do not save while there is one. An empty field stays what it is in each form. More than two decimals ("18.555", "1.250") are refused. **A stored amount with more decimals** (18.375) opens in full and is saved as it is while nobody edits it: give `typedMoney` the answer of `moneyFieldValue(typed, stored)`; `stored` is the number the field was opened with, and the field shows that number as it is, not rounded.
   - `parseDayRate` in `Views/ManageUsersView.swift` (Edit user) and in `Views/AddUserView.swift` (Add user); `parseOrganisationAmount` in `Views/OperativesView.swift`.
   - `Views/InvoicingView.swift` (the amount of price work and of an expense) and `Views/TimesheetManagerReviewSupport.swift` (the ⚙ amount; 0 stays allowed); `Views/Overtime/PayeClaimsViews.swift`; the cover in `Views/InsuranceAccreditationsView.swift`.
   - `Views/Variations/VariationEditorSheet.swift`: `variationDecimal` for a **cost** only. A quantity is not money and keeps reading "2,5" as 2.5. Leave days, hours and material quantities do not change either.
   - Before you take it, look at the number pad on a phone whose region writes a comma ("18,50"): it has no full stop, and "18,50" is refused now. What to do there is with the owner; phones set to the UK are not affected.
3. **Hours buttons of a variation** (§22, P592): `hourPresets` in `VariationEditorSheet.swift` becomes `variationHourShortcuts({ policy, dayKey })`. Same buttons, same hours; an empty list shows none, as `full > 0` does today.
4. **A new task** (§21, P767): "Myself" stays switched on. Which entry is the person is `newTaskAssignees` / `taskOwnPerson`; `AddProjectTaskView` stores the Managers and the Operatives entry of somebody who has both today. One or both is with the owner: leave it as it is until then.
5. **The date on a site audit photo** (§29, P700): `addTimestampWatermark` in `Views/SiteAudit/SiteAuditMediaProcessor.swift` draws `siteAuditPhotoStampText(takenAtMs, timeZone)` ("21 Dec 2026, 14:05", the company's time zone) in the box it has now. Leave the photos of a personal audit and of a task (`ProjectDetailView.swift`, its own copy) as they are.
6. **Who a deadline can be given to** (§23, P631, P632): `WorkAccess.peopleForJob` becomes `deadlinePeopleForJob(...)`: the iPhone's own list, order and lines, now also for the website. Compare both on a phone for names with accents.
7. **"Resend sign-up email"** (§11, P694): the three places in `Views/ManageUsersView.swift` that call `InvitationDocument.resend` send the invitation that `pickOpenInvitation(rows)` answers (rows from `invitationListConstraints`, as `closeEarlierInvitations` reads them, `createdAt` in milliseconds): the same email with that id, nothing written, nothing closed. When it answers null the iPhone makes a new one today and the website says `RESEND_NO_OPEN_INVITATION_MESSAGE`; which one is with the owner, so keep today's way for that case. When the read fails, say so and send nothing.
8. **Before a person is deleted** (§11, P483): the messages in `Views/ManageUsersView.swift` and `Views/OperativesView.swift` become `deleteUserQuestion(person, { actorManagesOperatives })`, with the same value that is given to `userDeleteWrites` (`actorManagesOperativesOnly`). Deleting an entry on the Operatives list (`OperativeStore.deleteOperative`) removes its bookings from today on whoever does it, so there leave the option out. "All bookings will be reassigned to the super admin" is not true and goes. The refusal for the company's creator stays. What is deleted does not change.
9. **After a line manager signs** (§13, P671): `notifyTimesheetCounterSigned` in `Core/NotificationService.swift` saves the rows of `timesheetSignedNotices(...)`, without `otherLineManagersOpenSheet`. A tap on the other line managers' row opens the person's sheet in User Timesheets.
10. **Under a grey "Generate Timesheet"** (§8, P765): the line in `MyTimesheetView` (`Views/InvoicingView.swift`) is `timesheetGenerateButton({ signed, lineManagerSigns, signedOff, loadingText, beingRebuilt, change }).reason`; `loadingText` is the iPhone's own sentence while it checks the bookings. **When the button can be pressed does not change on the iPhone:** leave `beingRebuilt` out, because holding the button while a copy is rebuilt is with the owner.
11. **The first rate of somebody who also works for another company** (§8, P811, a fault), in `Core/Rulebook+PayPrivacy.swift`. Three things, or it does nothing:
   - `payEditorStartingValues` is given `organizationId`, the open company, beside `privatePay`, and the `person` it is given carries **their own** company as `organizationId`: `AppUser.storedOrganizationId`, not `organizationId`, which can be filled with the open company (`payProfileFieldsJSON` sends none today). No company known: leave it out.
   - Use the answer's `record` also when `source` is `users`: that is the case of somebody with no rate here, whose record then has no basis and no rate. `payShown` returns the person unchanged there today, and `payEditorRecord(for:)` returns the subject without asking when no pay profile is found: ask with a null profile.
   - Edit user's "Set a day rate or hourly rate" check becomes `payRateRequiredError(person, { organizationId, homeOrganizationId, opened })`, `opened` being the record the form started from; without it every save for such a person is refused, also a new name.
   Then the field opens empty for them, and the rate history gets one row, not two. For people of the open company nothing changes. For somebody of another company the profile page uses the same record, and opening Edit user refreshes the copy other screens read, so the other company's rate goes from those too.

`minimumIosBuild` not needed.

For Android, the same rules:

- **The first rate of somebody who also works for another company** (P811): `payEditorStartingValues(person, profile, { privatePay, organizationId })`, the person with **their own** company as `organizationId`; use its `record` also when `source` is `users`. The rate check becomes `payRateRequiredError(person, { organizationId, homeOrganizationId, opened })`. Edit user can be opened for them again.
- **Money** (P778, P497): `typedMoney` (with `moneyFieldValue` when an entry is edited) for the pay rates of Add user and Edit user, the amounts of price work, expenses and claims, the ⚙ amount (0 allowed), the cost of a variation line and the cover of an insurance document. The number pad needs a comma and a full stop.
- **Variations** (P592): the three buttons of `variationHourShortcuts`; none when it answers an empty list.
- **New task** (P767): starts with `newTaskAssignees`; "Me" is `taskOwnPerson`. Opening and closing the form without a change asks nothing.
- **Site audits** (P700): draw `siteAuditPhotoStampText` on a job audit's photo before it goes up. Hiding and changing an audit (P701, P702) come with a later version.
- **Deadlines** (P631, P632): `deadlinePeopleForJob` in the New and Edit form, the people already on the deadline kept as now.
- **Resend** (P694): `pickOpenInvitation`, as in 1.178.0; no longer with the owner.
- **Delete** (P483): `deleteUserQuestion(person, { actorManagesOperatives })`, no longer with the owner.
- **After a line manager signs** (P671): save every row of `timesheetSignedNotices(...)`; the rows of the other line managers no longer wait.
- **Generate Timesheet** (P765): `timesheetGenerateButton(...)`, both `enabled` and `reason`.

## New rulebook sections

- 1.181.0 — 2026-12-25

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
