# iOS follow-on — rulebook 1.196.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.194.2 → 1.196.0
Packed hash: 3e20f31e6006087146f682c8d634b70af04aa62a3b1b07fa61ea41a506679de7
Rulebook sha256: f894cdd0043fb2887315d2d43cee3d6ebd743f5b7baa43fcf46e425651e37f92
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d536c0140eee71c1ae374d370f3c1e639a63fa465de9ae51f45426f10d7ba000
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ACCOUNT_TYPE_GHOST_MESSAGE, COMPANY_LOGO_BOX_COPY, COMPANY_LOGO_COPY, MEMBER_DETAILS_COLLECTION, MEMBER_DETAILS_FROM_INVITATION_MESSAGE, MEMBER_DETAILS_NOT_LOADED_MESSAGE, MEMBER_DETAIL_FIELDS, MEMBER_DETAIL_OWN_FIELDS, WARNINGS_LOADING_COPY, WARNINGS_SCANNING_COPY, WARNINGS_WAIT_RECHECK_SECONDS, WARNINGS_WEAK_SIGNAL_SECONDS, addCalendarYearsToDayKey, companyLogoBox, dateOverviewPickerRange, detailsKeptHere, leaveDecisionList, memberDetailText, memberDetailsFromInvitation, memberDetailsPath, memberDetailsWrites, memberLeaveCarriesOver, organizationDetailsPerson, parseMemberDetails, superAdminPromotable, warningsWaitNote
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/accountsLinksNotices.test.ts, lib/canonical/androidAnswers.samples.ts, lib/canonical/androidAnswers.test.ts, lib/canonical/annualLeaveBalance.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/companyLogo.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/dueDates.ts, lib/canonical/ghostOperatives.test.ts, lib/canonical/index.ts, lib/canonical/leaveRequests.ts, lib/canonical/linkedRosterRow.ts, lib/canonical/liveSources.ts, lib/canonical/lostAnswer.test.ts, lib/canonical/memberDetails.samples.ts, lib/canonical/memberDetails.test.ts, lib/canonical/memberDetails.ts, lib/canonical/orgRoster.ts, lib/canonical/organizationSettings.ts, lib/canonical/ownCompany.test.ts, lib/canonical/peopleAccess.ts, lib/canonical/permissionLevels.ts, lib/canonical/superAdminChange.ts, lib/canonical/userDelete.ts, lib/canonical/warningsWait.ts
Done when:
- [ ] Packed hash in iOS equals 3e20f31e6006087146f682c8d634b70af04aa62a3b1b07fa61ea41a506679de7
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 f894cdd0043fb2887315d2d43cee3d6ebd743f5b7baa43fcf46e425651e37f92)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.196.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.196.0

Super Admin is never handed to a ghost, and four answers the phones had to work out for themselves. On the website only the first one shows.

- **Super Admin is never handed to a ghost** (§11). Delete my account listed every active person under "Or make a member an admin and the super admin", ghosts too, who have no app login: nobody could have signed in as the Super Admin after that. New `superAdminPromotable`; `superAdminSuccessors` leaves a ghost out; `superAdminTransferWrites` answers null and `accountTypeChangeWrites` refuses (`ACCOUNT_TYPE_GHOST_MESSAGE`) when one is asked for anyway. Web `DeleteAccountDialog.tsx`; `userStore.ts` says "Could not change super admin." instead of nothing when the change is refused. Edit user no longer tries to put a ghost's user type right on a save (`EditUserProfile.tsx`): it would be refused, and the save with it.
- **Date Overview** (§6, Android P175): new `addCalendarYearsToDayKey`, `dateOverviewPickerRange`, for the phones.
- **Warnings while they are being read** (§5, Android P465): new `warningsWaitNote`, `WARNINGS_LOADING_COPY`, `WARNINGS_WEAK_SIGNAL_SECONDS`, `WARNINGS_WAIT_RECHECK_SECONDS` for the phones, `WARNINGS_SCANNING_COPY` for the website (same words).
- **The company logo** (§24, Android P530 a): new `COMPANY_LOGO_COPY`, the website's words, which its pages now read from here; `companyLogoBox` and `COMPANY_LOGO_BOX_COPY` for the phones.
- **The leave requests somebody decides** (§9): new `leaveDecisionList`, the queue in the order the website already showed it.
- Contract: cases for all of these (`androidAnswers.samples.ts`), and a ghost for `superAdminSuccessors`, `superAdminTransferWrites` and `accountTypeChangeWrites`.
- Deploy: hosting only. No rules, index, Storage or Functions change; no migration writes.

