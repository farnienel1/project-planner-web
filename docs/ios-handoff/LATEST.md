# iOS follow-on — rulebook 1.128.0

Generated 2026-12-17 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.127.0 → 1.128.0
Packed hash: 4dd4910f9fd9c7cf4e6f45ca05c0de75b7e8f16e54f00a70056eaa97622e98a4
Rulebook sha256: 23653d03bd6546b134b125b9d332ce289cf11a1f54b978b7b711ef16c1be21d7
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 8cc5f127110e5166221d852544eaae0c4451aa05ba7c0cdf162118cfd063cc74
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ADD_USER_LEAVE_DAYS_MAX, INVITE_EMAIL_INVALID_MESSAGE, INVITE_EMAIL_PATTERN, INVITE_NAMES_REQUIRED_MESSAGE, INVITE_TRADE_REQUIRED_MESSAGE, JOB_FORM_CLIENT_REQUIRED_MESSAGE, JOB_FORM_DATES_REQUIRED_MESSAGE, JOB_FORM_DEFAULT_LENGTH_DAYS, JOB_FORM_EDIT_INCOMPLETE_MESSAGE, JOB_FORM_END_BEFORE_START_MESSAGE, JOB_FORM_INCOMPLETE_MESSAGE, JOB_FORM_LOCATION_REQUIRED_MESSAGE, JOB_FORM_REQUIRED_FIELDS, STAFF_TRADE_TYPES, WHOLESALER_CONTACT_REQUIRED_MESSAGE, WHOLESALER_NAME_REQUIRED_MESSAGE, addUserDefaultLineManagers, addUserLeaveDays, canManageWholesalers, editUserAccess, inviteDetailsError, inviteEmailValid, invitePlaceholderUserCreateFields, jobCreateDocument, jobCreatedNotices, jobDurationText, jobFormDefaultEndDay, jobFormRequiredProgress, jobSaveFields, operativeCreatedNotices, staffTradeComplete, wholesalerFields
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/jobForm.ts, lib/canonical/offlinePolicy.ts, lib/canonical/operationsDocuments.ts, lib/canonical/staffAccess.ts, lib/canonical/staffTrade.ts, lib/canonical/userForms.ts, lib/canonical/userProfile.ts
Done when:
- [ ] Packed hash in iOS equals 4dd4910f9fd9c7cf4e6f45ca05c0de75b7e8f16e54f00a70056eaa97622e98a4
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 23653d03bd6546b134b125b9d332ce289cf11a1f54b978b7b711ef16c1be21d7)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.128.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.128.0

- **Jobs** (§21, P222–P224): `jobCreateDocument`, `jobSaveFields`, `jobFormRequiredProgress`, `jobFormDefaultEndDay`, `jobDurationText`, `jobCreatedNotices`. Web creates a job with it; a new small works on web now ends 7 days after its start, as on the iPhone (was 30).
- **Edit user** (§11, P226): `editUserAccess`. On web an admin can no longer edit the organisation's creator when `isSuperAdmin` is not stored on them.
- **Invites** (§11, P227–P231): `invitePlaceholderUserCreateFields`, `inviteDetailsError`, `inviteEmailValid`, `INVITE_EMAIL_PATTERN`, `STAFF_TRADE_TYPES`, `staffTradeComplete`, `addUserLeaveDays`, `addUserDefaultLineManagers`, `operativeCreatedNotices`. Web writes an invited admin's chosen line manager onto their placeholder (it was left off), asks an admin for no trade, refuses "Other" with no words, and accepts only the emails the iPhone does (no apostrophe). A ghost's "Operative added" notice on web has the iPhone's words.
- `employmentEffectiveLabel` also takes `now` as an ISO moment or a day key (P228).
- **Wholesalers** (§28, P68 a, P256): `wholesalerFields`, `canManageWholesalers`.
- **Offline** (§2, P71, P225, P255): `works.create`, `works.edit`, `wholesalers.save`, `wholesalers.delete` are online only, as they already were.

## iOS work for 1.128.0

Checked against iOS 9ca3b11. Do the hand-offs from 1.123.0 to 1.127.0 first. Each row: the new export → the Swift it replaces.

| Export | Replace in iOS |
|---|---|
| `jobCreateDocument`, `jobSaveFields` | `FirebaseBackend.jobDocumentPayload` (~2455) and the save code of the create and edit job screens. Pass `managers` (id, email) and `accounts` (id, email, isActive) so `managerUserIds` is written; pass the stored document as the editor opened it to `jobSaveFields`, and `mayChangeManagers`. Turn each `timestampFields` value (epoch milliseconds) into a Timestamp. An edit with `changed` false writes nothing |
| `jobFormRequiredProgress`, `jobFormDefaultEndDay`, `jobDurationText` | the required-field count, messages and default end date in `CreateProjectView`, `CreateSmallWorksView`; "Project duration: …" in `EditProjectView` |
| `jobCreatedNotices`, `operativeCreatedNotices` | `NotificationService` ~701–757 (title, message, key, recipients). Pass `actorEmail` too. Pass each row to `notificationCreateDocument`. The row id is the one iOS already makes for a project, small works and an operative added by id |
| `editUserAccess` | `UserStore.canOpenEditProfile` (~2266), `canEditTargetUserPermissions` (~2276), `canManageThisOperative`, and the section conditions in `ManageUsersView` (~4012, ~4033). Pass `creatorUserId`, `organizationId` and, for someone who has not accepted, `invitation`. An admin no longer gets the line manager row or Deactivate on their own profile (rulebook §8; the security rules refuse it) |
| `invitePlaceholderUserCreateFields` | the `AppUser(...)` placeholder in `FirebaseBackend` ~7982–8036. Write `serverTimeFields` as server time; split pay after it as today |
| `inviteDetailsError`, `inviteEmailValid` | `AddUserView` ~1385–1395 and `isValidEmail` (~1702, and the copy in `ManageUsersView` ~2145) |
| `addUserLeaveDays`, `addUserDefaultLineManagers` | `parseAnnualLeaveDaysForInvite` (~1029) and the `.managerAddingOperative` start (~331) in `AddUserView` |
| `STAFF_TRADE_TYPES`, `staffTradeComplete` | `StaffTradeType` and `StaffTradeTypeFormSection.isValid` |
| `employmentEffectiveLabel` | `CanonicalBusinessEngine.swift` ~1903 may pass `now` as text instead of building `new Date(…)` |
| `wholesalerFields`, `canManageWholesalers` | pass the stored contacts as they are in Firestore to keep unknown fields. Replaces `FirebaseBackend.wholesalerPayload` (~10939) and the editor's save check in `WholesalersRevampViews` |

Two bugs to fix on the iPhone with this hand-off:
- Job start and end dates are saved at the phone's midnight. They must be the organisation's day (`jobCreateDocument` does it).
- `writeOperationsDocument` saves an edited wholesaler with `setData`, so one deleted on another device comes back. Use an update that fails when the document is missing, and show `EDIT_OF_MISSING_DOCUMENT_MESSAGE` (rulebook §1).

Edits while offline: `works.create`, `works.edit`, `wholesalers.save` and `wholesalers.delete` are now in `OFFLINE_ACTIONS` (online only, as today).

## New rulebook sections

- 1.128.0 — 2026-12-17

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