## iOS work for 1.196.0

Super Admin is never handed to a ghost, and four answers the phones had to work out for themselves.

For the first iPhone update after launch. The sync alone changes nothing on the iPhone but this: `superAdminTransferWrites` answers null and `accountTypeChangeWrites` refuses when `to` or the person is a ghost, if the row says so (`ghost: true`).

**iPhone**

1. Delete my account, "Or make a member an admin and the super admin" (the draft, `Core/Rulebook+SuperAdminHandover.swift`): the filter and the sort in `SuperAdminHandover.members` go; ask `superAdminPromotable(roster, currentUserId, { organizationId })`. It lists ghosts today. Rows as for `superAdminSuccessors`, and leave out the person's own second row (`ownIds`) as `DeleteMyAccountView.swift` does with the admins.
2. `Core/Rulebook+SuperAdminChange.swift` (`superAdminSuccessors`): add `ghost` (`user.isGhost`) to the rows; without it a ghost with administrator flags is still listed. The same in the roster given to `superAdminTransferWrites` (`Core/UserStore.swift`); null means nothing was changed: say so.
3. Date Overview (`HistoricDailyOverviewView`): `minDate` and `maxDate` from `dateOverviewPickerRange(todayKey)`. The same days as now.
4. Warnings (`Core/WarningInputsReadiness.swift`, `WarningsWeakSignal`; `Views/WarningsDetailView.swift`): `note`, `savedNote`, `updatingNote`, `waitingNote`, `waitSeconds` and `recheckSeconds` are now `warningsWaitNote`, `WARNINGS_WEAK_SIGNAL_SECONDS`, `WARNINGS_WAIT_RECHECK_SECONDS` and `WARNINGS_LOADING_COPY`. The same words and times. What counts as waiting for the server (`isWaitingForServer`) stays the app's.
5. Company details, the box of the logo (`CompanyLogoPreviewKind`, `CompanyLogoPreviewLabel`): `companyLogoBox({ url, loadFailed })`. The same words.

Not to change before the owner's answer: the words around the logo, and the order of leave requests on Tasks (`TasksDetailView.swift`, by the day it was asked; the website by the first day of leave). Annual leave → Team has the order of `leaveDecisionList` already.

**Android**

- P175: `dateOverviewPickerRange(todayKey)` in place of 365 days either way.
- P465: keep the last complete scan of each company and person, show it at once, and put `warningsWaitNote` above it; with nothing saved `WARNINGS_LOADING_COPY` and the same note under it.
- P530 (a): `COMPANY_LOGO_COPY`, and `companyLogoBox` for a PDF logo and one that does not load.
- The approver's leave list: `leaveDecisionList`, on Team and on Tasks.
- Delete my account and Change Super Admin: `superAdminPromotable`, `superAdminSuccessors` with `ghost` on the rows.
- P79, the order of the lines of a material order: not in this version. No app has a chosen order; it waits for the owner.

**Answers changed on purpose**

- `superAdminSuccessors`: a row with `ghost: true` is left out.
- `superAdminTransferWrites`: null when the row of `toUserId` has `ghost: true`.
- `accountTypeChangeWrites`: `{ ok: false, reason: 'invalid', message: ACCOUNT_TYPE_GHOST_MESSAGE }` for a person with `ghost: true` and the kind `admin` or `manager`. No app offers it.
- New, so nothing to compare with: `superAdminPromotable`, `addCalendarYearsToDayKey`, `dateOverviewPickerRange`, `warningsWaitNote`, `WARNINGS_SCANNING_COPY`, `WARNINGS_LOADING_COPY`, `WARNINGS_WEAK_SIGNAL_SECONDS`, `WARNINGS_WAIT_RECHECK_SECONDS`, `COMPANY_LOGO_COPY`, `COMPANY_LOGO_BOX_COPY`, `companyLogoBox`, `leaveDecisionList`, `ACCOUNT_TYPE_GHOST_MESSAGE`.

`minimumIosBuild` not needed: no pay changes, and nothing an older iPhone writes is refused.

## New rulebook sections

- 1.196.0 — 2026-12-26
- 1.195.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
