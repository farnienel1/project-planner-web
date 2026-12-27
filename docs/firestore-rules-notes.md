# firestore.rules notes

Why `firestore.rules` is written the way it is. Rulebook 1.31.1 moved these notes out of the rules file: the deploy compile (`firebaserules.googleapis.com …:test`) began failing with HTTP 503 as the file grew past 180 KB, and comments were 31% of its bytes. The rules themselves are in `firestore.rules`; the rules they enforce are `docs/RULEBOOK.md` (§16 and the sections it names).

Each note sits under the rule it described, in file order, with the match path it was in. Where 1.31.1 merged, inlined or removed a function, the heading says so. Rulebook versions in the notes (1.10.0, 1.13.0 …) are when that rule was added.

When you add a rule, keep the explanation here (or in `docs/RULEBOOK.md`), not as a comment block in `firestore.rules`.

## Static type check (1.31.2)

The Firebase console and the deploy compile run a static type checker that is stricter than the emulator's evaluator. It infers types through function parameters, so passing a literal `null` (or a ternary with a `null` branch, such as `resource == null ? null : resource.data`) to a function that uses that parameter as a map, list, string, number or timestamp is an error, even when the function guards it with `prev == null ? …`. Branch on `resource == null` at the call site (or inside the function on the global `resource`) and never pass a literal `null`.

Check offline before publishing: start the Firestore emulator and `PUT` the file to `http://127.0.0.1:<port>/emulator/v1/projects/<any>:securityRules` with body `{"rules":{"files":[{"name":"firestore.rules","content":…}]}}`. The response lists the same type issues the console reports (as `WARNING`s; the emulator still loads the rules). An empty `{}` means the checker is clean. For `storage.rules`, `StorageRulesRuntime.loadRuleset` in firebase-tools (`lib/emulator/storage/rules/runtime.js`) returns the same issues as `warnings`.

## Expression budget (1.31.1)

Firestore evaluates at most 1,000 expressions per request. A request that reaches the limit is denied with "maximum of 1000 expressions", whatever the rule would have decided, so a denial can flip to allowed when unrelated rules get cheaper.

- **`&&` does not stop at a false left side that reads document data.** On the emulator, `resource.data.x == 'v' && f()` and `request.resource.data.x == 'v' && f()` evaluate `f()` even when the left side is false (rules are also checked against queries, where document values are unknown). A left side on literals, `request.auth` or a function call does stop. `cond ? f() : false` always stops. Gate an expensive branch with a ternary on a cheap condition that cannot error.
- **A gate must be necessary, not just likely.** `g ? X : false` is the same decision as `X` only when `X` cannot be true unless `g` is, and `g` never errors (use `.get(key, default)` and `is string`). Turning `A && B && C` into `A ? (B ? C : false) : false` is the same decision except under `!`, `==` or `!=`; check that the function's result is never negated or compared before converting it.
- **`users/{userId}` update** (1.31.1): one `userUpdateAllowed()` with three gated branches — self (`userUpdateIsSelf`: same uid, or the verified email on both the stored and the written document), operatives manager (`operativesManagerFlags` on the caller's own users document, a different person), admin (the caller's users document is admin-like or `members` lists them as admin; `userAdminUpdateAllowed`). Each branch checks a field only when it changed (`changed.hasAny(K) ? check : true`). For an admin, the self branch requires `selfManageTogglesUnchanged` (computed once per request, only when the stored document is an admin); for everyone else `selfPermissionsNotRaised` already refuses raising a toggle. `let` bindings are evaluated eagerly, so a value that only one branch needs is computed inside that branch, not as a `let` of the rule. The operatives-manager branch refuses privilege and identity keys first, added, changed or removed (`role`, `adminAccess`, `isSuperAdmin`, `manager`, `operatives`, `annualLeaveSelfBook`, `timesheetSelfSign`, `email`, `organizationId`, `formerUserIds`, `sameEmailUserIds`), then applies the 1.31.0 field list (which reads `changedKeys()`, so a new harmless field such as `phone` passes, as in 1.31.0).
- **One privilege reader (1.31.1, second review):** every rule that stops a privilege being gained reads a flag as on when it is on in either place (`privilegeFlag(d, key)`; `noPrivilegeFlags(d)` = none of the six privilege and self-manage flags and no admin / manager role), on the document being written and, where it compares, on the stored one. Rules that *grant* power keep their reader (`adminLikeUser`, `staffFlag`), so writing a flag in one place can never give more than the deny side allows. A denial costs more than an allow of the same expression on the emulator (the denied path evaluates more), so every branch that ends in a denial needs its own cheap gate; the users create rule gates its admin branch on `adminLikeUser(callerHomeData())` or `members` admin, and its self-create branches on `request.auth.uid == userId`.
- **Helpers added in 1.31.1:** `operativeTarget` is `managerMayManageOperative`'s test that the target is an operative; `plainOperative(d)` is `isOperativeProfile(d) && !raisesPrivileges(d)` with both self-manage toggles off, each flag read once the way `staffFlag` reads it; `selfManageFlagsEqual` is the toggle comparison of `selfManageTogglesUnchanged`. `flagOn` was removed (its callers test the key inline).
- **`materials` update** (1.31.1): `materialUpdateAllowed()` gates the Send status write on its key list, the owner edit on the stored `addedByUserId` being the caller, and the legacy claim on the write changing only `addedByUserId` to the caller.
- **Invite accept needs the emailed invitation (1.31.1, F5):** the placeholder copy in `selfCreateJoinsCompany` requires `inviteBeingAccepted` on the new document's `invitationId` (the secret invitation for that email and organisation, unused, `isUsed` true in the same batch via `getAfter`). Every later step (`isOwnEmailClaimWrite` take-over, the users update and delete by email of a pending placeholder, the placeholder's tax ids, `inviteeCopiesOwnInvitedPay`) requires `callerAcceptedPlaceholder(id, org)`: the caller's own users document lists the placeholder in `formerUserIds` and is in the placeholder's organisation (only the proven create writes that list there). The invitee's own mark-used update passes only with `invitationAcceptWrittenWith` (the account or the membership written with that invitation's id). Three cheap gates keep the refusals logical: the invitation update by its addressee changing only `isUsed` / `usedAt` is judged on the proof alone; a claim of the caller's own email to the caller is judged on `isOwnEmailClaimWrite`, platform owner or admin; the organisation root update is judged only for a caller tied to it (`orgRootCallerTied`: a users document, the creator, a `members` entry, or a membership the write creates); invitation create, delete, list and administrator updates only for a caller with a users document or listed as admin (`invitationCallerKnown`); and an operatives manager's email-claim delete is gated on their flags.
- **`operatives` row create / update (1.31.1, S4):** the account-link gate (`rosterRowLinkChanged`) comes first; an operatives manager's link target is checked with the lean `rosterRowLinkTargetOk` (the target users document is in this organisation, not the caller, and `manageableOperative`), and on create the membership test is `isPlatformOwner() || isOrgManagerOrAdmin(org)` alone (it implies `canAccessOrganization`; both read the billing state), so a create by an operatives manager stays within the budget. The pay / email test is one gated check.
- **Fourth review (1.31.1):** the users create rule's alternatives are named functions joined by ternaries (`userCreateSelfJoin`, `userCreateByAdmin`, `userCreateBootstrap`), so an allowed accept stops evaluating at its branch; `noMorePrivilegeThan` reads each flag with `in [true, 1]` instead of `privilegeFlag` (same decision, fewer expressions). Invitations: an operatives manager (operatives flags, not admin-like, not listed as admin) is judged only on `invitationOpsManagerWrite`; everyone else on `invitationAdmin`. A membership carrying `invitationId` on create by its owner is judged only on `membershipFromInvitation`.
- **Typed privilege values (1.31.1, fifth review):** `privilegeCreateTyped` (creates) and `privilegeWriteTyped` (updates; only when a privilege key, `permissions` or `role` is affected) refuse a written non-bool flag or an unknown role; untouched stored values pass (`privilegeKeysTyped` compares the set of written values with the stored ones plus `true`, `false`, `null`). `membersValuesTyped` does the same for `members`. On a users update the check runs only after the self or operatives-manager branch has passed, so a refusal stays logical and an admin's type change keeps its budget; the self branch's admin and Super Admin checks refuse any value but `false` / null. The invite-accept copy (`selfCreateCopiesPlaceholder`) compares with the placeholder through one diff (no changed or added privilege, role, line-manager or pay key) instead of `noMorePrivilegeThan`, which is gone. `payStaysPrivate` reads the private-pay switch first. (A fast path in `orgIdsMatch` / `userDocOrganizationMatches` was tried and removed: it raised the leave-decision guardrail counts.)
- **Tests:** `tests/rulesAssert.ts` `assertLogicalDeny` fails a test whose denial came from the limit; `RULES_STRICT_BUDGET=1 npm run test:rules` makes every suite's `assertFails` strict. In 1.31.1, 49 of the 203 firestore tests (74 at the third review's head `42c69a91`) still contain at least one budget denial (108 on 1.31.0: bookings, invitations, self-create, leave, timesheets, notifications and more); they are a follow-up.
- **Measuring:** pad the `allow` with N copies of a cheap comparison (a balanced `&&` tree; a flat chain of about 600 terms is refused at compile time as "Expression is too complex to evaluate safely") and find the largest N that still evaluates; each copy is about 7 expressions.

## After publishing: check what is really live (6 Nov)

The console's "unknown error" and the CLI's 409 / 503 are not proof that a publish failed. On 6 Nov the console said "Error saving rules – An unknown error occurred", but Google had already saved the ruleset (`ce5ba57d…`, 12:11:56) and pointed the `cloud.firestore` release at it (12:12:05). Earlier "failed" attempts may also have gone live. After every publish, whatever the console says:

1. `GET https://firebaserules.googleapis.com/v1/projects/project-planner-f986c/releases/cloud.firestore` and note `rulesetName` and `updateTime`. The owner can do this on the API Explorer page `projects.releases/get`; a session can do it with a one-hour OAuth token (scope `https://www.googleapis.com/auth/firebase`) saved as a network secret for `firebaserules.googleapis.com`.
2. `GET …/v1/{rulesetName}` and compare `source.files[0].content` with `firestore.rules` on `main`, byte for byte.
3. If they differ and a newer uploaded ruleset matches `main` (`GET …/v1/projects/project-planner-f986c/rulesets`), point the release at it with `PATCH …/releases/cloud.firestore` and body `{"release":{"name":"projects/project-planner-f986c/releases/cloud.firestore","rulesetName":"<that ruleset>"}}`. This does not compile again. Note the previous `rulesetName` first, so the change can be rolled back.
4. Do not press Publish again just because of the error message. Every press uploads another copy.

## Compile cost (1.31.3)

Google's rules compiler gave up on 1.31.0–1.31.2 (CLI `firebaserules …:test` 503, console "unknown error"). Its cost tracks the fully inlined size of every allow condition and every function body (the type checker re-resolves a function body at each call site), not the file size. Tools, measurements and method: `docs/rules-cost/README.md` and `scripts/rules-cost/`. Before asking the owner to publish a rules change:

1. `python3 -c "import sys;sys.path.insert(0,'scripts/rules-cost');import metric;print(metric.total2('firestore.rules')[2])"` must stay clearly below live 1.30.2's 525,898 (1.31.3: 431,665).
2. The emulator type check (`scripts/rules-cost/ctime.py`, PUT `:securityRules`) must report 0 errors.
3. `RULES_STRICT_BUDGET=1 npm run test:rules` must list no new 1,000-expression refusals. A change that cuts compile cost can raise the per-request count: 1.31.3 dropped a merge of the job-manager checks because it added 19.

1.31.3 changes (no allow/deny change; suites 220/220):
- bookings, managerSiteBookings and subcontractorBookings: create, update and delete are one allow per collection that calls `bookingWriteAllowed(collection, request.method)` once; `bookingWriteAllowed` checks the manager's job twice instead of three times.
- `jobListsCaller` builds its pattern once; `canAccessOrganization`, `isOrgCreatorViaParentGet`, `userDocOrganizationMatches`, `userOrgIdMatchesPath`, `callerHomeData` and `isOrganizationAdminAnyBilling` (now `homeIsActiveAdminOf`) read each document path once.
- 79 helpers that had no `let` and one or two callers were written out inside their callers (`scripts/rules-cost/inline.py`). Their names no longer exist in `firestore.rules`; the notes below keep their headings. Where each went:

| Helper (1.31.2) | Now written out inside |
|---|---|
| `actorUserIdValid` | allow create in `/notifications/{notificationId}`, allow update in `/notifications/{notificationId}` |
| `belongsToOrganization` | allow read in `/materialSendRecords/{recordId}`, `canAccessOrganization` |
| `canChangePayOfSubject` | allow create in `/payProfiles/{subjectId}`, allow update in `/payProfiles/{subjectId}` |
| `canClaimLegacyOwnMaterial` | `materialUpdateAllowed` |
| `canCreateOwnMaterial` | allow create in `/materials/{materialId}` |
| `canDeleteOwnMaterial` | allow delete in `/materials/{materialId}` |
| `canDeleteTimesheetSettings` | allow delete in `/settings/{settingId}` |
| `canManagerUpdateOperativeProfile` | `userUpdateAllowed` |
| `canReadTimesheetSettings` | allow read in `/settings/{settingId}` |
| `canReadUserDocument` | allow get in `/users/{userId}`, allow list in `/users/{userId}` |
| `canUpdateOwnMaterial` | `materialUpdateAllowed` |
| `canViewPayOf` | allow get in `/payProfiles/{subjectId}` |
| `canViewPayOfRow` | `canViewPayOfAsMember` |
| `canWriteMaterialSendRecord` | allow create in `/materialSendRecords/{recordId}`, `isStaffMaterialStatusWrite` |
| `canWriteTimesheetSettings` | allow create,update in `/settings/{settingId}` |
| `defaultOnPermissionsOff` | `selfPermissionsNotRaised` |
| `deletionUnchanged` | allow update in `/organizations/{organizationId}`, `orgRootRemovesOneOperativeMember` |
| `hbCaller` | `hbCallerIsOperative` |
| `hbCanDecideBeforeAndAfter` | allow update in `/holidayBookings/{bookingId}` |
| `hbDatesUnchanged` | `hbOwnerEditAllowed` |
| `hbDecisionUnchanged` | `hbOwnerEditAllowed` |
| `hbIsStaffManager` | allow create in `/holidayBookings/{bookingId}` |
| `hbOwnerUpdateAllowed` | allow update in `/holidayBookings/{bookingId}` |
| `idListOrMissing` | `selfCreateAliasesWithin` |
| `invitationAdmin` | `canAdministerInvitation` |
| `invitationOperativesManager` | `canAdministerInvitation` |
| `invitedPayCopyFields` | `copiesInvitedPay` |
| `inviteeOfPlaceholder` | allow delete in `/private/{privateDocId}`, allow read in `/private/{privateDocId}` |
| `isMemberWritableSettingsDoc` | allow create,update in `/settings/{settingId}`, allow delete in `/settings/{settingId}` |
| `isOnlyClaimingLegacyOwnMaterial` | `materialUpdateAllowed` |
| `isOrgAdminViaMembersMapAnyBilling` | `hbIsAdmin`, `isOrgAdminViaMembersMap` |
| `isOrgBootstrapAdminProfileCreate` | allow create in `/users/{userId}` |
| `isOrgMemberViaParentGet` | allow read in `/materialSendRecords/{recordId}`, `canAccessOrganization`, `selfCreateJoinsCompany` |
| `isOrgNonOperativeMember` | allow create in `/materialSendRecords/{recordId}`, `isStaffMaterialStatusWrite` |
| `isOwnEmailClaimWrite` | allow create,update in `/userEmails/{emailKey}` |
| `isOwnNotification` | allow read in `/notifications/{notificationId}`, allow update in `/notifications/{notificationId}` |
| `isOwnTimesheetSettings` | allow read in `/settings/{settingId}`, `timesheetCallerIsSubject` |
| `isTimesheetReviewer` | allow read in `/settings/{settingId}` |
| `isVariationSettingsDoc` | allow read in `/settings/{settingId}` |
| `legacyMaterialAddedByMatchesCurrentUser` | allow delete in `/materials/{materialId}`, `materialUpdateAllowed` |
| `lockedPermissionFalseMap` | `selfPermissionsNotRaised` |
| `lockedPermissionsOn` | `selfPermissionsNotRaised` |
| `managerCanCreateOperativeUser` | allow create in `/users/{userId}` |
| `managerMayRecordRateRow` | `canWriteRateRow` |
| `materialManagerLikeUser` | `callerOrgRoleAnyBilling` |
| `membershipSelfWriteAllowed` | allow create,update in `/orgMemberships/{membershipOrgId}` |
| `operativeProfileStampOnly` | allow create,update in `/operativeProfiles/{userId}` |
| `operativeRowBaseAllowed` | allow create,update in `/operatives/{operativeId}` |
| `operativeRowGuardedWrite` | allow create,update in `/operatives/{operativeId}` |
| `operativeRowIsCaller` | allow create,update in `/operatives/{operativeId}` |
| `operativeTarget` | `manageableOperative` |
| `operativesManagerFlags` | `managerMayManageOperative`, `userUpdateAllowed` |
| `operativesManagerForOtherRow` | allow create,update in `/operatives/{operativeId}` |
| `orgRootCallerIsSuperAdmin` | allow update in `/organizations/{organizationId}`, `orgRootSuperAdminRestore` |
| `orgScheduledForErasure` | allow update in `/organizations/{organizationId}`, `orgRootSuperAdminRestore` |
| `organizationExists` | allow create in `/users/{userId}`, `userUpdateAllowed` |
| `overtimeTextFieldValid` | `overtimeLineManagerBookingUpdate` |
| `payProfileKeysValid` | allow create in `/payProfiles/{subjectId}`, allow update in `/payProfiles/{subjectId}` |
| `payeClaimCommonValid` | `expenseItemValid`, `priceWorkItemValid` |
| `permissionValue` | `staffFlag` |
| `privilegeWriteTypedChanged` | `privilegeWriteTyped` |
| `rosterRowEmailChanged` | allow create,update in `/managers/{managerId}`, allow create,update in `/operatives/{operativeId}` |
| `rosterRowLinksManageable` | allow create,update in `/operatives/{operativeId}` |
| `rosterRowPayKeysChanged` | allow create,update in `/managers/{managerId}`, allow create,update in `/operatives/{operativeId}` |
| `selfCreateSelfManageOff` | allow create in `/users/{userId}`, `selfCreateJoinsCompany` |
| `selfKeepsStoredFlags` | `selfUpdateKeepsManagedFields` |
| `selfSuperAdminKept` | `userUpdateAllowed` |
| `timesheetManagerFieldsUnchanged` | allow create,update in `/settings/{settingId}` |
| `timesheetOwnerLeavesList` | `timesheetOwnerReviewFieldsUnchanged` |
| `timesheetSelfSignsUid` | `timesheetSelfSignedOwnerWrite` |
| `timesheetStoredManagerSigned` | `timesheetOwnerReviewFieldsUnchanged` |
| `timesheetSubjectIsCaller` | allow delete in `/settings/{settingId}`, `timesheetCallerIsSubject` |
| `userAdminUpdateAllowed` | `userUpdateAllowed` |
| `userCreateBootstrap` | allow create in `/users/{userId}` |
| `userCreateByAdmin` | allow create in `/users/{userId}` |
| `userCreateSelfJoin` | allow create in `/users/{userId}` |
| `userSelfUnmasksSuperAdmin` | `userUpdateAllowed` |
| `userSelfUpdateKeepsPrivileges` | `userUpdateAllowed` |
| `userUpdateKeepsOrganization` | `userUpdateAllowed` |

### 1.32.2 — second cut (6 Nov)

Google refused to publish 1.32.1 (static cost 429,072; console "unknown error", CLI 409 then 503) although 1.31.3 (431,665) had published, so the margin was gone. 1.32.2 cuts the static cost to **383,790** (−10.6%; 1.30.2 live 525,898) with no allow/deny change. CI now fails above **395,000** (`scripts/check-rules-budget.mjs`, `firestoreRulesMaxCompileCost` in `scripts/rules-budget.json`) and on any type-check error (`scripts/check-rules-typecheck.mjs`, job `rules-typecheck` in `web-ci.yml`).

`let` bindings are lazy for errors (1.32.3: but not for the expression budget, see below) (checked on the emulator: an unused `let x = request.auth.uid` does not fail an unauthenticated request, and a `let` is evaluated only where it is used), so moving a pure expression into a `let` never changes a result. What changed:

- **Repeated document paths** inside one function are one `let hpN = /databases/…;` (`hoist`: 16 functions, e.g. `selfCreateJoinsCompany`, `callerManagesJobAt`, `hbIsAdmin`, `materialUpdateAllowed`). A path that uses one of the function's own `let`s is left alone; `callerListedRole` and `isManagerWithOperativesAccess` were rewritten the same way by hand.
- **`userDocOrganizationMatches`** computes the `orgIdsMatch` test once (`let w = v is path ? v[4] : v`, `let m = …` with `o` = `organizationId.lower()`), instead of calling `orgIdsMatch` in both the string and the path branch. `orgIdsMatch` stays for its other callers.
- **`canAccessOrganization`** reads the caller's users document once (`let home`) and calls `userDocOrganizationMatches(home, …)` directly (it was `userOrgIdMatchesPath`, whose `request.auth != null` is already checked there), and tests the organisation's `members` entry and `creatorUserId` under one `exists(orgPath)`: `(E && M) || (E && C)` = `E && (M || C)` (E is `exists`, which never errors).
- **`membersMapAdminAnyBilling`** is gone: `orgAdminEither` (its only caller) does the members-map test itself, sharing `let home` with `homeIsActiveAdminOf` and checking `request.auth != null` once.
- **`callerOrgRoleAnyBilling`**: the second `adminLikeUser(home)` (in the manager test) is removed; it is only reached when the first one was false.
- **`adminLikeUser`**: `'k' in d && truthyBool(d.k)` is `truthyBool(d.get('k', false))` and `'role' in d && d.role == 'admin'` is `d.get('role', '') == 'admin'` (same value for a missing key, same error for a non-map).
- **Allows with the same condition** are one allow: clients, tasks and subcontractors `allow read, create, update: if canAccessOrganization(organizationId);` (siteAudits too until 1.183.0).
- **Write allows that all start with `canAccessOrganization(organizationId) &&`** are one allow with a `request.method` ternary, as the booking allows in 1.31.3: holidayBookings (create / update / delete), settings (create, update / delete), notifications (create / update), overtimeRequests (create / update). Reads are never merged with a method test (list queries are checked against the query).

Checked: suites 223/223 (as 1.32.1); `RULES_STRICT_BUDGET=1` the same 43 limit refusals as 1.32.1, none new; emulator type check 0 issues; in-process compile (emulator 1.22.0, min of 7) 1.66 s against 1.79 s for 1.32.1.

### 1.32.3 — third cut (6 Nov)

The 1.33 rules changes (overtime Return flow, line managers approving under every id, booking deletes via overtime, line-manager booking reads; about +5,000 together) did not fit under the 395,000 gate on top of 1.32.2. 1.32.3 cuts the static cost from 383,790 to **367,346** (−16,444, −4.3%) and `firestore.rules` from 142,995 to 142,906 bytes, with no allow/deny change.

**Correction to 1.32.2: `let` bindings and function arguments are evaluated eagerly for the 1,000-expression budget.** Checked on the emulator (1.22.0): a function with two unused `let`s of about 450 expressions each is refused by the limit, and so is a call that passes the same two expressions as unused arguments, while one used `let` of the same size is allowed. An error inside a `let` or an argument is kept as a value and only matters where it is used (an unused `let x = get(<missing doc>).data.a` does not deny), so moving an expression into a `let` never changes a result, but it is not free: the `let` is evaluated whenever the function runs. A trial for 1.32.3 that moved helpers' `let`s into their callers failed three suites with new limit refusals (the Super Admin's admin-to-manager change) and was dropped. Only these are budget-neutral: writing out a helper that has **no** `let` where each parameter is an identifier, a literal, or used once (what `scripts/rules-cost/inline.py` does), and merging allows.

What changed:

- **Invitations**: `allow list, delete`, `allow create` and `allow update` are one `allow list, create, update, delete` with `request.method` tests, so `canAdministerInvitation` and `invitationCallerKnown` appear once. Per method it is the same condition: for `update` the invitee's accept test comes first as before (`request.method == 'update' && …`, which short-circuits for the other methods); then `invitationCallerKnown() && (request.method != 'update' || invitationUpdateKeepsIdentity())` as the ternary's test (for `list`, `create` and `delete` this is `invitationCallerKnown()`), and `canAdministerInvitation() && (create ? privilegeCreateTyped(…) : (update ? privilegeWriteTyped(…) : true))`. `A ? B : false` and `A && B` deny the same requests (an error in `A` denies either way). `allow get: if true` is untouched (reads are not merged with a method test).
- Nine helpers without a `let` are written out where they were called (`inline.py`'s rules: free variables checked, parameters only substituted when they are an identifier or literal or used once). Their names no longer exist in `firestore.rules`; the headings below keep them.

| Helper (1.32.2) | Now written out inside |
|---|---|
| `canAdministerInvitation` | allow list, create, update, delete in `/invitations/{invitationId}` |
| `invitationCallerKnown` | the same allow |
| `legacyMemberRead` | `jobGetAllowed`, `jobListAllowed`, `jobDocReadable` |
| `isOrganizationAdminAnyBilling` | `isOrganizationAdmin`, `hbIsAdmin`, allow update in `/organizations/{organizationId}` |
| `hbRequesterUid` | `hbRequesterExists`, `hbRequester`, `hbIsOwner` |
| `isTimesheetSettingsDoc` | allow read and allow create, update, delete in `/settings/{settingId}` |
| `canChangePayOf` | allow create and allow update in `/payProfiles/{subjectId}`; allow create, update and allow delete in `/operativeProfiles/{userId}` |
| `hbCallerSelfBooks` | `hbOwnerShapeAllowed`, `hbOwnerEditAllowed`, allow create, update, delete in `/holidayBookings/{bookingId}` |
| `rosterRowAdmin` | allow create, update in `/operatives/{operativeId}` and in `/managers/{managerId}` |

Checked: suites 223/223 (each run on a fresh emulator; `tests/firestore.rules.test.ts` does not clear data between runs, so a reused emulator gives false failures); `RULES_STRICT_BUDGET=1` the same 43 limit refusals as 1.32.2 (same test names), none new; emulator type check 0 issues.

### 1.32.4 claims (6 Nov)

The caller's own role and company facts come from the Auth custom claim `pp` (design: `docs/rules-claims-design.md`; rule: `lib/canonical/authClaims.ts` `authClaimsForPerson`; set by `functions/authClaims.js`). Static cost 367,346 → **234,347** (−36%); `firestore.rules` 142,906 → 137,867 bytes; inlined document lookups (`metric.py` `inlined_gets`) 2,862 → 1,364; lookup call sites in the source 179 → 148; in-process compile (emulator 1.22.0, `Compile.java`, min of 7) 1.29 s → 1.07 s. CI budgets lowered to 245,000 and 140,288 bytes (`scripts/rules-budget.json`).

New helpers (no `let`, no lookup): `callerOrg(org)` = `request.auth.token.get('pp', {}).get('o', {}).get(org.lower(), ['', ''])` (role, listed role, flags), `callerHomeFlags()` = `pp.u`, `callerHomeOrgRaw()` = `pp.r`, else `pp.h` (the value `orgIdsMatch` used to read from the users document). Missing claims give the defaults, so every role-decided test is false (refused), never an error that a later `||` could pass.

Helpers whose bodies now read the claims (names kept for the 1.33 call sites): `canAccessOrganization` (`c` + billing + platform owner), `callerOrgRoleAnyBilling` (`[0]`), `callerOrgRole` (unchanged: billing, then the claim), `callerListedRole` (`[1]`), `orgAdminEither` (`E` + billing), `isOrganizationAdmin` (`H` + billing), `userOrgIdMatchesPath` (`h`), `callerHomeIsOperative` / `hbCallerIsOperative` (`o` and not `a`), `callerIsSuperAdminOf` (`S`), `callerJobToggle` (`P` / `W`), `hbIsAdmin` (`E`), `anchoredInCallerCompany` (`pp.h`, `i`; the organisation's `members` / creator lookup stays), `overtimeCallerIsStaffHere`, `orgRootOperativesManagerRemovesMember` / `operativesManagerRemovesOrphanBooking` (`q` + `h`), `adminDeletesUser`, `userUpdateCallerAdmin`, the users create / update / delete gates (`a`, `x`, `k`), the invitations gate (`x`, `i`, `a`), the organisation update (`H`, `s`), `isStaffMaterialStatusWrite` and `materialSendRecords` (`p`, `c`, `x`), `managerMayRecordOperativeRow`, and the annual-leave self-book tests (`B`). Removed: `callerMembershipDeactivated`, `callerHomeInactiveIn`, `homeIsActiveAdminOf`.

Lookups kept on purpose:
- **Claims cannot exist yet:** `selfCreateJoinsCompany` (the `members` entry is read from the organisation it already gets), users create paths 1 and 3, `orgRootCallerTied`, `orgRootInviteJoin`, `membershipFromInvitation`, the membership self-write `role` check (now the `members` entry read inline), `isOrgCreatorViaParentGet` there, `inviteeCopiesOwnInvitedPay`, `callerAcceptedPlaceholder`, and the organisation `get` (`userDocOrganizationMatches(callerHomeData(), …)`: an invitee reads the organisation right after the accept batch, before the function has run).
- **Identity, not role:** `callerOwnsBookingId`, `timesheetIdIsCallerAlias`, `claimReviewSubjectIsCaller`, `timesheetReviewerOfOthers` (former ids), material `addedBy` names.
- **Other documents:** `orgBillingOpen` (billing, deletion), job managers (`jobListsCaller`), line managers, subjects, placeholders, `orgCreatorIs` for other people and `orgSelfManageFlag` for a timesheet subject.
- **Emulator crash workaround: `isManagerWithOperativesAccess` and `managerMayManageOperative` keep their 1.32.3 bodies** (they read the caller's users document). With claim-only bodies the Firestore emulator (1.22.0) crashed inside the rules engine on some operatives-manager writes (`IllegalStateException: ternary operator predicate is always boolean` in `StackMachine.evaluateTernary`, from `AsyncTwoPhaseRulesAuthorizer`; the write never answers and the document stays locked, so every later write to it times out with "Transaction lock timeout"). Reduced: a ternary (or `&&` chain) whose test reads no document, whose branch calls a function with `let`s over a document fetched with `get()` (`manageableOperative(get(…).data)`), e.g. the `userEmails` delete and `users/{uid}/private/taxIds` delete by an operatives manager. It depends on what was evaluated earlier in the same emulator, so a single test can pass alone and crash in its suite. Keeping a document read in those tests (as 1.32.3 did) avoids it; every suite runs without it now (0 occurrences in the emulator log). Whether Google's production engine shares the bug is unknown: check after publishing that operatives-manager writes (operative profile edit, pay, delete) still answer.
- An attempt to merge `callerManagesJob` and `callerManagesJobIn` (−8,300 cost) was dropped: it triggered the same crash on booking deletes.

Not done, and why the cost is above the 180,000 the brief aimed for: `orgBillingOpen` (≈32,000 with its 207 inlined copies) and the job-manager lookups (`jobListsCaller` and its callers, ≈33,000) are other documents' data, which the brief says to leave. Moving billing and deletion state into the claims would remove most of the first (with up to an hour's delay when a subscription lapses or is paid); that is an owner decision.

Tests: every signed-in context in the three suites is built with the claims of the data the test seeded (`tests/authClaimsContext.ts`, read over the emulator's REST API with rules off); where a test changes the caller's own role or company mid-test it takes a fresh context, as the app does after the marker (1.28.0 self-book, 1.11.0 invite accept, 1.12.0 H4 founder). New: claims missing, another company's claims, deactivated, the stale-token window, the marker's access, a malformed `pp`. Suites 183 + 26 + 16 = 225/225 (each on a fresh emulator); `RULES_STRICT_BUDGET=1`: 20 tests with a limit refusal, all among 1.32.3's 43, none new; emulator type check 0 issues.
### 1.33.0 — the 1.33 rules (6 Nov)

Merged onto 1.32.4 (custom claims). Static compile cost **232,589** (1.32.4: 234,347; −1,758; before the claims, on 1.32.3, the same 1.33 changes measured 365,019 against 367,346), 141,866 bytes (1.32.4: 137,867; `firestoreRulesMaxBytes` raised from 140,288 to 144,384 with that reason; the compile-cost budget stays 245,000). Additions and what each costs on top of 1.32.4 (ablation with `metric.total2`, removing only that piece from the 1.33.0 file):

| Change | Cost |
|---|---:|
| Staff read every job and booking (`jobGetAllowed`, `jobListAllowed`, `bookingReadAllowed`; `jobDocReadable` removed) | about −7,000 (saving) |
| Claim items and reviews readable by the line manager of `personUserId` (3 reads) | +950 |
| Line manager's row path (`callerLineManagesUserOrRow`, `callerLineManagesRowPerson`, `rowPersonLineManaged`) on the booking update and the Return tombstone | +1,580 |
| Line manager locked on users (Operatives-manager branch) | +650 |
| Claim review `personUserId` alias test, invitation lock, `worksListPicks`, Return keys, review decisions, catalogue admins only | small (under +500 together) |
| Delete on Return (booking delete trusts the same-batch tombstone; the tombstone holds the request test) | +100 |

Design notes (each was measured on the emulator, 1.22.0):

- **Document lookups are counted per call.** A `get` and an `exists` of the same document count as two of the 10 lookups a single-document write may make (probe: 6 documents with `exists` + `get` each are refused; 10 plain `get`s pass, 11 are refused). A job manager's write on a booking filed under an `operatives` row whose email names an account used 11 lookups when the line manager's row path ran first, and the line manager's own write used 11 when `canWriteBooking` ran first. Two changes fit both under 10: (1) the line manager's overtime write is its **own `allow update`** in `bookings` (the expression budget is per allow statement; the lookup budget is per write), and the row path is taken only when `users/{personId}` does not exist; (2) `callerManagesJobIn` reads the job under its stored id with one `get` (no `exists` first); the other spellings keep `exists`. A get-only lookup in every spelling (tried) added 1,000-expression refusals to denied booking writes, so only the first spelling changed.
- **`rowPersonLineManaged`** reads the person's users document once (`let u = get(...)`) and tests the caller against `assignedManagerUserIds` (else the legacy single id) before `homeOrgIs`, under a ternary, so a manager who is not the line manager stops after the list test. It does not repeat `callerHomeIsOperative`: the overtime write also requires `overtimeCallerIsStaffHere`.
- **Delete on Return**: the booking delete does not repeat the request test. It allows a delete whose tombstone is new in this batch (`!exists` before, `existsAfter` after), names a request, and was written by the caller; the tombstone's create rule (which cannot be bypassed) holds the request test (`overtimeReturnDeletes`: `getAfter` the request is `approved`, `decidedBy` the caller, lists the booking in `deletedBookingIds`) and the person test (line manager under any id, or an admin). Only `bookings` (never manager site bookings).
- **Claim reads** share one `canAccessOrganization` (`overtimeViewerOf` is `overtimeViewer` without it).
- **New document lookups** (all of other documents, none of the caller's role or company): `operatives/{personId}`, `userEmails/{email}` and `users/{uid}` in the row path; `getAfter(overtimeRequests/{id})` and `existsAfter` / `getAfter(deletedBookings/{bookingId})` for delete on Return; `users/{personUserId}` in the claim review alias test. Every role test calls a 1.32.4 claims helper (`callerOrgRole`, `isOrgAdminOrOwner`, `overtimeCallerIsStaffHere`, `canAccessOrganization`, `callerHomeIsOperative` inside `callerLineManagesUser`); the 1.33 rules add no `callerHomeData()` read (the remaining ones are 1.32.4's, kept on purpose).
- **Kept for phase 2** (after `minimumIosBuild` is raised): the decider may still write `pending` (1.32 partial approval) and the line manager may still write `status` → `Cancelled`.

Checked (merged with 1.32.4): suites 238/238 (187 + 32 + 19, each on a fresh emulator on a private port; every 1.33 test context carries claims through `tests/authClaimsContext.ts`); `RULES_STRICT_BUDGET=1`: 9 tests with a limit refusal against 20 on 1.32.4, none new (11 gone with the read changes); emulator type check 0 issues; no `IllegalStateException` in any emulator log. All three rules suites take the emulator port from `RULES_PORT` (default 8080), as 1.32.4's firestore suite already did.

### 1.33.0 review fix — Return under any id (6 Nov)

A line manager's Return failed whole when one line's booking was filed under another of the person's ids (an old invite placeholder id, whose users document is deleted on accept, or a same-email account that does not list the line manager): the line-manager path resolves the person only through `users/{bookingPersonId}` or an `operatives` row. Fix: `overtimeReturnWrites` puts `overtimeReturnRequestId` (the request id) on every booking change. When a booking update writes that field, `overtimeLineManagerBookingUpdate` (same allow, same field list plus that key) takes `overtimeReturnFor` instead of the plain person test: `getAfter(overtimeRequests/{id})` is `approved`, `decidedBy` the caller, lists the booking in `appliedBookingIds`, and `overtimeReturnPersonOk` — the caller line-manages the request's `userId` U (`callerLineManagesUser`) and the booking's person id is U, in `users/{U}.formerUserIds` / `sameEmailUserIds`, or an `operatives` row whose account the caller line-manages (`callerLineManagesRowPerson`). The Return tombstone uses the same test with `deletedBookingIds` (admins: the request test only); `overtimeReturnDeletes` is replaced. The ternary tests read documents (`callerLineManagesUser`) before the branch, and no `get().data` is passed into a function with `let`s (the emulator crash pattern above). Writes without the field (iOS 1.32, web 1.32.4) take the unchanged path.

Not done: checking that `deletedBookingIds` / `appliedBookingIds` hold only the request's own lines — `lines` is a list of maps and the rules cannot search it. The person test bounds a decider to one person they line-manage, whose bookings they could already change.

Also: a line manager may add `personUserId` to a claim review stored without it (`claimReviewWriteValid` `added`; the line-manager branch then checks it is the person whose ids include the item's); an admin's update never adds it.

Measured: static cost 232,589 → 237,518 (+4,929); 141,866 → 142,948 bytes (budget 144,384 unchanged); suites 243/243 (187 + 36 + 20, fresh emulator, private port); `RULES_STRICT_BUDGET=1` the same 9 limit refusals (all in the firestore suite), none new; type check 0 issues; no `IllegalStateException`.

### 1.33.1 notifications crash (10 Nov)

**Symptom (live 1.33.0 rules):** a notification create whose `createdAt` is a server timestamp — the shape both apps write (`notificationCreateFields` with `serverTimestamp()` / `FieldValue.serverTimestamp()`, rulebook 1.16.0) — never answered — and so did a notification **update** written as a merge-set or full set (`setDoc(…, { merge: true })` / `setDoc`) carrying a server timestamp, which the rules see as an update. On the emulator (1.22.0) the rules engine throws `IllegalStateException: ternary operator predicate is always boolean` (`StackMachine.evaluateTernary` from `evaluateShortCircuit`); the client gets UNKNOWN, then ABORTED ("Transaction lock timeout") on every retry, and every later write on that client's stream waits behind it — on iOS "Pending sync" for ever. Production Rules metrics showed 21 errors. The same write with a client `Timestamp` (or no `createdAt`) answers.

**Trigger, as measured** (not explained: an engine bug, the same family as the 1.32.4 claims crash above): a write that carries a server-timestamp transform, judged by an allow whose `request.method` ternary (or another ternary whose test reads no document) has a branch that evaluates helpers over `request.resource.data` or a fetched document (`notificationRecipientIsMember`, with `let`s and `get()`; `privilegeCreateTyped`, with a `let` and `toSet()`). It depends on the whole expression: a small rules file with the same shapes does not crash, and holidayBookings, settings, overtimeRequests and the three booking collections, which keep their 1.31.3 / 1.32.2 method ternaries, answered in every test. Two allows crashed:

| Allow | Crash | Fix in 1.33.1 |
|---|---|---|
| `notifications` `allow create, update` (merged in 1.32.2) | every create with a server-timestamp `createdAt` (both apps, every notice), and a merge-set / full-set update carrying a server timestamp | split into `allow create` and `allow update`, each with the same condition as its branch of the merged allow |
| `invitations` `allow list, create, update, delete` (merged in 1.32.3) | a create with a server-timestamp field (no app writes one today: web and iOS store a client `Timestamp` as `createdAt`) | `(request.method != 'create' \|\| privilegeCreateTyped(…))` is the first `&&` term, before the ternary; the update branch keeps `privilegeWriteTyped`. Same decision for every method. Moving the check to the front *inside* the ternary branch still crashed. |

**Do not merge the notifications create and update allows again, and do not put a check over `request.resource.data` inside a `request.method` ternary's branch** to save compile cost, unless `tests/methodTernary.rules.test.ts` passes with `FIRESTORE_EMULATOR_LOG` set and the log has no `IllegalStateException`. That suite writes, with server timestamps and the apps' shapes (`notificationCreateFields` for inbox rows; iOS-style `updatedFrom: 'ios'` metadata and `Timestamp` dates), to every allow that serves more than one method (notifications also as merge-set and full-set updates), then sweeps a create and an update on every organisation collection and the people documents (users self / admin update, admin placeholder create, membership merge) as the Super Admin, a manager and an operative, and fails on any write that hangs or errors instead of answering. Each write uses a fresh client, because one crashed write blocks the rest of that client's writes. Run it after any merge of allows.

**Paying for the split:** the second `canAccessOrganization` costs +225. `orgBillingOpen` (about 212 inlined copies) now reads `b.accessClosesAt` directly once `b.get('accessClosesAt', null) is timestamp` holds (same value; no `let`, which would be evaluated eagerly for the expression budget).

Measured: static cost (`metric.total2`) 237,518 → **236,475** (−1,043); `firestore.rules` 142,948 → 142,916 bytes (budget 144,384); emulator type check (`ctime.py`) 0 issues, in-process load median 1.36 s against 1.76 s for 1.33.0 on the same emulator run; suites 254/254 (187 + 36 + 20 + 11, each on a fresh emulator; 0 `IllegalStateException` in every log); `RULES_STRICT_BUDGET=1` the same limit refusals as 1.33.0 — the same 9 firestore tests, none in overtime or payeClaims, and one in the new suite (an operative creating approved leave, refused by the limit on 1.33.0 too), none new. On the 1.33.0 rules the new suite fails 5 of 11 (notifications create hangs as every role, invitation create hangs) with 12 `IllegalStateException`s in the log.

### 1.34.0 — ghost operatives (7 Nov)

Two edits, both on existing paths (rulebook §11, §16):
- **R1** (users update by an Operatives manager): the 1.33.0 exemption that lets them change the line manager of an unaccepted placeholder (`passwordSet` not true) now also needs `ghost` not true — a ghost's line manager is changed by admins only.
- **R2** (`callerLineManagesUserOrRow`): the users-id branch also needs the users document's `ghost` not true (the same cached `get`), so a ghost's line manager gets no overtime booking write on it.

Static cost 237,518 → 237,676 (merged onto 1.33.0 with its review fixes; before the merge 232,589 → 232,779); 142,948 → 143,099 bytes; emulator type check 0 issues; no `IllegalStateException`. Suites on a private port, fresh emulator each: firestore 190/190 (3 new), overtime 36/36, payeClaims 20/20, ghosts 3/3 (new `tests/ghosts.rules.test.ts`). `RULES_STRICT_BUDGET=1`: the same 9 limit refusals in the firestore suite as 1.33.0; the new ghost leave test's "another manager cannot book approved leave" is refused by the limit too — the same holiday-rule denial path as the existing test 57, not a new rule.

**Review fix (B1).** `selfUpdateKeepsIdentityLinks` also refuses a change to `ghost` or `inviteEmailHint` on one's own users document (every self path, admins included, goes through it), and both self-create branches refuse a document carrying `ghost: true` or `inviteEmailHint` (checks on the incoming document only, added to the existing test, so the crash pattern's shape is unchanged). An Operatives manager's update field list already left both out. Static cost 237,676 → 237,748; 143,099 → 143,357 bytes (budget 144,384 unchanged); emulator type check 0 issues; suites firestore 190/190, overtime 36/36, payeClaims 20/20, ghosts 5/5 (2 new), each on a fresh emulator on a private port; `RULES_STRICT_BUDGET=1` the same 9 limit refusals in the firestore suite as before the fix (same test names) and the ghost leave test's known one; no `IllegalStateException`.

**Merged onto 1.33.1 (10 Nov).** The 1.33.1 hotfix (notifications create / update split, invitation privilege check before the ternary, `orgBillingOpen`) and R1, R2 and the review fix touch different allows; the merged file is 1.33.1 plus the five 1.34.0 edits only. Static cost 236,475 → **236,705** (+230); 142,916 → 143,325 bytes (budget 144,384); emulator type check (`ctime.py`) 0 issues, in-process load median 1.30 s against 1.30–1.44 s for 1.33.1 on the same emulator run; suites 262/262 (firestore 190, overtime 36, payeClaims 20, methodTernary 11, ghosts 5), each on a fresh emulator on a private port, 0 `IllegalStateException` in every log; `RULES_STRICT_BUDGET=1` the same refusals as `main` (the same 9 firestore tests and methodTernary test 4) plus the known ghosts leave test, none new.

**Emulator crash (1.22.0), seen while writing these tests:** an Operatives manager's `users` create that carries `isSuperAdmin: false`, or has no `email` key at all, crashes the emulator (`IllegalStateException: ternary operator predicate is always boolean`; the write never answers and the document stays locked). The same documents with `email: ''` and no `isSuperAdmin` key pass. Ghosts are written that way (`ghostCreateWrites`). Web Add user's invite placeholder writes `isSuperAdmin: false` (`invitePlaceholderUserWriteFields`); whether Google's production engine shares the crash is unknown — check after publishing that an Operatives manager can still add an operative with a login (follow-up).

### 1.52.0 — variations (15 Nov)

- `variations/{id}` update: a write that changes `voNumber` or `sequence` passes only through `variationNumberWrite()`: an admin (`isOrgAdminOrOwner`) or a manager of that job — `callerManagesJobIn(kind, parentId)` on the stored `parentType` (`smallWork` → `smallWorks`, else `projects`) and the stored `parentId`, in any letter case (review of #330: older iOS builds may have stored the id in another case) — and only while the job's tracker is not order-locked (`!exists(tracker) || get(tracker).data.get('orderLocked', false) != true`). A change of `voNumber` is refused when the stored `status` is `submitted` / `closed` or `voNumberLocked` is true (pinned), whoever writes. `numberHistory` alone is not gated (a reader that rebuilds a history entry without `at` would otherwise refuse every ordinary edit); `isDeleted` (soft delete) is not gated.
- `variationTrackers/{jobId}` create / update (including `orderLocked`): admins, or staff who manage that job (`request.resource.data.parentType`, any letter case). A tracker stored without `parentType` reads as a project.
- `settings/{id}` delete: `variations_*` / `variationItem_*` are no longer deleted by staff (`!settingId.matches('^variation(s|Item)_.*')`); every other settings delete is unchanged. No app path deleted them (the duplicate-job script uses the admin SDK).
- Known limit: the numbers on the settings copies (`variationItem_*`, the settings log's `items` array) are not checked; the apps write them from the same plan.
- Cost (review of #330, MEDIUM 3 and the re-review): the variation rules add about 3,800 to the static compile cost. `orgBillingOpen` (219 call sites) now reads its four fields with nested `get` — `org.get(['deletion', 'status'], '')`, `org.get(['billing', 'accessOpen'], true)`, `org.get(['billing', 'accessClosesAt'], null)` — instead of two `let`s and two `is map` guards. A nested `get` through a missing, null or non-map value returns the default, so allow / deny is the same as before for every stored shape; the first cut (no guards) refused `deletion: null`, a string `deletion` and a non-map `billing`, and was reverted. `tests/billingGate.rules.test.ts` holds 17 shapes and passes against both main's rules (`RULES_PATH`) and these. `isPlatformOwner` (199 sites) reads `request.auth.token.get('email', '').lower()` without `string()` (the token email is a string or absent). Result: 234,098 (main) → **229,614**; 145,755 bytes (budget 147,456) after the last 13 comment lines moved here. Emulator type check 0 issues.
- Storage (`storage.rules`): the three variation evidence matches require `staffLike(orgId)` (admin or manager, not operative mode); the member-wide health & safety match is now `healthSafety/{parentId}/{folder}/{rest=**}` with `!(folder in ['variations', 'variationEvidence'])` (Storage rules OR their matches, and a `{allPaths=**}` wildcard is a path, which has no `matches()`); a file one level under the job (`{rest}` empty) still matches. `tests/storage.rules.test.ts` 36/36.

### 1.52.0 — comments moved out of firestore.rules (15 Nov)

The last comment lines in `firestore.rules` moved here to make byte room for the 1.52.0 variation rules (no rule changed by the move). Line numbers are from `firestore.rules` before the move.

- Line 518: A written key is read directly: one that was removed has no value and is refused, as before (null failed too).
- Line 2023: An admin, or the line manager listed on the users document the record's userId names. 1.40.0 (owner decision 13 Nov, item 17): never through an operatives row's email — an Operatives manager may change a row's email, so leave filed only under a row (no users document on userId) is decided by admins only.
- Line 2079: Not the owner: an admin, or the line manager without moving the record to another person (userId / operativeId unchanged), decides through hbCanDecide on the stored record.
- Line 2092: 1.40.0 §4.4: manual annual-leave adjustments — create only (append-only history), by an admin or the person's line manager, never the person; read by the person, their line managers and admins. 1.40.0 review r306 #6: createdAt is the request time, the year a day key within a year either side of today (the app allows the current leave year only), a reason with a non-space character, and no free-text author name (screens show the writer's roster name by `createdBy`). Every required field is read below, so a missing one is refused without a hasAll. An admin never adjusts their own former, same-email or operatives-row id; a deactivated person reads none ('c': an active member, from the auth claims).

### 1.53.1 — rules hardening (15 Nov)

Pre-launch follow-ups from 1.31.1, no app change:

- **Admin path typed.** `userUpdateAllowed` now ends with `(isSelf || privilegeWriteTyped(...))`, after the branch that passed: one call serves the admin and operatives-manager branches (the operatives-manager branch's own call is gone). The self branch keeps its own checks; an admin's update of a pending placeholder matched by their own email (isSelf by email) is not typed, as before. Typing compares the set of written privilege values with the stored ones plus `true` / `false` / `null`, so an untouched legacy value passes (and a legacy value already on the document can still be moved to another privilege key — the set check cannot tell; the readers of a non-bool flag are `truthyBool` / `in [true, 1]`).
- **`membersValuesTyped`.** `values().removeAll([role words])` counts the non-role values: the written map may hold no more of them than the stored one, and no new one. Known limit: swapping a legacy value between two entries in one write (A legacy → role word, B role word → legacy) keeps the count and passes; the rules cannot pair values with keys.
- **Own self-manage toggles.** In `selfUpdateKeepsManagedFields` (non-admin target) the permission branch is `selfPermissionsNotRaised(...) && selfManageFlagsEqual(next, prev)`, so lowering is refused too; it runs only when a permission key changed and after the raise check (a `let` would be evaluated eagerly and put the iOS full-merge self-save over the 1,000-expression budget — measured). The admin branch's own-document case for a non-admin-flagged document checks, in this order, the organisation's creator, a stored Super Admin flag, then `selfManageFlagsEqual` — the exemptions `selfManageTogglesUnchanged` gave, with the creator first so a legacy founder's own demote write in a Super Admin transfer (`superAdminTransferWrites`, both toggles switched on, no top-level admin flags) stays inside the 1,000-expression limit (review of #334; with `selfManageTogglesUnchanged` there that request ran out of expressions — measured). Tests: `tests/rulesHardening.rules.test.ts` "Super Admin transfer, legacy founder".
- **Settings read.** A second `isPlatformOwner()` in the timesheet read tail was redundant and is removed.
- **Measurements:** static compile cost 229,614 → 230,031 (review of #334: the Super Admin founder exemption restored; below every published release since 1.40, CI budget 245,000); emulator type check 0 issues; rules suites all pass (325 tests with the new `tests/rulesHardening.rules.test.ts`, run on a fresh emulator: a second run of the main suite on the same emulator fails 27 tests that are not rule failures). `RULES_STRICT_BUDGET=1`: 6 limit refusals before and after (privatePay pay and timesheet reads, an operative's settings list, the self re-create test); none new, none removed — gating them would add compile cost above main's.

### 1.54.1 — platform scan fixes (16 Nov)

Findings from the full platform scan of 16 Nov ("Security rules" and "Uploads, notifications and emails"), each confirmed against the code first.

- **`timesheetSubjectFiled`** (settings, timesheet branch, owners and reviewers; the platform owner keeps its own branch). A create (`resource == null`) needs `settingId` to start `timesheet_{userId}_` for the `userId` written, else `timesheet_{caller}_`; an update needs `userId` unchanged, or a missing one added that the id already names (the r318 rule, which `timesheetOwnerKeepsSubject` held for the owner only and is now shared). Before, `timesheetCallerIsSubject` passed a create whose `userId` was the caller whatever the id, so an operative could create `timesheet_{colleague}_{period}` under their own `userId`: the colleague's apps load the period by id, so they saw the injected entries, and their own save (stored `userId` not theirs) and delete were refused — a denial of service on a colleague's pay. The reviewer branch had no `userId` check at all (scan LOW). Ids are compared with `matches('^timesheet_' + id + '_.*')` as before; the id is the caller's own (or an alias admins write), or a users document the reviewer manages, so it is never attacker-chosen regex. Tests: `tests/timesheetSettings.rules.test.ts` "1.54.1 …" (both fail on the 1.54.0 rules).
- **`timesheetExportedFrozen`** (separate commit, so it can be reverted if the owner says "leave as is"). Applied to every non-platform-owner timesheet write, owner and reviewer branches, in place of the reviewer-only `timesheetReviewerKeepsExportedLate` (1.54.0): once `exportedAt` is a stored timestamp or number, `exportedAt`, `managerSignedAt`, `approvedAt` and `operativeSignedAt` must be the same instant (`timesheetSameInstant`, within a second — a resend of the loaded value passes) and the write may not change (`writtenKeys`, so an unchanged value passes) `lateExtras`, `weeklyReportOverride`, `payrollLineReviews`, `extraEntryReviews`, `userId`, the signature names, ids and images, `operativeSignedBookings` or the `…AtMs` instants. It costs nothing on an unexported sheet (`!timesheetStoredExported()` first). The 1.54.0 comment on the owner's `lateExtras` clause moved here: `lateExtras` (paid only once reviewed) is written only after the line manager signed and until exported. Test: `tests/timesheetSettings.rules.test.ts` "1.54.1 lock all". One older assertion changed with it: `tests/firestore.rules.test.ts` expected a reviewer to change the reviews of an exported sheet with `lateExtras: null`; it is now refused. Static compile cost with it 230,792 → 231,472 (+680; main 230,289); 147,376 bytes; emulator type check 0 issues; rules suites 331 pass, 1 skipped.
- **Review of #334 (16 Nov).** (1) `timesheetExportedFrozen` is a whole-sheet freeze: `writtenKeys().hasOnly(['updatedAt', 'updatedBy', 'updatedFrom', 'exportedAt'])` with `exportedAt` the same instant (within a second; a JS `Date` resent from a loaded `Timestamp` loses its sub-millisecond part, so an exact-only test would refuse a no-op resend). (2) `timesheetStoredExported` follows `resolveTimesheetExportedAtMs`: `exportedAt` (timestamp, or a number — below 10¹² read as seconds) after 2020-01-01 and not within 60 s of `invoiceGeneratedAt`. Each branch reads `d.exportedAt` afresh (`et`, `en`) because one variable used both as a timestamp and a number is an "Invalid type" warning in the emulator's type checker (measured). A date-text `exportedAt` stays not exported in the rules (no date parser), exported in the apps. Route taken: in the rules (it fit), so no owner script is needed. (3) `timesheetIdNames(id)`: `settingId.split('_')` starts `timesheet`, then exactly the parts of `id.split('_')`, then at least one more part — a `userId` of `.*` names nothing; replaces the regexes built from `userId` in `timesheetSubjectFiled` and `timesheetSelfSignedOwnerWrite` (the read rule's regex uses `request.auth.uid` only). Bytes 147,533: `firestoreRulesMaxBytes` raised to 148,480 (no comment left to move). Static compile cost 231,835. Tests: lock all (entries, `weekStartKey`, `operativeSignedBookingsAt`, `invoiceGeneratedAt`, a note: refused; write metadata alone: passes), the leftover export, the `.*` userId; two older assertions in `tests/firestore.rules.test.ts` (a reviewer's note on an exported sheet) now expect a refusal.
- **Storage, review of #334.** `isPlatformOwner()` (verified token email) in `orgMember`, after `orgOpen` (`orgOpen(orgId) || isPlatformOwner()`). Written with `'email' in request.auth.token` guards: a first version with `request.auth.token.get(…)` placed before `orgOpen` made one exporter read in the suite fail on the Storage emulator (measured, cause not found); the guarded form after `orgOpen` passes all 43. `timesheetExports` create also needs `fileName.split('_')[0] == request.auth.uid` or `orgFileAdmin`.
- **Notifications create not tightened** (scan LOW, owner question). Requiring `actorUserId == caller` would refuse iPhone notices: `FirebaseBackend.saveNotification` passes `actorUserId: nil` by default and many iOS callers leave it out; the rulebook's scheduled types (`timesheet_submission_reminder`, `deadline_reminder`, `deadline_due`) carry none by design. A list of known types would not stop the reported misuse (a member writing a convincing row of a known type) and costs compile budget. Recommended instead: iOS always passes `actorUserId` (hand-off), then a later rules release requires it except for the scheduled types; high-trust types written by Cloud Functions only.
- **Measurements:** static compile cost 230,706 (merge of main 1.54.0 with #334) → 230,792 (+86; main 230,289); 147,281 bytes (budget 147,456) after the new function's comment moved here; emulator type check 0 issues; rules suites 330 pass, 1 skipped (331 with the two new tests); `RULES_STRICT_BUDGET=1` 6 limit refusals, the same 6 as before.
- **Storage (`storage.rules`).** `callerIsMember`, `callerIsAdminMember`, `isOperativeUser` and `managerLike` are gone. `orgMember(orgId)` = signed in, `orgOpen(orgId)` (the organisation document's `deletion.status` not `scheduled`, `billing.accessOpen` not false, `billing.accessClosesAt` not passed — Firestore `orgBillingOpen`; a missing organisation document reads open, as there) and: when the caller's users document names this organisation (`callerOrgMatches`), that document not `isActive: false`; otherwise a `members` entry and `membershipActive(orgId)` (`users/{uid}/orgMemberships/{orgId}` `accountActive`, else `isActive`, not false; a missing membership is active) — the auth claims' member-and-active test. Roles: `adminLike(orgId)` = `members` entry `admin`, or the admin flags on the users document of this organisation; `isOperativeHere(orgId)` = the operative flags on the users document of this organisation, else any `members` entry other than `admin` / `manager`; `staffLike(orgId)` = `orgMember` and not operative here and (not home, i.e. listed `admin` / `manager`, or admin or manager flags at home); `orgFileAdmin` = not operative here and `adminLike`; `claimAdmin` = `adminLike` (active through `orgMember`, which each caller checks). A person listed `manager` in another organisation's `members` map is now staff there although their home users document says operative (the members map decides outside the home company, as the instruction for this fix and the auth claims' role read it). Up to four documents per request (users, organisation, membership, the line-manager target). `timesheetExports` read: `orgMember` and (`orgFileAdmin` or the first `_` part of `{fileName}` is the caller's uid and `staffLike`). 41 storage tests (5 new; 5 of the new and the shape assertion fail on the previous rules).

## Service-level functions

### `orgIdsMatch`

UUID / org strings may differ by case or accidental whitespace (website imports, copy/paste). Compared as text (1.194.1): `a.trim().lower() == b.trim().lower()`; the id of a new organisation is a UUID in one letter case that is not in use in either.

### `truthyBool`

Firestore may store legacy "boolean" flags as 1/0 from imports or other clients.

### `callerHomeIsOperative`

Rulebook 1.31.0 §8 (owner decision: no rights carry over on a level change, lib/canonical lineManagerIds): an operative is nobody's line manager, even when an old id is still stored on the report. The caller's own users document says operative (and not admin).

### inside an expression (`…`)

Job quote and order history (`canViewMaterialOrderHistory`): every admin and manager of the organisation, never operative mode — `isOrgManagerOrAdmin` (1.10.0: this organisation's role, not another company's flags).

### `userDocOrganizationMatches`

True if users/{auth.uid}.organizationId matches this org (string case-insensitive, DocumentReference exact path, or DocumentReference whose *document id* matches case-insensitive — avoids strict path equality when UUID casing differs). Also accepts string relative paths like "organizations/<uuid>" (Swift client strips the prefix; rules must too).

### inside an expression (`(userData.organizationId is path &&…`)

Some clients/refs use a different path segment index; full string match covers those cases.

### `isOrgMemberViaParentGet`

Member check by reading the parent org document. Do NOT use this when evaluating read on that same org doc (circular get can deny access). For organizations/{organizationId} document reads, use resource.data.members instead.

### `isOrgBootstrapAdminProfileCreate`

Web org setup: user just created organizations/{id} and is writing their own users/{authUid} profile.

### `selfCreateHasAgeConfirmation`

Self-create only (request.auth.uid == userId). Admin/manager invite placeholders omit these.

### `inviteClaimIsPendingPlaceholder`

Invite accept: organizations/{org}/userEmails/{email} still points at the UUID placeholder Add User wrote (not an Auth uid). The placeholder must be pending (passwordSet not true), in this org, and hold this same email — so a live member or the Deleted-user tombstone (email '', passwordSet true) never qualifies. Lets the invitee create users/{authUid} before the claim moves to authUid.

### `permissionValue`

Fields that decide what an account may do. A self-created profile may not choose its own.

### `staffFlag`

Rulebook 1.31.0 (audit finding 5, lib/canonical userPermissionFlag): the top-level value when one is stored, else `permissions.{key}`. Before 1.31.0 a flag counted when it was on in EITHER place, while every screen read the top-level value first.

### `noMorePrivilegeThan`

`next` has no privilege `source` lacks. Missing and false are the same; an operative stays one.

### inside an expression (`(!staffFlag(next, 'annualLeaveSelfBook') || staffF…`)

1.28.0: the self-manage toggles only as the admin set them on the placeholder.

### `selfCreateSelfManageOff`

Rulebook 1.28.0: a profile a person creates for themself (re-creating a deleted one, or the bootstrap path) never switches on their own self-manage toggles (Annual Leave Management, Timesheet self-sign; top level or `permissions`) — except the organisation's creator, the Super Admin, who reads both on anyway. An admin sets them.

### `selfCreateJoinsCompany`

Self-create (users/{authUid}) into an existing company. Either the invitee copies the pending placeholder an admin wrote (no privilege it lacks), or a returning member whose email claim already names this account and who is in the company's members map. Admin flags need an 'admin' entry in that map. A company that never invited or listed this account is refused.

### inside an expression (`selfCreateAliasesWithin(request.resource.data, {},…`)

1.12.0 (B3): a returning member re-creating their own profile brings no alias ids (deleting and re-creating it must not be a way round the self-update lock).

### `selfCreateCopiesPlaceholder`

The invitee's new profile has no privilege the placeholder lacks and (1.12.0, B3) alias ids only from the placeholder, plus its own id.

### `isAdminOfCompany`

Admin of this company: users/{uid}.organizationId plus admin flags, or 'admin' in its members map.

### inside an expression (`return organizationId is string &&…`)

Members map first: one get. isOrganizationAdmin runs the long organizationId match.

### `isOwnEmailClaimWrite`

The claim for the signed-in email, pointed at the signed-in account. Allowed when the claim is new, already names this account, names this invite's pending placeholder, or names a users document that no longer exists. A live claim for another account is not taken over.

### `enforcedReadsOn`

Rulebook 1.12.0 (H2, lib/canonical organizationMemberActive): deactivated in this organisation. Two sources, read where the role is read so the check costs no extra document in most rules:
- this organisation's own users document (`organizationId` names it): `isActive` false;
- for a member whose users document names another company: their membership here,
users/{uid}/orgMemberships/{orgId}.accountActive (else isActive) false. Only an explicit false deactivates; a missing document or flag is active (older data, founder bootstrap). A deactivated person still reads their own users document and memberships (the apps show the deactivated screen). Rulebook 1.12.1 §17/§18: the job and booking read scoping of 1.10.0 / 1.11.0 applies only once the platform owner has set `platformConfig/app.enforcedReads` to true (after both backfills and an app release with ENFORCED_READS_ACTIVE true). Until then every member of the organisation reads its jobs and bookings as before 1.10.0. One document read, shared by every rule that asks. Writes are never switched by it. 1.26.0: also on for one organisation when its id is in `enforcedReadsOrganizationIds` (lib/canonical securitySwitchOn), so the owner can switch their own company on first. The apps read the same document and plan their queries from it, so they work with the switch on or off.

### `privatePayOn`

Rulebook 1.13.0 §16 / §19 (Q1): pay moves to organizations/{orgId}/payProfiles/{subjectId}. The pay reads of `operativeDayRateHistory`, `operativeProfiles` and `settings/timesheet_*` are limited to the people who may see that person's pay (`canViewPayOf`, lib/canonical canViewPersonPay) once the platform owner sets `platformConfig/app.privatePay` true — after an app release that reads pay per person (Deploy notes 1.13.0). From then on no write puts a pay value back on `users`, `operatives` or `managers`. One document read, shared with `enforcedReadsOn`. `payProfiles` itself is private from the deploy. 1.26.0: also on for one organisation when its id is in `privatePayOrganizationIds` (securitySwitchOn).

### `payValueWritten`

A write that puts a pay value (not null) on a users / operatives / managers document, or changes one.

### `orgBillingOpen`

Rulebook 1.13.0 §19 (Q3, lib/canonical hasAccess / billingAccessFields): a lapsed subscription closes the organisation's data. The Stripe webhook writes `billing.accessOpen` (`hasAccess` at the time) and, while a payment has failed, `billing.accessClosesAt` (the end of the 7-day grace), so the grace ends on time without another Stripe event. Closed when `accessOpen` is false or `accessClosesAt` has passed. Missing billing or missing fields are open (trials, organisations whose billing has not synced since 1.13.0), so the rules never block where the apps would not. Not gated: the organisation document itself, the caller's own users document and memberships, and billing (written by the server only). Kept to one document read and a few expressions: it runs inside the role helpers. 1.15.0 (§20, `organizationDeletionState`): also closed while the organisation is scheduled for erasure (`deletion.status == 'scheduled'`) — same exceptions as a lapsed subscription (the organisation document, the caller's own users document and memberships, the platform owner).

### `belongsToOrganization`

For subcollections under organizations/{organizationId}/… only (parent get is not the resource being read). 1.12.0 (H2): never for a person this organisation has deactivated. 1.13.0 (Q3): never while the organisation's subscription has lapsed (`orgBillingOpen`).

### `deletionUnchanged`

1.15.0 (§20): `deletion` is written by the server (admin SDK) only, never by an app — except the restore below.

### `resourceMaterialHasNonEmptyOwnerUid`

Treat missing or blank addedByUserId like legacy rows (see canDeleteOwnMaterial / canClaimLegacyOwnMaterial).

### `isOrganizationAdmin`

Helper function to check if user is admin of organization Includes adminAccess so users with admin permissions can update org (e.g. members map on user delete). 1.13.0 (Q3): an admin of a lapsed organisation is not an admin of its data (`orgBillingOpen`); the organisation document itself uses `isOrganizationAdminAnyBilling`.

### `callerListedRole`

Rulebook 1.10.0 (H2): a person's role in an organisation comes from that organisation. Their users/{uid} flags count only when that document is this company's (users/{uid}.organizationId); otherwise the role is this company's members map entry. A manager in company A who is an operative (or member) in company B is never a manager in B.

### `homeOrgIs`

users/{uid}.organizationId names this organisation (string, "organizations/<id>" path string, or reference).

### `callerOrgRole`

The caller's role in THIS organisation: 'admin' | 'manager' | 'operative' | 'member' | the listed role | ''. 1.11.0: an admin is an admin (no operative mode, permissionLevelOf); otherwise operative mode wins (lib/canonical staffAccess: operative mode is never staff). 1.12.0 (H2): '' for a person this organisation has deactivated (callerHomeInactiveIn / callerMembershipDeactivated), so every rule built on the role refuses them. 1.13.0 (Q3): '' while the organisation's subscription has lapsed (`orgBillingOpen`).

### `callerOrgRoleAnyBilling`

Without the billing test: for rules that already passed `canAccessOrganization` (annual leave, near the 1000-expression limit).

### `invitationRole`

Rulebook 1.11.0 (lib/canonical/inviteAccept.ts invitationRole): the role an invitation gives — its `role`, else the kind its permissions give, else 'member'.

### `invitationIsOperativeOnly`

Rulebook 1.12.0 (B2, lib/canonical invitationIsOperativeOnly): an invitation that gives an operative and nothing more — role operative (`invitationRole`), operative mode on, and no admin, super admin, manager or operatives toggle at the top level or in `permissions`. The same test as managerCanCreateOperativeUser on users/{uid}: the only invitation a manager with operatives access may create, change or hold.

### `inviteBeingAccepted`

A genuine, unused invitation (`invitations/{invId}`) to the signed-in email for this organisation, marked used in the same batch (inviteMembershipWrites). The one source of an accepting person's access in that organisation.

### `isOrgManagerOrAdmin`

Admin or manager of THIS organisation, never operative mode (lib/canonical/staffAccess.ts isStaffAccount).

### `isOrgNonOperativeMember`

Staff who may open Send in THIS organisation: not an operative here.

### `canWriteMaterialSendRecord`

Staff who can open Send (not operatives). Membership is enough — do not require users/{uid}.organizationId to be this company (multi-org / stale primary org used to fail the send-history write after the email went out).

### `isStaffMaterialStatusWrite`

Rulebook 1.9.0: a Send status update may carry write metadata (`updatedBy` = the signed-in user, `updatedFrom` a known platform). Checked inline: the materials update rule is close to the expression limit.

### `isOrgAdminViaMembersMap`

Admin of org by members map (works before users/{uid} profile exists — web org bootstrap).

### `isOrgAdminViaMembersMapAnyBilling`

1.13.0: without the billing test, for rules that already passed `canAccessOrganization` (which has it) and sit near the 1000-expression limit (annual leave), and for the organisation document itself.

### `isManagerWithOperativesAccess`

Helper function to check if current user is super admin or has admin access Firestore rules only support boolean expressions, not if/let statements
WHO CAN CREATE USERS:
✅ Super Admin (isSuperAdmin == true)
✅ Admins (adminAccess == true OR role == 'admin')
✅ Managers with operatives permission — operative accounts only (operativeMode == true)
❌ Managers without operatives permission — cannot create users
❌ Operatives (operativeMode == true) — CANNOT create users
Managers and operatives can create their own accounts during website signup (self-creation path).

### `isPlatformOwner`

App owner only (Project Planner), never an organisation admin. Rulebook 1.12.0 (B1, isPlatformOwnerEmail): only the signed-in Auth token's email, and only once Firebase Auth has verified it. The users document's `email` is never read here — anyone could write their own.

### `canAdminVariations` — 1.31.1: renamed `isOrgAdminOrOwner` (same test; also replaces `overtimeAdmin` and `canAdminNotifications`)

Variations: every admin and manager of the org (isOrgManagerOrAdmin). Never an operative. Do not look up the job's assigned-manager list here — that extra get() made every variation read/write slow and denied managers who can already see the job.

### `canAccessVariationsStaff`

1.10.0: the manager test is this organisation's role (isOrgManagerOrAdmin), never another company's flags.

### `managerMayManageOperative`

A manager with operative-management access (manager + operatives, not operative mode) in the same company as `targetData`, which is another person's operative users document. The one test for who besides an admin may change an operative's pay, on users/{uid} (canManagerUpdateOperativeProfile), operativeProfiles and operativeDayRateHistory.

### `canManagerUpdateOperativeProfile`

Managers with operative-management access may edit limited operative profile fields on users docs. Rulebook 1.31.0 (owner decision 7): a manager with the Operatives permission edits an operative's profile — names, contact, trade, active flag, the operative toggles (Materials, Site audit), line manager, leave and pay — and the person stays an operative with no more privilege (never a manager, admin or the self-manage toggles) and never "No line manager" (admins only, §8).

### `userSelfUpdateKeepsPrivileges`

Self-update may repair missing top-level admin flags on an existing admin. It must not let an operative set adminAccess, isSuperAdmin, role, or organizationId.

### `selfUpdateKeepsIdentityLinks`

Rulebook 1.12.0 (B1, B3): on their own document a person never changes the fields other rules trust as who they are. `email` changes only to the signed-in Auth email (the sync after Firebase Auth has changed the sign-in email, `verifyBeforeUpdateEmail`); `formerUserIds` and `sameEmailUserIds` (the ids the rules and pay treat as theirs, `personIdSet`) never change on a self-update — admins, invite acceptance and the admin backfill write them. Admins editing a person go through the admin branch, not this one.

### `idSetOf`

A list field as a set (missing or not a list: empty).

### `selfCreateAliasesWithin`

1.12.0 (B3): a self-created profile carries no alias ids except what the invite placeholder it copies already had, plus that placeholder's own id (`inviteMigrationFormerIdWriteFields`). `placeholderId` '' means no placeholder.

### `defaultOnFlag` — 1.31.1: removed (unused)

Effective flag for a key that defaults to true when missing (dailyOverview, wholesalersOrderHistory): off only when the top level or `permissions` says false.

### `lockedPermissionFalseMap`

Permission toggles a person may not switch on for themselves (Manage Users sets them). Kept as all-false maps so one diff() finds every toggle that is on: a key present with a value other than false. materials and siteAudit are locked only for an operative, because iOS saveUser forces them on for every non-operative.

### `lockedPermissionsOn`

Locked toggles that are on at the top level or in `permissions`.

### `defaultOnPermissionsOff`

Toggles that default to on (dailyOverview, wholesalersOrderHistory): explicitly false somewhere.

### `selfPermissionsNotRaised`

`next` turns on no permission toggle that `prev` had off, and an operative stays one.

### inside an expression (`defaultOnPermissionsOff(next).hasAll(defaultOnPerm…`)

A default-on toggle that was off stays off.

### `lineManagerIdList`

`assignedManagerUserIds`, or the legacy single id when that list is empty (lib/canonical/userTimesheetAccess.ts).

### `sameInstantValue`

Timestamps written by a client round-trip through ms (web Date) or a Swift Double (iOS Date), so a resent unchanged instant can differ by under a millisecond. Within one second is the same.

### `writeMetadataValidWhenPresent`

Write metadata (lib/canonical/writeMetadata.ts writeMetadataFields). Optional while iOS does not send it yet; when present, updatedBy is the signed-in account, updatedFrom a known platform, and updatedAt a timestamp. Only keys this write sets are checked, so a merge that keeps an earlier editor's stamp still passes.

### `sameLooseValue`

A plain value, with missing, null and '' the same.

### `selfUpdateKeepsManagedFields`

Pay, line manager, active state, employment type and permission toggles are set by an admin or a manager with operatives access (Manage Users), never by the person on their own document. Both apps resend the whole profile (iOS saveUser setData merge, web updateDoc), so only a real change is refused: missing and the app default are the same value. An admin repairing their own document keeps the existing exemption.

### inside an expression (`return (alreadyPrivilegedAdmin(prev) && selfManage…`)

1.28.0: the admin exemption never covers their own self-manage toggles (selfManageTogglesUnchanged).

### inside an expression (`(!('employmentStartDate' in changed) ||…`)

1.13.0 (Q4): the start date sets the pro-rata leave allowance; the person does not change their own.

### `selfManageTogglesUnchanged`

Rulebook 1.28.0 (§11, §16): nobody changes their own self-manage toggles (Annual Leave Management `annualLeaveSelfBook`, Timesheet self-sign `timesheetSelfSign`) — not even an admin, whose other self-repairs `selfUpdateKeepsManagedFields` still allows. They decide self-approval (hbCallerSelfBooks, timesheetSubjectSelfSigns). The Super Admin reads both on whatever is stored, so their own document is exempt. Resending an unchanged value (missing and false are the same) passes. Used on the admin paths only (a non-admin can never raise them: lockedPermissionFalseMap).

### `docOrganizationId`

An organisation id stored on a document: an id, an "organizations/<id>" string or a reference.

### `selfCreateSuperAdminAllowed`

1.12.0 (B4): a self-created profile is super admin only for the organisation's creator (deleting and re-creating one's own profile is not a way to become super admin).

### `callerIsSuperAdminOf`

Rulebook 1.12.0 (B4, §16): the current Super Admin of this organisation — its creator, or a users document of this organisation that is already super admin. Never a flag the caller set on themselves (see below).

### `membershipFlag`

Rulebook 1.30.2 (§8, §9, §16; lib/canonical organizationSelfManageFlags): a person's self-manage toggles (`annualLeaveSelfBook`, `timesheetSelfSign`) are read for THIS organisation — their users document when its `organizationId` names this organisation, else their membership here (users/{uid}/orgMemberships/{orgId}, as organizationLevelFor reads it), else off. Never another company's users document: before 1.30.2 an admin whose toggles were on only in their membership here was refused, and a manager with the flag on at home was allowed. A membership flag is `permissions.{key}` when stored there, else the flat key (parseOrgMembershipDocument).

### `membershipSelfManageFlag`

The membership's level here (organizationLevelFor): the role, else its flags. `adminOnly`: the flag counts for an admin only (Timesheet self-sign); otherwise for anyone outside operative mode (Annual Leave Management).

### `orgSelfManageFlag`

The toggle `key` of person `uid` in this organisation. On the users document of this organisation the Super Admin flag counts as both toggles on; a membership never makes anyone the Super Admin. The creator is the callers' test.

### `adminUpdateKeepsTopAccount`

1.12.0 (B4): an admin who is not the Super Admin never changes `isSuperAdmin` on anyone (their own document included) and never changes the role, permissions, active flag or company of the Super Admin or the creator. Ownership moves only as §16 says (the current Super Admin, or the platform owner).

### inside an expression (`staffFlag(next, 'isSuperAdmin') == staffFlag(prev,…`)

1.28.0: an admin never changes their own self-manage toggles.

### `callerHomeOrgId` — 1.31.1: now `docOrganizationId(callerHomeData())` in `anchoredInCallerCompany`

Rulebook 1.11.0 (rosterMembersForOrganization): the reader's own company, from their users document (`organizationId` as an id, an "organizations/<id>" string or a reference).

### `anchoredInCallerCompany`

The person is anchored on the reader's company: a key of its `members` map or its creator. Lets co-members read a member whose own users document names another company (a super admin who last opened another one).

### inside an expression (`return org != '' && !org.matches('.*[.].*') && cal…`)

1.12.0 (H2): never for a person their company has deactivated. 1.13.0 (Q3): never while that company's subscription has lapsed (`orgBillingOpen`).

### `organizationExists`

Helper function to validate organizationId exists

## `/databases/{database}/documents`

### match `/invitations/{invitationId}`

Invitees open /setup-password?token=<id> before they have an account, so get-by-id stays public. List/create/delete are the inviting org's admin or manager, or the platform owner — not any signed-in user. Update also allows the invitee to mark isUsed after they set a password (same field lock as accountConfirmations).

## `/databases/{database}/documents/invitations/{invitationId}`

### `canAdministerInvitation`

1.12.0 (B2): a manager with operatives access lists and deletes their company's invitations, and creates or changes only an operative-only invitation (`invitationIsOperativeOnly`), before and after the write — never an admin's or manager's invitation.

## `/databases/{database}/documents`

### match `/accountConfirmations/{token}`

Founder confirm-account email tokens. Get-by-id is public so the emailed link can mark the token used. 1.12.0 (H5): never listed (each holds a founder's email, uid and organisation); created by the founder for themselves; marked used only by the signed-in person whose email it names.

### match `/users/{userId}`

Users collection - with better validation
Role / permission coherence when promoting or demoting accounts (operative ↔ manager ↔ admin) is enforced in the iOS client via `UserRoleTransitionPolicy` + `UserStore.updateUserPermissions`. That flow keeps `role`, boolean permission flags, and annual-leave behaviour aligned with the Add user presets; pending holiday *requests* are deleted client-side when switching onto the self-book path. Approved bookings are never deleted by that transition.

## `/databases/{database}/documents/users/{userId}`

### `allow create`

Allow create if: 1. User is creating themselves (by email match - for signup flow), OR 2. Current user is super admin or has admin access (for admin user creation) 3. Web org bootstrap: org creator writes users/{authUid} right after creating organizations/{id}
IMPORTANT: We check self-creation FIRST because:
- During signup, users create their own account via the website
- This doesn't require admin permissions
- This is fast and reliable (no document reads)
For admin creation, we use inline checks instead of the function because functions can be unreliable during CREATE operations. This directly checks the user document in the rule itself.

### inside an expression (`(request.auth.uid == userId &&…`)

Path 1: Self-creation into a company that invited or lists this account. A new company's founder uses Path 3. An email with no claim does not open any company.

### inside an expression (`(request.auth.uid != userId &&…`)

Path 2: Admin of the target company creating another user there (e.g. invite placeholder). Not their own profile: that is Path 1 or Path 3, which require age confirmation.

### inside an expression (`(isOrgBootstrapAdminProfileCreate(userId) && selfC…`)

Path 3: Web org setup bootstrap (org exists, caller is admin in members map, writing own profile). 1.12.0 (B3): a founder's new profile carries no alias ids.

### inside an expression (`managerCanCreateOperativeUser() ||…`)

Path 4: Manager with operatives permission inviting a new operative

### inside an expression (`(isPlatformOwner() && request.auth.uid == userId)…`)

Path 5: Platform owner creating their own non-tenant profile

### `allow update`

Allow update if: 1. User updating themselves without escalating admin / role / organizationId, OR 2. Admin/Super Admin updating other users (for user management)

### inside an expression (`canManagerUpdateOperativeProfile(userId) ||…`)

Before the admin branch (1.28.0): a manager's operative edit stops here, under the expression limit.

### inside an expression (`(request.auth.uid != userId || selfManageTogglesUn…`)

1.28.0: an admin never changes their own self-manage toggles (the Super Admin reads both on).

### inside an expression (`(request.resource.data.get('hasNoLineManager', fal…`)

1.31.0 (audit finding 9, §8): "No line manager" is set only on an admin.

### inside an expression (`!('organizationId' in request.resource.data) ||…`)

No shortcut for the account's own document: an admin moving their own profile into another company must be an admin of that company too.

### `allow delete`

Allow delete if: 1) User deleting themselves by uid, OR 2) User deleting their own duplicate docs by email, OR 3) Super Admin deleting any non-creator user in their organization, OR 4) Admin (non-super) deleting non-admin/non-super users in their organization.

### inside an expression (`managerMayManageOperative(userId, resource.data) |…`)

1.31.0 (owner decision 7, lib/canonical userDeleteRefusal): a manager with the Operatives permission deletes an operative of their company (never a manager, an admin or themselves).

### match `/private/{privateDocId}`

Tax identifiers (UTR, VAT number): lib/canonical/sensitiveProfile.ts. Only the person, an admin of their company and the platform owner read or write. The invitee may read and remove the placeholder's copy while finishing an invite (same email check the placeholder user document uses).

## `/databases/{database}/documents/users/{userId}/private/{privateDocId}`

### inside an expression (`(subjectExists() && managerMayManageOperative(user…`)

1.31.0: deleting an operative (userDeleteWrites) as a manager with the Operatives permission.

## `/databases/{database}/documents/users/{userId}`

### match `/orgMemberships/{membershipOrgId}`

Multi-org memberships (web Change organisation + cross-org invites) Rulebook 1.10.0 (lib/canonical/orgMembership.ts): only an admin of that organisation writes role, permissions, super admin or the active flag. The person may accept (status active, acceptedAt), keep their profile copy fields, and set `role` only to what that organisation's members map lists for them.

## `/databases/{database}/documents/users/{userId}/orgMemberships/{membershipOrgId}`

### `membershipFromInvitation`

1.11.0 (inviteMembershipWrites): accepting a genuine, unused invitation creates the membership with exactly the invitation's role and permissions — nothing more.

### `allow get`

1.12.2: an admin of that organisation reads the membership too (iOS `writeOrgMembership` reads it before the change user type write; before 1.12.2 the read was refused and the change stopped after users/{uid}).

### `membershipSuperAdminUnchanged` — 1.31.1: inlined into the memberships `allow create, update`

1.12.0 (B4): `isSuperAdmin` on a membership changes only by that organisation's Super Admin.

### inside an expression (`(exists(/databases/(default)/documents/users/$(use…`)

1.31.0: deleting an operative as a manager with the Operatives permission (read before the batch).

## `/databases/{database}/documents`

### match `/organizations/{organizationId}`

Organizations - with strict access control

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/userEmails/{emailKey}`

One user per email per org (must stay above the catch-all so writes are not widened by {collection}/**)

## `/databases/{database}/documents/organizations/{organizationId}/userEmails/{emailKey}`

### `allow read`

Invitee may read the claim for their own email after they create Auth. That id is the pending placeholder, not request.auth.uid. List of this collection stays closed: emailKey == token email is only true for one doc.

### `allow delete`

1.13.0 (§14, `signInEmailSyncWrites`): after Firebase Auth changed a person's sign-in email (verified), they move their claim — create the new key (isOwnEmailClaimWrite) and delete their own old one, which no longer matches their token email.

### inside an expression (`(isManagerWithOperativesAccess() && userOrgIdMatch…`)

1.31.0: deleting an operative as a manager with the Operatives permission — the claim names an operative users document of this company (read before the batch).

## `/databases/{database}/documents/organizations/{organizationId}`

### `allow get`

Org root document: must not call get(organizations/{organizationId}) inside the rule (same doc → circular deny). Use resource.data.members for membership; userOrgIdMatchesPath for users/{uid}.organizationId. creatorUserId covers legacy orgs that predate a reliable members map.

### `allow list`

Lists only the companies this account belongs to or created: the two queries both apps run (`members.{uid} != ''` and `creatorUserId == uid`). Listing every company is refused.

### `allow create`

Signed-in bootstrap (first setup or leftover Auth with no users/{uid}): any authenticated user may create an organisation if they list themselves as admin. Do not require an existing profile. Path 3 on users/{uid} then writes that profile.

### `orgRootCallerIsAdmin` — 1.31.1: inlined into the organisation `allow update`

Admins of this company edit settings. Being the creator alone is not enough: a creator who was demoted is no longer an admin (members map or users document) and cannot edit. creatorUserId moves only in an ownership transfer: the platform owner, or the current Super Admin (creator, or users/{uid}.isSuperAdmin in this company) who is still an admin, handing it to someone who is an admin here (iOS transferOrganizationOwnership, web userStore transfer). Billing stays server-only.

### `orgRootInviteJoin`

1.11.0 (inviteMembershipWrites): the person accepting an invitation adds only `members.{their uid}`, with the invitation's role, in the batch that creates their membership from it and marks it used.

### `orgRootSuperAdminRestore`

1.15.0 (§20, `canRestoreOrganization`): the super admin restores a scheduled organisation by removing `deletion` (and only that, with write metadata) when the deletion was theirs to undo (`restoreBy` is not `platform_owner`). Nothing else on the document changes while it is scheduled.

### `orgRootOperativesManagerRemovesMember`

1.31.0 (owner decision 7, userDeleteWrites): a manager with the Operatives permission deleting an operative removes that one `members` entry (an operative or member entry), in the batch that deletes the users document. Cheapest tests first (the caller's own users document): for everyone else this branch stops at once, so the organisation update's expression budget is unchanged for admins.

### `orgRootRemovesOneOperativeMember`

The members map loses exactly one entry, `operative`, whose users document is gone after the write, and nothing else on the document changes.

### `callerJobToggle`

Rulebook 1.10.0 round 2 (lib/canonical/staffAccess.ts seesEveryJob / canCreateJob / canEditJob / canChangeJobManagers): the caller's Projects / Small works add-edit-manage permission in THIS organisation — users/{uid} flags when that is this organisation's profile, else this organisation's membership document (nested permissions.{kind}, else the legacy flat key). Only a manager here counts (admins see everything). `role` is callerOrgRole(organizationId), computed once per rule: these rules sit near the 1000-expression limit, so the helpers take it as an argument instead of recomputing it.

### `callerSeesEveryJob`

Sees, adds and edits every job of this kind, and changes its manager list (`seesEveryJob(role, kind)`).

### `legacyMemberRead`

A single job document: every-job viewers; a manager listed on it (`isJobManager`); operatives and other non-staff members of this organisation by id only (the jobs of their own bookings — the rules cannot see which jobs those are, so `list` is refused to them). 1.12.0: before `enforcedReads` (enforcedReadsOn), every member of this organisation reads every job, as before 1.10.0 (`legacyMemberRead`).

### `jobListAllowed`

A job query: every-job viewers any query; other managers only `managerUserIds array-contains <uid>`.

### `jobCreateAllowed`

1.31.0 (owner decision, lib/canonical jobManagerRequiredError): a new job names at least one manager.

### `jobUpdateAllowed`

Editing a job: every-job viewers; a manager of the job edits its details but never its manager list.

### `jobDocReadable`

A job's health & safety subcollection is read by the people who may read the job.

### match `/clients/{clientId}`

Path already scopes to this org; body organizationId can drift or be typed oddly on some clients.

### `rosterRowPayKeysChanged`

Pay on roster rows (operatives/{id}, managers/{id}): payRate.ts falls back to these when users/{uid} has no rate, so they are pay too. Only keys whose value changes count.

### `operativeRowIsCaller`

The operatives row is the caller's own when its email is the signed-in email.

### `rosterRowEmailChanged`

Rulebook 1.12.0 (H3): a roster row's `email` is who it is — `jobListsCaller` (managers rows) and `callerOwnsBookingId` (operatives rows) trust it. Changing the email of an existing row is admins (and, for an operatives row that is not their own, managers with operatives access); a new row is staff only.

## `/databases/{database}/documents/organizations/{organizationId}/operatives/{operativeId}`

### `allow delete`

1.31.0 (owner decision 7): managers with the Operatives permission delete an operative row (not their own).

## `/databases/{database}/documents/organizations/{organizationId}`

### `bookingTombstoned`

Deleted-booking tombstones (lib/canonical/bookingTombstones.ts). A delete of bookings/{id}, subcontractorBookings/{id} or managerSiteBookings/{id} writes deletedBookings/{id} in the same batch; while it exists the booking cannot be created or updated again, so a queued offline save cannot bring it back.

### `jobListsCaller`

Rulebook 1.10.0 (lib/canonical/staffAccess.ts canWriteBooking / canDeleteBooking): admins write every booking; managers only bookings on a project or small works they manage; operatives never. A job's managers: `managerUserIds` / `managerIds` / `managerId` naming the signed-in account (with or without `user:`, without case), or `managerId` naming a managers-list row whose email is the signed-in email. The job is projects/{id} or smallWorks/{id}, the booking's id as stored, then upper case.

### `callerManagesJobInAt`

1.11.0: the job in one collection (`jobCollection` on the booking), any spelling of its id.

### `bookingJobCollectionValid`

1.11.0 (bookingJobCollection): `jobCollection` is 'projects' or 'smallWorks', only on a booking with a job.

### `managerMayWriteBookingData`

The job part of canWriteBooking for a manager: the booking's job is one they manage (in the collection its `jobCollection` names, when it carries one); a manager site booking with no job is their own.

### `bookingWriteAllowed`

`op`: 'create' (request.resource), 'update' (stored and written), 'delete' (stored).

### `bookingTombstoneAllowed`

The tombstone of a stored booking: the people who may delete it (read as it was before the batch).

### `operativesManagerRemovesOrphanBooking`

1.31.0 (owner decision 7, userDeleteWrites step 2): a manager with the Operatives permission deleting an operative removes that person's labour bookings (with their tombstones) once the users document is gone — a booking whose `operativeId` names no users document (a deleted or catalogue operative). Cheapest first (the caller's own users document, read once per request) so admins and other managers stop before the extra lookup (a request may look up 10 documents; a batch 20). 1.31.0 owner decision (lib/canonical operativesManagerMayDeleteBooking): only a booking dated AFTER today — its `date` (organisation-zone midnight) is after the request time, so today's midnight never passes — and whose person has no users document. Today's and past bookings they may only cancel.

### `callerOwnsBookingId`

A role in this organisation (callerOrgRole not '') is membership here, so these rules do not repeat canAccessOrganization (it would cost most of the expression budget). Rulebook 1.10.0 round 2 §17 (bookingQueryPlan): reads are enforced. Every-booking readers read everything; other managers read the bookings on a job they manage (`projectId` / `locationId`, any spelling of the job id) and their own; operatives only their own. Firestore rules are not filters: each app query names the job (`projectId in [<one job's id spellings>]`) or the person, so the rules can prove every document. Each `in` value costs a job lookup and a query may look up 10 documents, hence one job per query.

### inside an expression (`return personId is string && personId.size() > 0 &…`)

1.12.0 (B3): the caller's alias ids count only on their own company's users document (another company's admin could write their own aliases there).

### `bookingReadAllowed`

Cheap tests first: when the rules cannot prove a query from its filters, they are evaluated document by document against the 1000-expression budget, so a toggle or own-booking match must not pay for a job lookup. 1.11.0 (owner decisions round 3): reads are limited by job kind. A manager with the Projects / Small works toggle reads the bookings whose `jobCollection` is that kind (apps query `jobCollection == <kind>`); a booking without `jobCollection` (written before 1.11.0, until the backfill) is read only by admins, the job's managers and the people it books.

### inside an expression (`return role == 'admin' ||…`)

1.12.0: before `enforcedReads`, every member of this organisation reads every booking (as before 1.10.0).

## `/databases/{database}/documents/organizations/{organizationId}/deletedBookings/{bookingId}`

### inside an expression (`bookingTombstoneAllowed(request.resource.data.coll…`)

1.10.0: the same people who may delete that booking (canDeleteBooking), read as it was before the batch. With the booking already gone, only an admin writes its tombstone.

## `/databases/{database}/documents/organizations/{organizationId}`

### `bookingPersonId`

Rulebook 1.29.0 (§16, §25; lib/canonical/payeOvertime.ts): PAYE overtime. A person's line manager (listed on their users document of this organisation) may apply an approved overtime request to that person's booking, changing only workStartTime, workEndTime, timeSlot, otMultiplierOverride (1–3 in 0.25 steps, or removed) and status to Cancelled — never anything else, never their own booking. Admins already write every booking (canWriteBooking); operatives never write a booking.

### inside an expression (`get(path).data.get('hasNoLineManager', false) != t…`)

1.30.0 review: "No line manager" stored on the person means none (canonical lineManagerIds).

### inside an expression (`!callerHomeIsOperative();…`)

1.31.0: an operative is never a line manager.

### `overtimeCallerIsStaffHere`

Cheap tests first (the 1000-expression budget is shared with bookingWriteAllowed). The caller is an active member of this organisation at manager or admin level (their users document of this organisation, not an operative), with the subscription open.

### `overtimeTextFieldValid`

A clock or slot the line manager writes is short text (an `HH:mm` time, a known slot).

### `overtimeLineManagerBookingUpdate`

1.29.0 review fix: only a booking whose person id is a users id listing the caller as line manager — never one filed under an `operatives` row (its link fields are writable by members, so they cannot grant access).

### `overtimeAdmin` — 1.31.1: merged into `isOrgAdminOrOwner(organizationId)` (same test)

Overtime documents: the person, their line managers and admins of this organisation read them.

### inside an expression (`return canAccessOrganization(organizationId) &&…`)

The admin test first: it needs no document, so an admin's whole-collection list is provable.

### `overtimeOwnBookingEditable`

A non-operative person changing their own booking's overtime directly writes its review only where they may edit that booking (canWriteBooking): admins every booking, managers the bookings on jobs they manage.

## `/databases/{database}/documents/organizations/{organizationId}/overtimeRequests/{requestId}`

### `allow create`

The person sends their own, pending, online only (overtimeRequestWriteFields).

### `allow update`

The person withdraws their own pending request; their line manager or an admin (never the person) approves it.

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/overtimeReviews/{reviewId}`

Approved overtime lines, one per person and booking: `{userId}_{bookingId}`.

## `/databases/{database}/documents/organizations/{organizationId}/overtimeReviews/{reviewId}`

### inside an expression (`request.resource.data.userId == request.auth.uid…`)

Their own line: only where they may edit the booking (admins every booking). Someone else's: their line manager or an admin.

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/overtimeReports/{reportId}`

Saved overtime reports: created once by the person, never changed or deleted by an app.

### `payeClaimDayKey`

Rulebook 1.30.0 (§16, §26; lib/canonical/payeClaims.ts, personalSiteAudits.ts): PAYE price work and expenses. The person reads and writes their own; their line managers (listed on the person's users document of this organisation, never an operatives row) and admins of this organisation read them; nobody else. No approval.

### `payeClaimEvidenceAt`

One evidence entry (index i): a map whose path is a file in the person's own claim folder of this organisation (`pattern`), never an SVG. Rules cannot loop and share a 1000-expression budget with the approver and membership tests, so the first 5 entries are checked here and the list is capped at 20; the rulebook readers (parsePayeClaimEvidence with the item's userId) drop any later entry that is not the person's own, so no viewer is ever offered it.

### `priceWorkApproverValid`

The named approver is an active admin or manager of this organisation (their users document here, not an operative), never the person (priceWorkApproverCandidates). Free text is never an id that passes.

### `priceWorkApproverData`

1.30.0 review: an admin, or the manager flag / role and not an operative — a flagless member is not offered (canonical priceWorkApproverCandidates) — active, with a users document naming this organisation.

### `priceWorkItemValid`

1.30.1: a job number (free text) is required on a new item, 1–60 characters (priceWorkJobNumberError); an item stored before 1.30.1 without one stays valid on update, and one that has it keeps 1–60.

### inside an expression (`data.evidence.size() >= 1;…`)

Evidence is required for an expense (EXPENSE_EVIDENCE_REQUIRED_MESSAGE).

### `payeClaimOwnerWriter`

The person themself, active in this organisation (an inactive or lapsed member writes nothing): the `'c'` claim (canAccessOrganization's membership) and orgBillingOpen, without the platform-owner pass. Before 1.110.0 it was `callerOrgRole(orgId) != ''`, taken to stand in for canAccessOrganization; it does not for a company's creator who is not in its `members` map (role '' but 'c'), who could read but not save a personal audit, price work or expense.

### match `/payeClaimReports/{reportId}`

Saved price work / expenses report copies: created once by the person, never changed or deleted by an app.

### match `/personalSiteAudits/{auditId}`

Personal site audits: the owner only — no admin, manager or line manager reads them (§26). A copy attached to a claim is a separate file in the claim folder (storage.rules). 1.110.0: `get` and `list` are split. A get of an audit that does not exist (`resource == null`) is allowed to a member, so the apps' "saved already?" check before a save or Retry is answered "not there" instead of a Null value refusal (owner report 7 Dec: every personal save refused). The list still needs `ownerUserId ==` the caller.

## `/databases/{database}/documents/organizations/{organizationId}/bookings/{bookingId}`

### `allow update`

Only admins and the job's managers write (1.10.0), so a cancelled booking is reinstated only by them. 1.29.0: plus the booked person's line manager applying an approved overtime request (overtime fields only).

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/qualifications/{qualificationId}`

1.12.0 (M3, part): the qualification and skills catalogues are staff only (admins and managers of this organisation, never an operative). A person's own qualification assignments and expiry dates live on their operatives row, which iOS My Qualifications still lets them edit (not changed here).

### match `/settings/{settingId}`

Job types and other org settings (only jobTypes doc is used today). Org members need to sync job types when creating work. Variation log / item docs live here as the iOS fallback. Operatives must not read them.

## `/databases/{database}/documents/organizations/{organizationId}/settings/{settingId}`

### `allow read` — own timesheet documents first (1.43.0, review r318)

`(resource.data.get('userId', null) == request.auth.uid && (request.method == 'list' || settingId.matches('^timesheet_.*'))) || (…the 1.42 condition…)`. A query cannot prove that it never returns a `variations_*` / `variationItem_*` document, so before 1.43.0 the read's first clause (staff for variation documents) refused every operative's own-timesheet query (`userId ==` their uid, or `in [their uid]`). A list cannot test the document id either (measured: `settingId.matches(…)` in the clause refuses the query), hence the `request.method == 'list'` branch; a direct read still requires a `timesheet_` id. To keep the list branch safe, the write rule refuses a top-level `userId` on any non-timesheet settings document (create without one; an update keeps the stored value). Known limit: a legacy non-timesheet document already carrying `userId` = the caller is returned to them by their own query (seeded in the suite as `variations_J2`); both apps keep only `timesheet_` ids.

`timesheetOwnerKeepsSubject` (review r318): adding a missing `userId` needs `settingId` to start `timesheet_{that id}_` — before, an operative could claim another person's legacy sheet stored without `userId` by writing their own uid into it (privatePay on or off).

Static compile cost 234,014 (main) → 234,098 (+84); emulator type check 0 issues. A failed history query on web now shows "Couldn't check older timesheets — try again." with Retry (no blank new sheet). Under `RULES_STRICT_BUDGET=1` the suite's operative list denials are refused by the 1,000-expression limit — the same as on the 1.42 rules (measured), not a new refusal.

### `isOwnTimesheetSettings`

Doc id is timesheet_{userId}_{unix} (userId may itself contain underscores). Prefer stored userId; fall back to id prefix timesheet_{auth.uid}_. matches() is whole-string — the .* is required.

### `timesheetSubjectUid`

Whose timesheet: stored userId, else the incoming one on create.

### `timesheetIdIsCallers`

Rulebook 1.30.2 (lib/canonical timesheetWriterIsReviewer, personIdSet): every id the caller goes by — their uid, and the `formerUserIds` / `sameEmailUserIds` on their own users document (never self-edited, selfUpdateKeepsIdentityLinks).

### `timesheetSubjectIsCaller`

The sheet's `userId` (stored, else incoming) is one of the caller's ids.

### `timesheetCallerIsSubject`

The caller is the sheet's subject for the reviewer test: their id is the `userId`, or the doc id prefix names them (isOwnTimesheetSettings) — either one makes them never the reviewer.

### `timesheetOwnerKeepsSubject`

The owner never re-attributes a sheet: an incoming `userId` is one of their own ids, and an update keeps the stored one (a legacy sheet without one may gain the caller's).

### `timesheetSelfSignedOwnerWrite`

The self-signed owner's write: the sheet is theirs by its `userId` (timesheetOwnerKeepsSubject, checked first, leaves only the caller's own ids there), the doc id names that same subject, and the subject is self-signed. The prefix alone never grants it.

### `isTimesheetReviewer`

Admins, or the subject's line manager (their own id, or a former invite id on users/{auth.uid}.formerUserIds — lib/canonical/userTimesheetAccess.ts). 1.30.2: never the subject themself, admins and the Super Admin included (before it an admin was the reviewer of their own sheet and could counter-sign it); their own write is the owner's (canWriteTimesheetSettings).

### `timesheetReviewerOfOthers`

Admins or the subject's line manager, for a sheet that is not the caller's (callers test that first).

### inside an expression (`!callerHomeIsOperative() &&…`)

1.31.0: an operative is never a line manager (no rights carry over on a level change).

### inside an expression (`lineManagerIdList(get(/databases/(default)/documen…`)

1.12.0 (B3): former ids only from the caller's own company's users document.

### `timesheetManagerFieldsUnchanged`

Manager counter-sign and export (timesheetSignOffWriteFields role 'manager', timesheetExportWriteFields). The owner resends them unchanged on every save.

### `timesheetEmptyish`

Reviewer-only parts (lib/canonical/timesheetEntryReviews.ts). Rules cannot walk arrays, so manager decisions on price work and expenses live in the `extraEntryReviews` map, not in the owner-editable entry rows. `managerNote` is the owner's "Note to manager" and stays theirs.

### `timesheetOwnerLeaves`

Unchanged (missing and an empty map are the same), so a full resend passes.

### `timesheetSubjectSelfSigns` — 1.31.1: removed (unused)

lib/canonical timesheetSelfSigned (rulebook 1.28.0): the owner writes the approved snapshot only when the sheet is self-signed — the organisation's Super Admin (its creator, or a super admin users document of this organisation), or an active admin of this organisation with Timesheet self-sign on, line manager or not. Having no line manager no longer self-signs anyone. 1.30.2: the toggle is read for this organisation (orgSelfManageFlag: the users document of this organisation, else the membership here).

### `timesheetOwnerReviewFieldsUnchanged`

The owner never writes line reviews or entry decisions; never writes the approved snapshot (a self-signed owner passes canWriteTimesheetSettings before this); and cannot change their price work or expenses once the line manager has signed.

### `canWriteTimesheetSettings`

1.30.2: the subject writes their own sheet only here. A self-signed subject (timesheetSubjectSelfSigns) may write the whole sheet: their signature completes it, the snapshot is theirs, and an iOS build from before 1.30.2 saves a self-signed admin's own sheet as the reviewer's (sign-off fields, `extraEntryReviews`). Anyone else — an admin with Timesheet self-sign off included — leaves the sign-off and export fields, the review maps and the snapshot alone.

### inside an expression (`return isPlatformOwner() || (timesheetCallerIsSubj…`)

The subject test runs once (the 1000-expression limit), and an ordinary owner save never reads the self-sign toggle.

### inside an expression (`return isPlatformOwner() || (timesheetCallerIsSubj…`)

The owner deletes only an unsigned sheet filed under them (no self-signed exception: no app deletes one).

### `isMemberWritableSettingsDoc`

Per-job deadlines and the legacy health & safety copy: operatives update their own deadlines and sign toolbox talks, so any member writes these.

### `canReadTimesheetSettings`

1.13.0 (Q1): with `privatePay` on, a timesheet is read by the person, their reviewers (line manager, admins) and a manager with operatives access for an operative's sheet (`canViewPayOf`).

### `allow create, update`

Everything else (jobTypes, tradeTypeInventory, variationTrades, variation logs, and any new company-wide setting) is admins and managers only. Operatives never write it.

## `/databases/{database}/documents/organizations/{organizationId}/managers/{managerId}`

### `allow create, update`

A manager's pay is changed by admins only (never by the manager or another manager). 1.12.0 (H3): a new row is staff only (a job form adds the row for a manager it names); an existing row's email changes by admins only.

## `/databases/{database}/documents/organizations/{organizationId}/notifications/{notificationId}`

### `actorUserIdValid`

Rulebook §13: `actorUserId` (who caused the row) is optional; when present it is the signed-in user, so nobody can silence another person's push by naming them the actor.

### `notificationRecipientIsMember`

Rulebook 1.12.0 (H4, organizationMemberActive): a row is addressed to a member of this organisation — a key of its members map, its creator, a users document of this organisation, or a person with a membership here. Never a uid from anywhere on the platform, and never a row without `userId` (§13: not an inbox row).

### `allow read`

Inbox queries userId == signed-in user. Fan-out create stays org-member.

## `/databases/{database}/documents/organizations/{organizationId}/materials/{materialId}`

### `allow update`

The status branch goes first: it fails fast on any other field, and the rule stays under the 1000-expression limit when a Send status write carries write metadata (1.9.0).

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/holidayBookings/{bookingId}`

Annual leave. A requester asks (status 'pending') or asks to cancel (cancellationRequestedAt / cancellationRequestedByUserId); only an admin or the requester's line manager decides (status 'approved' / 'rejected', approvedByUserId, approvedAt, decisionNote). When the requester has no line manager, or the row has no users document (legacy operativeId-only row), an admin decides (never any manager). People who book their own leave (lib/canonical canSelfBookAnnualLeave: annualLeaveSelfBook outside operative mode, or the organisation's Super Admin — rulebook 1.28.0) save it approved. Both apps resend every field with setData merge, so decision fields count only when the value really changes (null, missing and a sub-second timestamp round-trip are the same).

## `/databases/{database}/documents/organizations/{organizationId}/holidayBookings/{bookingId}`

### `hbIsAdmin`

Members-map admin first (one get), then the users-document admin of this company. 1.13.0: every rule here passes canAccessOrganization first (billing included), so these skip it.

### `hbIsStaffManager`

Staff (lib/canonical/staffAccess.ts isStaffAccount): admin of this company, or a manager not in operative mode. Membership is already checked by canAccessOrganization on every rule below.

### `hbCallerIsOperative`

The caller's own users document says operative mode (no document: not operative). 1.11.0: an admin has no operative mode (permissionLevelOf), so a stray flag on an admin does not count.

### `hbCanDecide`

lib/canonical/leaveRequests.ts canDecideLeave: never the requester's own request (admins included). The requester's line manager; otherwise an admin not in operative mode. With no line manager (legacy data) the request waits for an admin — never any manager (rulebook 1.3.0). 1.31.0: an operative is never a line manager (hbCallerIsOperative), even with an old id stored on the request.

### `hbCanDecideBeforeAndAfter`

hbCanDecide(resource.data) && hbCanDecide(request.resource.data), with the admin test evaluated once (1.13.0: keeps the update under the 1000-expression limit once the billing test is in canAccessOrganization).

### `hbCallerSelfBooks`

lib/canonical canSelfBookAnnualLeave (rulebook 1.28.0): the self-book flag (Annual Leave Management) outside operative mode, or the organisation's Super Admin (callerIsSuperAdminOf: its creator, or a super admin users document of this organisation). Having no line manager never self-books anyone, admins included (their request waits for the other admins). 1.30.2: the flag is read for this organisation (orgSelfManageFlag: the users document of this organisation, else the membership here), never the caller's users document of another company.

### `hbOwnerShapeAllowed`

A request (pending, no decision) or, for a self-booker, their own approved booking.

### `hbKeySame`

Only a key that really changed is compared (null, missing and a sub-second round-trip are the same).

### inside an expression (`(hbDecisionUnchanged(changed) && hbDatesUnchanged(…`)

Ask to cancel (or withdraw that ask), or any edit that leaves decision and dates alone.

### inside an expression (`((resource.data.get('status', null) == 'pending' |…`)

Edit a pending request, or a self-booker edits their own booking.

### inside an expression (`(hbIsRequestShape(request.resource.data) && hbIsSt…`)

A manager on the Team screen books a request for someone with a line manager: it waits there.

### `allow delete`

Approving a cancellation (or a Team-screen removal, or an admin cleanup) deletes the row: only someone who may decide this person's leave (hbCanDecide: never their own, admins included). The requester may withdraw a pending or declined request; a self-booker may remove their own.

## `/databases/{database}/documents/organizations/{organizationId}`

### `managerMayChangePayOf`

Pay change on another path than users/{uid}: the person never changes their own pay (lib/canonical/payAccess.ts canChangePersonPay; payRate.ts reads rate history first, then the live profile). Admins, the platform owner, or a manager with operatives access for an operative in this company (managerMayManageOperative, the same test as canManagerUpdateOperativeProfile). Cheapest tests first: the 1,000-expression limit.

### `canChangePayOf`

A manager-with-operatives write implies membership: the caller's users/{uid}.organizationId is the subject's, which is this company. Admin of this company is checked members map first.

### `payUserPath`

Rulebook 1.13.0 §8 / §16 (Q1, lib/canonical canViewPersonPay): who may see a person's pay — rates, pay basis, employment type, rate history, timesheets and invoices. `subjectId` is a users id, or an operatives row id for a catalogue operative with no account. Admins of this organisation; the person (their uid, or a users document on their signed-in email); their line manager (listed on their users document; the caller is a current member); a manager with operatives access, for an operative of this company; for a catalogue row, admins, operatives managers and the person on its email. The platform owner too.

### `payRowLinkText`

Rulebook 1.27.0 §8 / §16 (owner decision 7, lib/canonical catalogueOperativePaySubjects): a catalogue operative is an operatives row with no app account — no users document of its id (the callers check), no stored `linkedUserId` / `userId` / `uid`, and no email claim of this organisation (`userEmails/{email}`) on its email. Managers with operatives access read a catalogue operative's pay profile and rate history; an operatives row that belongs to an account is read through that account (canViewPayOfUser), never through the row.

### `canViewPayOfAsMember`

The non-admin half of canViewPayOf, for rules that already checked membership and admins (it keeps them under the 1000-expression limit).

### `canChangePayOfSubject`

Writes: `canChangePayOf` for a users subject; for a catalogue row, admins and operatives managers (not their own row).

## `/databases/{database}/documents/organizations/{organizationId}/payProfiles/{subjectId}`

### `allow list`

A whole-collection query is for admins (and the platform owner); everyone else reads one document by id.

### `invitedPayCopyFields`

Rulebook 1.27.0 §8 / §11 (owner decision 6, lib/canonical invitePayProfileCopyWrite): while `privatePay` is on, the person accepting an invitation creates their OWN pay profile once, as an exact copy of the pay profile of their invitation's placeholder. The rule checks: the document is the caller's (`subjectId` is their uid) and does not exist yet (create only, never update); `privatePay` is on for this organisation; the email claim `userEmails/{token email}` still names a pending placeholder of this organisation on the same email (`inviteClaimIsPendingPlaceholder`, the test the invitee's own users create uses), which is not the caller; `payProfiles/{placeholderId}` exists; and every pay field written equals that profile's (a missing field stays missing or null). So nobody can set or raise their own pay: they can only take what an admin or operatives manager wrote for their invitation, before the claim moves to their account.

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/operativeProfiles/{userId}`

Mirror of users/{userId} pay and line manager (iOS saveOperativeProfileMetadataFallback, web saveUser). iOS reads it over users/{uid} on roster load. Anyone in the company may touch only the id and write stamps; pay, line manager and employment fields are canChangePayOf. Only keys whose value changes count, so a resend of the same values passes.

## `/databases/{database}/documents/organizations/{organizationId}/operativeProfiles/{userId}`

### `allow read`

1.13.0 (Q1): with `privatePay` on, only the people who may see this person's pay.

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/operativeDayRateHistory/{entryId}`

Effective-dated pay rows { userId?, operativeId?, dayRate, payBasis?, effectiveAt, createdAt }. userId names a users document; an operativeId-only row is an operatives/{id} record. Never a row about the writer themselves (unless an admin, who may already set their own pay on users/{uid}). Rows are not re-pointed at another person.

## `/databases/{database}/documents/organizations/{organizationId}/operativeDayRateHistory/{entryId}`

### `rateRowOperativeIsCaller`

The operatives row is the caller's own when its email is the signed-in email.

### `managerMayRecordOperativeRow`

Manager with operatives access in this company, for an operatives row that is not theirs.

### `canViewRateRow`

1.13.0 (Q1): with `privatePay` on, a row is read only by those who may see its person's pay. A query by anyone but an admin must name the person (`userId ==` or `operativeId ==`).

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/acceptedBookingClashes/{clashId}`

Accepting a clash is a staff warning decision (lib/canonical/staffAccess.ts canViewStaffWarnings, scheduleSources.ts acceptedClashWriteFields): admins and managers only, never operative mode.

## `/databases/{database}/documents/organizations/{organizationId}/acceptedBookingClashes/{clashId}`

### `allow delete`

Un-approving a clash: the same staff who may accept it.

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/warningResolutions/{resolutionKey}`

Approved or dismissed warnings (lib/canonical/scheduleSources.ts warningResolutionWriteFields). Document id is the warning's resolution key. Undoing an approval deletes it.

## `/databases/{database}/documents/organizations/{organizationId}/warningResolutions/{resolutionKey}`

### `allow create, update`

Approving or dismissing a warning is staff only (canViewStaffWarnings): admins and managers.

### `allow delete`

Un-approving: the same staff who may approve, whoever approved it (rulebook 1.2.0 decision 5).

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/dismissedWarnings/{dismissKey}`

Dismissed warnings (expired qualifications). Document id is the canonical dismiss key.

## `/databases/{database}/documents/organizations/{organizationId}/dismissedWarnings/{dismissKey}`

### `allow create, update`

Rulebook §16 / 1.9.0: only admins and managers dismiss a warning (the same staff who accept clashes).

## `/databases/{database}/documents/organizations/{organizationId}`

### match `/fileReports/{reportId}`

Report a problem with this file (lib/canonical/fileReports.ts). Anyone in the organisation files a report as themselves; only admins and the platform owner read and close them. Reports are never deleted.

### match `/variations/{variationId}`

Variations are not covered by the read-only catch-all below. Admins and managers read and write every job. Operatives never do. Hard delete is denied; rows are soft-deleted.

### match `/{collection}/{document=**}`

Unknown subcollections: allow org-scoped read fallback only. Keep writes explicit per known subcollection rules above.

## `/databases/{database}/documents/organizations/{organizationId}/{collection}/{document=**}`

### inside an expression (`!(collection in ['projects', 'smallWorks', 'bookin…`)

1.10.0 round 2: job and booking reads are enforced above (§17); never re-opened here.

### inside an expression (`!(collection in ['payProfiles', 'operativeDayRateH…`)

1.13.0 (Q1): pay and timesheets have their own read rules (canViewPayOf); never re-opened here. `settings` also stops re-opening variation settings to non-staff (its own rule already refuses them).

### inside an expression (`!(collection in ['overtimeRequests', 'overtimeRevi…`)

1.29.0: overtime requests, reviews and reports are the person's, their line managers' and admins' only.

### inside an expression (`!(collection in ['priceWorkItems', 'expenseItems',…`)

1.30.0: price work, expenses and their reports have their own read rules; personal site audits are the owner's only.

## `/databases/{database}/documents`

### match `/productFeedback/{suggestionId}`

Shared product ideas board — every signed-in organisation can read and submit. The owner console (info@projectplanner.us) can hide, merge, and write private notes.

### match `/platformConfig/{id}`

Rulebook 1.12.0 (§18, appUpdateRequired): `platformConfig/app` { minimumIosBuild, minimumWebVersion? } is read before sign-in (the forced-update gate), so anyone reads it; the rest (toolbox library) stays signed-in. Only the platform owner (verified token email) writes.

### match `/interestRegistrations/{id}`

Interest registrations are created only by the website Admin API. Clients cannot write this collection.

### match `/emailSuppressions/{email}`

Marketing suppression list. Admin API only — no client reads or writes. There is no root catch-all; this match is explicit so the collection is never world-readable.

## 1.55.0 revisions

Rulebook 1.55.0 §8 / §16: timesheet revisions, on top of 1.54.1 (`timesheetIdNames`, `timesheetSubjectFiled` and the
exported-sheet freeze, which at head is inlined in the settings write rule and tests `tsExportedIn`). In
`match /settings/{settingId}`:

- `tsRevCreate()` — the only way to create a document `timesheet_…_rev{N}` (the allow sends every create of such an id
  there and nowhere else). Keys are exactly the copied fields (`TIMESHEET_REVISION_COPIED_FIELDS`), the revision fields
  and write metadata; `revision` is an int 1–99; `revisionOf` is an original id (no `_rev`); the document id is
  `revisionOf + '_rev' + revision`; `previousVersionId` is the original (N = 1) or `_rev{N-1}`; `revisionCreatedBy` is
  the caller and `revisionCreatedAt` the request time; the id names the `userId` written (`timesheetIdNames`: a revision id `timesheet_{uid}_{stamp}_rev{N}` has the person's id as its second part, so the split
  comparison accepts it). The previous version must be exported by the 1.54.1 leftover rule
  (`tsExportedIn(prev)`) — so a second open revision is impossible — and every copied field must equal it
  (`!d.diff(prev).affectedKeys().hasAny(copied)`), so the person can never create a revision with self-approved reviews
  or changed entries. `payrollLineReviews` is the exception (owner decision 16 Nov, finding 6 = a): the create's map must
  be the previous version's, or a part of it (`nr.diff(pr)` has no added or changed keys) — labour decisions on changed
  bookings are dropped, never added or altered — and when the caller is the subject (`tsIdIsCallers`) it must be exactly
  the previous version's (final review of #344, M1). The caller is the subject (`tsIdIsCallers`) or a reviewer of the subject (`tsReviewer`). One
  `get` (the previous version).
- The revision update / delete checks (inlined as the guard of the settings write rule,
  evaluated after the write checks: `BODY ? GUARD : false`, so a refused write never pays for it) — on every update and
  delete of a revision: its revision fields never change; the subject never changes
  its `priceWorkEntries`, `expenseEntries` or `lateExtras` (review of #344: a probe raised a copied expense from £20 to
  £2,000 — after export, corrections go on the next timesheet); an unexported revision is deleted only by a reviewer,
  never the subject — and the platform owner, whose `isPlatformOwner()` branch of the write rule allows any timesheet
  write or delete, may delete a revision too (exported or not; before the final review only a reviewer could). The id test is `_rev[1-9][0-9]?$` (1–99, as `parseTimesheetRevisionDocId`). An exported revision, like the exported original, is frozen by the 1.54.1
  freeze (`tsExportedIn`; only `updatedAt/By/From` and `exportedAt` resent within a second), and an exported sheet is
  never deleted by the subject or reviewer delete branches.
- The ordinary path (any `timesheet_` id that is not a revision id; final review of #344, L3): an id ending `_rev` + digits
  that is not `_rev1`–`_rev99` is refused, and no create or update writes `revisionOf`, `revision`, `previousVersionId`,
  `revisionCreatedBy` or `revisionCreatedAt` (`request.resource.data.keys().hasAny(…)`). One regular expression on an
  ordinary id.
- Expression budget: the owner's review-field check computes the written keys once (`tsOwnerReviewFieldsUnchanged`,
  `let written = writtenKeys()`, as main already did). With the guard evaluated before the
  write checks and that helper folded into its caller, two refusals on main's paths reached the 1,000-expression limit
  under `RULES_STRICT_BUDGET=1`; at head the strict refusals are main's 5.
- Byte budget (148,480): the settings match's older helpers were renamed `timesheet…` → `ts…` (`timesheetSubjectFiled`
  and `timesheetIdNames` keep their names); the 1.54.1 export test became `tsExportedIn(d)` (same logic, reused for the
  previous version), and the single-use helpers (the export freeze, the owner's subject and self-sign tests) were
  inlined into their one caller; the read rule's inner own-sheet block that its
  first clause already covers was removed (a read never has `request.method == 'create'`, and `resource.data.userId ==
  uid` on a `timesheet_` id is already allowed by the first clause); the variation and deadline / health & safety id
  tests became one regular expression each (`matches` is a whole-string match). No allow/deny change from those.

## 1.54.2 — a read of a missing timesheet (hotfix, 16 Nov)

With `privatePay` on, `settings/timesheet_*` reads by anyone who is not the id's own person or an admin went through `timesheetSubjectUid()`, which on a read of a document that does not exist fell through to `request.resource.data` — undefined on a read ("Property resource is undefined on object", plus the 1,000-expression limit on the error path). A line manager's read of a report's not-yet-created sheet was refused, and web's candidate reads (several ids in parallel) failed the whole load. Fix: `timesheetSubjectUid()` returns the person the id names (`settingId.split('_')[1:size - 1].join('_')`) when `resource == null && request.method == 'get'` (only a get of a missing document; creates still read `request.resource`, an existing sheet without `userId` is unchanged), and the read allow decides `resource == null && settingId.matches('^timesheet_.*')` on its own branch, so no term dereferences the missing document. Do not test `request.resource == null` on a read: the emulator answers "Property resource is undefined" (measured). The separate branch also turns the 1.13.0 Q1 colleague denial into a logical one under `RULES_STRICT_BUDGET=1` (6 → 5). Measured: static cost 231,835 → 234,997; 147,533 → 147,978 bytes; type check 0 issues; every suite passes on a fresh emulator per suite. Known limit, unchanged: an EXISTING legacy sheet stored without `userId` is still refused to a line manager with `privatePay` on (the subject comes from `request.resource` there); web would then fail that load too.

### 1.55.0 on top of 1.54.2

- The 1.54.2 missing-document read branch is kept as merged, with the settings match's renamed helpers (`tsUid`, `tsReviewer`). `tsUid()` on a `get` of a missing document drops a trailing `_rev{N}` (1–99) before taking the person from the id, so a revision id that does not exist yet (`timesheet_{uid}_{stamp}_rev{N}`) is read by the same people as its original (tests in `tests/timesheetMissingRead.rules.test.ts`).
- Byte budget (148,480, unchanged): `tsId()` / `tsOwn()` replace the repeated `settingId.matches('^timesheet_…')` tests, and the multi-line bodies of `tsReviewer`, `tsSame`, `tsSameInstant`, `tsOwnerLeaves`, `tsIsSubject` and two `&&` chains in the write allow are joined onto fewer lines. No allow/deny change.


## 1.59.0 deletedPeople and compile-cost offsets

- `organizations/{orgId}/deletedPeople/{id}` (rulebook §11, §16): create only in the batch that deletes `users/{id}` (a users document of this organisation by `homeOrgIs`, `!existsAfter`) or `organizations/{orgId}/operatives/{id}` / `managers/{id}` — so the delete rules decide who may write it (admins; an operatives manager for an operative; the record never widens who may delete). Exact shape and tied to the deleted document (`formerCreate`, review of #370 M1): email '' or the document's, display name one of the document's names, ids only the document's own (`formerUserIds` / `sameEmailUserIds`, or a row's `linkedUserId` / `userId` / `uid`). Read: admins and managers (`callerOrg(…)[0]`, billing open). No update or delete; excluded from the catch-all read (its collection list is now one `in` list). Note: the users delete rule accepts only a document whose `organizationId` is the exact id, so `homeOrgIs` here only ever sees that form.
- `organizations/{orgId}/materialContacts/{email}` (§16, review of #370 L2 / S2): create only, by admins and managers, with only `firstSentAt` = the request time; read by admins and managers (billing open); no update or delete; excluded from the catch-all read.
- Re-review of #370: (S1) on the row path and for a users document with `passwordSet` not true, the record needs `callerOrg(…)[0] == 'admin'`; (N1) text fields go through `formerText` (non-text → ''); (N2) id lists through `formerIds` (non-list → []). Static compile cost 233,336 (live 234,858); 150,099 bytes.
- Offsets (no allow / deny change): `managerRowIsCaller` folded into `jobListsCaller` with a lazy `let row` path (it had one caller); redundant parentheses removed in `lineManagerIdList` and `homeOrgIs` (`&&` binds tighter than `||`, the ternary is lowest). Review of #370: 169 redundant parentheses around `&&` operands of `||` removed across the file (`(A && B) || C` → `A && B || C`; `&&` binds tighter). Static compile cost 234,858 (live 1.55.1) → 232,856; bytes 148,367 → 149,648 (`firestoreRulesMaxBytes` raised to 150,528). Emulator type check 0 issues; strict suites: the same 5 budget refusals as main. Strict suites: the same 5 budget refusals as main; emulator type check 0 issues; in-process compile time within noise of main (1.42 s vs 1.48 s, min of 7, warm).

## 1.64.0 — allowlists instead of denylists (17 Nov)

Why: an emulator audit of main d3927045 found write paths guarded by denylists, or by `diff().changedKeys().hasOnly(...)`. `changedKeys()` lists only keys present on both sides with a different value, so a key that is **added** or **removed** passes any `changedKeys` list. Proven attack: an Operatives manager deletes `passwordSet` from a signed-up operative (a removal, not a change), after which the line-manager lock for signed-up people no longer applies and they change the line manager. Every tightened path now uses `affectedKeys()` (added + removed + changed) or, on a create, `keys().hasOnly(...)`. `affected()` is `request.resource.data.diff(resource.data).affectedKeys()`.

Paths (each has attacks, an extra-key sweep and positive app shapes in `tests/privilegeEscalation.rules.test.ts`):
- `users/{uid}` Operatives-manager update (`phone` added to the key list: the app writes it beside `mobileNumber`): `affected().hasOnly([...])` replaces the `hasAny([...email...])` denylist + `changedKeys().hasOnly([...])`.
- `users/{uid}` own update (non-admin, `selfUpdateKeepsManagedFields`): an allowlist of profile keys plus the keys the 1.31.1 checks pin to their stored value. Keys an app writes back unchanged are not in `affected()`, so an older full merge still passes. `passwordSet` and `accountConfirmed` only ever to true. `employmentType` compares raw (a missing value stays missing; before, both sides defaulted to `'paye'`, so adding `paye` passed).
- `organizations/{orgId}` create: `orgCreateShape` (keys, creator, members, billing, subscription). The old create only required `members[caller] == 'admin'`.
- `holidayBookings` create: ownership by `userId` (an `operativeId` is the owner only when `userId` is empty).
- `notifications`: create key list, `isRead == false`, `actorUserId == caller` (default for the three scheduled types is the caller, so they may omit it); update `affected().hasOnly(['isRead','readAt', metadata])` by the addressee or an admin (the admin path is kept, narrowed to the same keys). `push_test` names its sender as actor (both apps do).
- `operatives` / `managers`: update staff only; an operative's own row (row email = token email) qualifications, plus the name / phone / trade their own profile save copies onto it (iPhone `UserStore`). The operatives update was restructured as `typed && (privileged ? gate : true) && who && payStaysPrivate && metadata`; before, the `who && payStaysPrivate && metadata` tail was written in both branches.
- `tasks`: one `create, update` allow with a `resource == null` ternary (not `request.method`, see "1.33.1 notifications crash").
- `accountConfirmations`, own `userEmails` claim (`userEmailClaimerTied`), `productFeedback`, `productFeedbackComments`, `productSessions`.

Compile-cost offsets (no allow / deny change): the `users` `get` and `list` allows had identical conditions and are one `read`; the invite self-create block (`request.auth.uid == userId ? (...)`) was written twice in the create rule and is now evaluated once: `A ? (invitationId != '' || privilegeCreateTyped) : (invitationId == '' && privilegeCreateTyped && (rest))`, the same truth table; the notification update no longer evaluates `isOrgAdminOrOwner`.

Measurements: see the PR body (static compile cost, bytes, type check, suites, strict budget). Bytes: the key lists are new text with no comment left in `firestore.rules` to move, so `firestoreRulesMaxBytes` is raised to the next KB; the static compile cost (what Google's compiler limits) is below main.

### 1.64.0 addendum — `reportChecks` and the users-create ternary

- `organizations/{orgId}/reportChecks/{reportId}` (web #391, rulebook 1.65.0): `allow read: if isOrganizationAdmin(organizationId)` (claims admin and `orgBillingOpen`), `allow write: if false`, and listed in the catch-all exclusion so the member-wide read never re-opens it.
- The users create first used the invite self-create block as a **ternary predicate** (`A ? X : Y` where `A` is itself a nested ternary). On the emulator an admin's users create carrying a server timestamp then hung (`methodTernary` "users admin create: hang", the 1.33.1 crash class). It is now `A && X || (Y)` with `A` written once: same decisions, same compile cost, answers. Wrapping `A` in a function instead raised the static compile cost by about 3,100, so it is inlined.
- Owner console A4 (`adminAuditLog`): create only, in its shape, by the owner as `actorUid`; never updated or deleted (comment moved here from firestore.rules in 1.64.0).

### 1.64.0 — review of #392 (18 Nov)

- `isActive` / `hasNoLineManager` on a person's own update compare the exact stored value (`next.get('isActive', true) == prev.get('isActive', true)`); `truthyBool` let `null` / `0` through while the auth claims treat only exactly `false` as inactive.
- `employmentType` compares with a `0` default, so adding `employmentType: null` is a change.
- Tasks (`taskTidyOnly`): an operative's save (`taskWriteFields` against the stored task) may also carry the reader's tidy form of a task saved before 1.8.0: the same priority in another case (or `Normal` for an unknown word), trimmed text, the document id, and the items with derived ids (never more items than stored). Re-review: items only when the stored items have no ids (first and last checked) and their number is unchanged; otherwise they must be unchanged. Known limit: on such a legacy task, item titles are not compared one by one (a list cannot be walked).
- Operatives manager: may remove `utrNumber` / `vatNumber` (added or changed is refused).
- Not narrowed: scheduled-type notices (apps write them for other people) and the own `ppIdeas` copies (a map of ideas cannot be walked).

### 1.64.0 — re-review of #392 (18 Nov)

- The pins on `isActive` / `hasNoLineManager` run before the admin / non-admin split in `selfUpdateKeepsManagedFields`, and on the admin's own path in `userUpdateAllowed`, so a deactivated admin cannot reactivate themself either.
- Leave create no longer checks `operativeId` beside the caller's own `userId` (back to main): iOS sends it upper-cased and `callerOwnsBookingId` looks rows up with the exact case.
- Compile-cost offsets, no allow / deny change: `callerOrg`, `callerHomeFlags` and the home organisation claim read the token with one nested `get([...], default)` instead of chained `get`s (the same default at every missing step, as `orgBillingOpen` since 1.52.0).
- Known limit (third review): the tidy check reads only the first and last stored item for an `id`. A pre-1.8.0 task whose items are only partly without ids cannot be completed by an operative (the tidied items differ from the stored ones and the check refuses them); a manager or admin completes it.
- The nested `get(['pp', 'o', org], default)` (and `['pp', 'u']`, `['pp', 'h']`) is the same as the chained `get`s only because the claims function always writes `pp` and `pp.o` as maps (and `pp.u` as a list). `authClaimsForPerson` / `parseAuthClaims` are pinned to that shape by a unit test in `lib/canonical/authClaims.test.ts`; a change to the claims shape must revisit these reads.
- Own line manager: an admin, the Super Admin included, cannot change their own `hasNoLineManager` (§8, §11). The apps should hide or lock the line-manager picker on your own profile (follow-up for web Edit User and iOS).

## 1.73.2 — Phase B: operatives read only their own leave (23 Nov)

`holidayBookings` `allow read`: `canAccessOrganization` and, only when the caller's claims role here is `operative` and `operativeOwnLeaveOn(organizationId)` (`platformConfig/app.operativeOwnLeave == true` or the id in `operativeOwnLeaveOrganizationIds`), the record's `userId` is the sign-in email (without case) or `callerOwnsBookingId(userId)` / `callerOwnsBookingId(operativeId)`. The role test comes first, so admins and managers pay no extra lookup; the switch costs one `platformConfig/app` lookup for operatives only.

- `holidayBookings` is added to the organisation catch-all's exclusion list: before 1.73.2 the catch-all (`/{collection}/{document=**}`) also granted every member a read, so narrowing the collection's own rule alone changed nothing (found by the new suite).
- The apps' query (`leaveQueryPlan`: one `or` of `userId in` and `operativeId in`) is evaluated per disjunct. Lookups: the organisation (billing), `platformConfig/app`, the caller's users document (former / same-email ids) and one `operatives/{id}` per row id that reaches the row branch. Measured on emulator 1.22.0: up to seven row ids pass with 14 ids in total; eight are refused by the 10-lookup budget (known limit, owner decisions 1.73.2). **Fixed in the same release (owner 23 Nov):** probe with every id an `operatives` row (home company, and a member from another company): 7 row ids in one query pass, 8 are refused (evaluation error, the budget), so the rule's own lookups are 3; `OWN_LEAVE_IDS_PER_QUERY` is now 6 (one lookup spare), so `leaveQueryPlan` chunks into 6-id queries and an operative with 10 or 14 rows reads all their own leave (suite cases). With 14 per query the 10- and 14-row cases fail. Former and same-email ids on the caller's users document cost no lookup; an id that is neither (not one of theirs) is refused.
- Static compile cost 228,188 → 228,987 (+799: `callerOwnsBookingId` is inlined twice); 155,745 → 156,587 bytes (budget 156,672, not raised; the rule's comment lives here). Writing out `hbCallerIsOperative` would save 63 and was left as it is.
- Offsets (independent review, no allow / deny change, no new `let` over a document): `invitationOpsManagerWrite` regrouped so delete and the non-privileged update share one `invitationSentByCaller(resource.data) && invitationIsOperativeOnly(resource.data)` (each method evaluates the same checks as before, none more); `overtimeLineManagerBookingUpdate` reaches `callerLineManagesUser(person)` from one place (`collection != 'bookings' || <valid person> && exists(users/person) ? callerLineManagesUser(person) && <not a ghost on bookings> : bookings && <valid person> && callerLineManagesRowPerson(person)`); `tsReviewer` binds `tsUid()` once (`let u`, already evaluated by the `hp0` path). Result: static compile cost 228,188 (main) → **226,799** (−1,389 below main; −2,188 against the unoffset branch); bytes 156,608 (budget 156,672, not raised). Emulator type check 0 errors; all 27 rules suites pass (475, 1 skipped); `RULES_STRICT_BUDGET=1` on a fresh emulator per suite: 7 refusals, the same as main (none in `leaveOwnRead`).

## 1.83.0 insurance & accreditations

`match /orgCompliance/{docId} { allow read, write: if orgAdminEither(organizationId); }` and `'orgCompliance'` in the
catch-all exclusion (otherwise every member would read the admins' certificates through the catch-all). The new allow
costs about 150 in the static compile cost (`metric.total2`); four redundant parenthesis pairs were removed to pay for
it, with no allow / deny change: `staffFlag` (the ternary inside `truthyBool(...)`), `manageableOperative` (the
`&&` operand of `||`), the overtime request write (`(request.method == 'create') ?`) and the holiday booking write
(`? ((`, `)) :`, the delete branch). 225,015 → 224,995; 156,533 → 156,638 bytes (budget 156,672 unchanged). The rule
checks who writes, not the entry shape (a lean choice: admins already write the organisation document freely); the
readers drop any entry whose file is not in this organisation's `compliance/` folder.

Review of #441 (same version): the rule is now
`allow read, write: if docId == 'documents' && 'c' in callerOrg(organizationId) && orgAdminEither(organizationId) && (request.method == 'get' || request.resource.data.keys().hasOnly(['documents', 'updatedAt', 'updatedBy', 'updatedFrom']))`
— only the one document id, only those top-level keys, no delete (a delete has no `request.resource`), and the `c`
claim so a deactivated members-map admin is refused. To pay for it, 150 redundant parenthesis pairs were removed
across the file with a script that keeps every paren that holds `||`, `?` or `,`, every `!(`, every call, and every
paren whose removal could change precedence; every rules suite passes unchanged. 224,167 static cost (main 225,015),
156,496 bytes. Storage: `allow read, delete` uses `adminLike` (a stray operative-mode admin is still an admin, as
`orgAdminEither`), and `create` needs the object name to start with the caller's uid + `_`.

Merged onto 1.82.0 (24 Nov): main's rewritten `firestore.rules` taken as is, with only the `orgCompliance` match and
the catch-all exclusion added (+220 static cost). To keep below main (225,001), the first 18 redundant parenthesis pairs
the same script finds were removed (no allow / deny change; every rules suite passes): 224,751, 155,533 bytes.

## 1.84.0 headroom (24 Nov)

No allow / deny change. Before → after (`scripts/rules-cost/metric.py` `total2`; bytes of `firestore.rules`):

| | Bytes | Static compile cost |
|---|---|---|
| main 1.83.0 | 155,533 | 224,751 |
| 1.84.0 refactor only | 151,286 (−2.7%) | 219,452 (−2.4%) |
| 1.84.0 with the `clientErrors` rules | 152,856 (−1.7%) | 220,205 (−2.0%) |
| (not shipped) every function refactored | 151,686 (−2.5%) | 200,137 (−11.0%) — refused 17 requests by the 1,000-expression limit |

What changed, in this order (tools in `scripts/rules-cost/headroom_*.py`, run by hand; each step checked with `equiv.py`):
1. `request.resource.data`, `request.auth.uid`, `request.auth.token` and `resource.data` used three or more times in a function are bound once with `let`.
2. A call or member chain written twice or more in a function's return is bound once with `let` (at most 10 lets per function, the compiler's limit).
3. A function with exactly one call site, in another function, is written out in its caller (its lets renamed with the function's initials, e.g. `sccpPlaceholder` from `selfCreateCopiesPlaceholder`); a function with one call site in an allow is written out there when the compile cost falls and the file grows by at most 500 bytes. `orgCreateShape` is kept by name (a test reads it). This removes each helper's own type check as a root (the compiler checks every function on its own as well as at each call).
4. The `{organizationId}` match variable is `{orgId}` (the rulebook already writes `organizations/{orgId}`); the last three comments are below.

**Lets are not free at run time (measured).** An unused `let` that would error does not deny the request (tested on the emulator), but `let` bindings count towards the 1,000-expression limit whether or not the return reaches them: a first build that applied steps 1–3 everywhere (static cost 200,137, −11.0%) refused the admin type-change batch and an own-timesheet write with "maximum of 1000 expressions" (tests 1.12.2 and 1.30.2 cells), and a duplicating variant added 17 strict-suite refusals (invitation accept, ghosts, roster rows, self-update). So steps 1–3 skip every function reachable from the allows of `users/{userId}`, `orgMemberships`, `organizations/{orgId}`, `settings/{settingId}` and `invitations` (123 functions, `scripts/rules-cost/headroom_protected.txt`: the requests closest to the limit), and step 3 never copies a `let` that is used more than once; the strict suite (`RULES_STRICT_BUDGET=1`) is the check. Do not hoist into those without measuring.

**Proof.** `python3 scripts/rules-cost/equiv.py OLD > a; python3 scripts/rules-cost/equiv.py NEW > b; cmp a b` — every allow condition fully inlined (functions and lets substituted, parentheses normalised) is token-for-token identical between main (with `organizationId` renamed) and 1.84.0 without the new `clientErrors` match. A one-token change in either file is reported (checked). Plus: every rules suite on the emulator, `RULES_STRICT_BUDGET=1` (no new 1,000-expression refusal), and the emulator type check (0 issues).

Helpers no longer defined by name (written out in their only caller): `bookingJobCollectionValid`, `copiesInvitedPay`, `hbCallerIsOperative`, `hbRequester`, `hbRequesterExists`, `isStaffMaterialStatusWrite`, `managerMayRecordOperativeRow`, `orgRootSuperAdminRestore`, `overtimeMultiplierWriteValid`, `overtimeReturnPersonOk`, `priceWorkApproverData`, `priceWorkApproverValid`, `rateRowOperativeIsCaller`, `rowPersonLineManaged`.

Comments moved here from `firestore.rules`:
- `tsRevCreate`: 1.55.0 §8 revisions — see "1.55.0 revisions" above.
- `memberNames` write: 1.82.0 (owner correction 24 Nov): a name belongs to this organisation. Its admins, the person, and its Operatives managers (home here: the claims' 'q'; visiting: their membership here) for any operative member of it (home here: an operative users document; homed elsewhere: listed `operative` in `members`).

## 1.84.0 clientErrors (24 Nov)

`match /clientErrors/{errorId}` (root): read `isPlatformOwner()`; create only through `clientErrorValid`: exactly the keys `platform`, `source`, `kind`, `where`, `route`, `build`, `messageKey`, `messageHash`, `organizationId`, `dayIndex`, `createdAt`, `expireAt` (review of #448: no message text — every free-text field is a fixed character class with a length cap, so no sentence, `@` or query fits); `dayIndex` today or yesterday (`math.floor(request.time.toMillis() / 86400000)`); the id `hashing.sha256(request.auth.uid + '|' + string(dayIndex)).toHexString().lower() + '_' + slot 0–19` (at most 20 creates per account per day; no update rule, so a used slot is never rewritten; `_01`, `_-1`, `_20`, upper-case hex refused — tested); `organizationId` '' or `[A-Za-z0-9_-]{1,128}` with `'c' in callerOrg(o)`; `createdAt == request.time`; `expireAt` 29–31 days later. `hashing.sha256` works on the emulator (measured). Suite `tests/clientErrors.rules.test.ts`.

## 1.183.0 — deadlines and a person's own manager bookings (faults 17 and 94, 25 Dec)

- **Deadlines (17):** `anyoneSetting()` in `settings/{settingId}`: `healthSafety_*` is open to every member; `deadlines_*` and `deadlineAssignments` to every member whose claims role here is not `operative`. That is `canManageDeadlines`: a no-flag account (claims role `member` / `other`) has the button, so it keeps the write. Create, update and delete share it.
- **Own manager bookings (94):** `managerSiteBookings` read by `callerRecordId(userId)`: the uid, or at home an id in `formerUserIds` / `sameEmailUserIds` of the caller's own users document (neither is self-writable). Not through an `operatives` row. `callerOwnsBookingId` uses the same function and answers as before.
- `bookingReadAllowed()` lost its collection argument: the own reads are in the two allows that need them, so `subcontractorBookings` stays staff only.
- **Paid for** by joining `payProfiles` create and update, which had the same conditions apart from the invitee's own copy (now `request.method == 'create' && inviteeCopiesOwnInvitedPay()`). Without it the file is 156,780 bytes, over the budget of 156,672.
- **Measured:** 155,804 bytes and static compile cost 218,212, against 156,521 and 219,723 for the published rules (077f442b, 1 Dec) and 156,664 and 219,784 for 1.179.0. Emulator type check 0 issues, no slower than either (`scripts/rules-cost/ctime.py`, 5 runs).
- The joined `payProfiles` rule answers 2,400 writes (nine people and nobody signed in, twelve subjects, `privatePay` off and on) as before.
- Suites: `tests/ownManagerBookings.rules.test.ts` (who reads what, and the website's own listener), `tests/deadlineSave.rules.test.ts` (who saves), `tests/payProfileWrites.rules.test.ts` (who creates a pay record is who changes it).

## 1.183.0 — site audits: who hides, changes and deletes one (P701, P702, 25 Dec)

- **Who:** `callerOrg(orgId)[0] != 'operative'`, as `anyoneSetting()`: a no-flag account (claims role `member` / `other`) is a manager in the apps (`permissionLevelOf`), so it keeps the write. `orgAdminEither` keeps an admin with a stray operative flag.
- **An operative** creates an audit that is shown (`visibleToOperatives` true or missing, as `parseSiteAuditDocument` reads it) and changes one they wrote (`callerRecordId(createdByUserId)`). They cannot hide one, and cannot change its author.
- **An older iPhone** writes `visibleToOperatives: true` with every change its operative author makes, also on a hidden audit. That is let through: refusing it would keep the whole change waiting on the phone.
- **Nobody deletes one** (`allow delete: if false`); no app offered it. The company erase and the Functions use the admin SDK, which the rules do not hold.
- **Reading** is unchanged.
- **Photos (`storage.rules`, no change):** replaced only by their uploader within 15 minutes, deleted by the uploader in that time or by an admin. The report PDF is made on the device and not stored.
- **Measured** together with the change above: 156,277 bytes (budget 156,672) and static compile cost 218,715 (without it 155,804 and 218,212; 1.179.0: 219,784). Emulator type check 0 issues.
- **Order:** publish after the new website is live. The old one still offers "Visible to operatives" to operatives too, and an audit they hide there waits under "Not sent" until the page is loaded again and they press Retry.
- Suite: `tests/siteAuditChange.rules.test.ts` (every refusal by the rule, none by the 1,000-expression limit).

## 1.194.1 — a person's own timesheets and bookings under a login from before (points 23 and 93, 26 Dec)

- **`callerFormerId(id)`**: `id` is in `formerUserIds` of the caller's users document (never self-written: `selfUpdateKeepsIdentityLinks`, `selfCreateAliasesWithin`), `users/{id}` does not exist, and either the company is the caller's home company or `invitedHereAs(id)`: that company's invitations of both logins name it and the same email address. The invitation is found through `users/{id}/orgMemberships/{orgId}.invitationId`, which is written with the accepted invitation (`membershipFromInvitation`) or by an admin of that company, and which the person cannot change. The home company's list alone is no proof in another company. `sameEmailUserIds` is not used.
- **`settings` read**: the conditions of 1.190.0 are asked first, in their order, and `callerFormerId` after them, all joined with `||`. An operand of `||` that raises an error takes nothing away when another one is true; the condition of a ternary that raises one refuses the whole read. So nothing that is stored (a sheet without `userId`, or with a number, a list or a map there; an id that names nobody, such as `timesheet_rev1`; a `formerUserIds` that is not a list; an incomplete invitation) can take a read away that was allowed. Only the reviewer's condition stands behind the new one, in a ternary: `callerFormerId` answers false without an error until `users/{id}` is known to be gone, and then nobody is its reviewer either. (Joined with `||` instead, ten refusals of the suites end at the 1,000-expression limit.) A query has its own clause beside the caller's own `userId`, outside the `variation*` test, which a query cannot prove. A missing sheet is answered for the person its id names, as since 1.54.2.
- **`callerFormerId` takes a real id only**: `formerUserIds` a list, the id text that starts with a letter or digit and has no `/`. An empty or odd entry on the list gives nothing.
- **Lookups and expressions.** A single document may cost 10 lookups, and `exists` and `get` of the same document count as two on the emulator. One sheet in another company needs exactly 10, so three places read once with `get(path) == null` where they had `exists` and `get`: `privatePayOn` (the switches), the `operatives` row in `canViewPayOfAsMember` and the caller's account in `callerFormerId`. Same answers. A function's argument is evaluated again at every use of the parameter, so `callerFormerId` names `personId` once until it is on the list.
- **`bookings` read**: `callerOwnsBookingId(id) ? true : callerFormerId(id)`. A ternary, not `||`: a query for the caller's present ids never pays for the extra lookups. One id in another company takes 9 of the 10 lookups a query may make (organisation, switches, home account, `operatives` row, two memberships, two invitations, `users/{id}`), so the apps ask one such id per query. One booking by its document id is refused there (the `exists` and `get` of one document count as two for a single document, and that is over 10); no app reads one that way.
- Leave, manager site bookings and every write rule are unchanged (`tsUid` reads an id such as `timesheet_rev1` without an error now; that branch is for reading only).
- **Paid for** by two rewrites that answer as before: `staffHere()` for `orgAdminEither(orgId) || isPlatformOwner() || isOrgManagerOrAdmin(orgId)` (12 places), and the `settings` read, whose two branches (a missing and a stored timesheet) are one.
- **Measured** (before the record of the next section): 156,600 bytes (budget 156,672) and static compile cost 218,347, against 156,277 and 218,715 for 1.183.0 and 156,521 and 219,723 for the published rules of 1 Dec (077f442b). Emulator type check 0 issues.
- **Order:** the website may go first. Until these rules are published it is refused the extra ids and reads that as none, as before.
- **Expression headroom** (a list of dummy values added to the read until the limit), 1.190.0 against 1.194.0: a stored sheet read by a line manager, or refused to a colleague or a manager, has the same room; a period without a sheet has less (60 to 400 instead of 160 to 700) and stays inside.
- **Compared with 1.190.0** on the emulator, old rules against new, 20 callers in two companies, four settings of the switches, stored and missing sheets of every shape above, bookings and queries: none of the 32,078 reads that were allowed (of 52,368 asked) is refused now; the only new ones are a person's own logins from before. 27,132 writes, private pay on and off: the same answer each time.
- Suite: `tests/ownFormerLogin.rules.test.ts` (who reads what, the facts it rests on, what was readable before whatever is stored, the queries the apps run, the website's own listener). `tests/timesheetLookups.rules.test.ts`: an operative's query for a former id is now answered.

## 1.194.1 — what a company keeps of a person whose own company is another one (`memberDetails`, 26 Dec)

`organizations/{orgId}/memberDetails/{uid}`, one record per person per company: mobile number, photo, trade, start of employment, annual leave settings and the Timesheets switch (`lib/canonical/memberDetails.ts`, `memberDetailsWrites`). One new block in `firestore.rules`, beside `memberLineManagers`; no condition of another path changed.

- **Read:** every active member of the company, by the general match at the end of `/organizations/{orgId}` (as `memberLineManagers` and `memberNames`). Keep `memberDetails` out of its list of exceptions. Nobody of another company, nobody without an active standing here, nobody while the company's access is closed.
- **Create and update:** an active admin of the company (claims `c` and `E`, access open) every field; the person (`u` = the caller, claim `c`, access open) only `mobileNumber`, `profilePhotoURL`, `profilePhotoUpdatedAt` and the write metadata (`writtenKeys().hasOnly`: added, changed and removed keys alike), so replacing the record is refused when that would take one of the company's fields away. Both: `users/{u}` exists, so nothing new is kept of a deleted account or of a login from before.
- **Delete:** an active admin of the company, whether there is a record or not and whether the account is still there or not, so it goes in the one batch of Delete user (`userDeleteWrites`) and with the membership of a visiting person. The person never.
- **`detailsValid`** (the record as it stands after the write): no key outside the 14 fields and the three metadata keys. The four short texts are text and together at most 400 characters on one line (text + anything else is an error, which refuses); the photo is empty or an `https://` address of at most 1,008 characters; the start date is empty or `YYYY-MM-DD`; the three switches are true or false; the months are 1 to 12; days a year 0 to 366; the remaining override between -1,000 and 1,000; the times are timestamps; `updatedBy` is the writer, also when the write leaves it out; `updatedFrom` is web, ios or android. A `null` is refused: the apps remove a cleared field (`deleteField`).
- **Paid for** by rewrites that answer as before (the file was 72 bytes under its budget): `metadataKept()` for `writeMetadataKeysValid(writtenKeys())` (21 places), `adminOrOwner(orgId)` for `orgAdminEither(orgId) || isPlatformOwner()` (22; not in the `settings` read, which has the least room under the expression limit), `userPath(id)` for the path of a users document (30 places outside the functions near the expression limit, `scripts/rules-cost/headroom_protected.txt`), no space after the comma in the 80 longest key lists, and `staffHere()` asks once whether the company's access is open instead of twice. Nothing that protects was taken out.
- **Proof that nothing else changed:** `scripts/rules-cost/equiv.py` writes every condition out in full; compared as trees all 228 are the same before and after the first four rewrites. The 18 conditions with `staffHere()` were asked on the emulator before and after: 24,180 questions (64 callers of every level, listed and not, active and not; six companies with open, closed, ending and deleted access), the same answer each time, 258 refusals at the expression limit before and 150 after. The questions of points 23 and 93 again: 52,368 reads and 27,492 writes, the same answers, refusals at the limit 1,770 to 1,545 and 499 to 444.
- **Measured:** 156,586 bytes (budget 156,672) and static compile cost 218,147 with 1.194.1 under it (alone 156,477 and 217,977); on 1.190.0 156,386 and 218,872, against 156,600 and 218,347 without this record. Emulator type check 0 issues. The rules suites with `RULES_STRICT_BUDGET=1` (the main file is run by GitHub): the same five tests end at the expression limit as with 1.190.0, no other.
- **Order:** the rules before the website or together with it. Until they are published the record is read as "none" (nobody can have written one) and a save of one of these details in another company is refused.
- Suite: `tests/memberDetails.rules.test.ts` (who, which company, former and deactivated people, closed access, every field's type and size, signing).

## 1.196.1 — an access that is turned off (26 Dec)

- **`orgAdminEither(orgId)`** asks for the role `admin` in the marks (`callerOrg(orgId)[0] == 'admin'`) in place of the flag `E`. The role is empty while the access is off, so it is the same as `E` and `c` together: checked with `authClaimsForPerson` over 8,948,992 combinations of account, level, company list, maker and membership, no difference. **`staffHere()`** asks for the role `admin` or `manager` alone, for the same reason.
- **`onIn(uid, orgId)`** reads the membership document: there is none, or it is not off. It is asked where the marks cannot answer: the company's own document for a login without marks for it (`['', '']`), the create of one's own account document, and the delete of one's own membership. Everywhere else the marks answer and nothing is read.
- **`adminDeletesUser`** asks for no flag `i`. It no longer asks for the flag `x`: `authClaimsForPerson` writes `x` whenever it writes `a` or `t`, and one of those is needed.
- **`isManagerWithOperativesAccess()`** and **`managerMayManageOperative()`** ask the caller's account to be on (`isActive`, missing reads as on); a membership is deleted by such a manager only in their own company (flag `h`). **A membership create** asks `existsAfter(organizations/{orgId})`, so a company and its first membership can still be made in one go.
- **Paid for** by rewrites that answer as before: `staffHere()` for `isOrgManagerOrAdmin(orgId) || isPlatformOwner()` (5 places), `matches('[^/]+')` for "not empty and no slash" (16), one pattern for a text and a reference in `homeOrgIs`, `idsIn` and `idListsTyped` in `selfCreateAliasesWithin`, and in the create of one's own account the questions that a later line asks again (`exists` before `get`, `is string` before `lower()`, the type of the levels, which both ways to join ask already).
- **The 1,000-step limit:** accepting an invitation has the room it had (18 to 30 steps of the measuring tool, 18 to 29 before). Making one's own account without an invitation has more room (16 against 6), so a full document that was refused for its length alone now gets its answer.
- **One's own account** keeps the `organizationId` it has: the same value, or the same id in the form it is stored in; taking the field away is a change like any other.
- Suite: `tests/activeAdmin.rules.test.ts` (18 tests).
- **`idsFree(prev)`** looks up the ids that a save by an admin adds to `formerUserIds` or `sameEmailUserIds`, one after the other, six at most; a save that leaves the lists alone looks up nothing. It stands in the update of somebody else's account. An account made by an admin, or by oneself without an invitation, starts with empty lists (`selfCreateAliasesWithin`). Accepting an invitation keeps its own check (`selfCreateAliasesWithin`). Looking at the ids while reading was weighed and left: a list of ids would cost a lookup per id in every query of a person's own things (10 per request).
- **Room under the 1,000-step limit** (steps of the measuring tool): an admin edits a user 33 (31 before), adds a placeholder 97 (117), links one id 50, six ids 26. The three steps of the edit are the question whether a list changes.
- **Measured** (this version as a whole): 156,092 bytes (budget 156,672) and static compile cost 215,514, against 156,586 and 218,147 before. Emulator type check 0 issues.
- Suite: `tests/linkedIds.rules.test.ts` (7 tests).
- **The order in `userUpdateAllowed()`:** the admin's part stands before the part of a manager with Operatives. An admin whose own account also carries the manager's switches went through both, and a full person record then ran out of the 1,000 steps (toggles of an operative with private pay on, since 1.194.1; the user type in the first draft of this version). Test with full records: every field, 8 old ids, a long company list.

## 1.197.0 — an account somebody signed up with (26 Dec)

- **`idFree(id)`** also asks `passwordSet`: an account on the same email is taken as a login from before only while it says `passwordSet: false` (an invitation nobody has accepted). An account from before that field existed counts as signed up.
- **Room under the 1,000-step limit** (steps of the measuring tool, against 1.194.1): user type 30 (29), edit form 33 (31), Super Admin with the manager's switches 30 (0), five linked ids 36 (84), a manager with Operatives who saves toggles, trade and leave together 13 (29), the whole form with the line managers sent along 7 at the lowest. Every full save in the suites passes.
- **Measured**: 156,136 bytes (budget 156,672), static compile cost 215,761. Emulator type check 0 issues.
- Suites: `tests/linkedIds.rules.test.ts` (8 tests); `tests/fullDocuments.rules.test.ts` (new, 6 tests): an admin whose own account also carries the manager's switches saves people whose every field is filled in, with private pay on. Every change of `userUpdateAllowed()` has to pass it: short made-up people do not show the 1,000-step limit.

## 1.198.0 — rights follow the role in the open company (26 Dec)

- **An operative is nobody's line manager** (`lineManagerIds`) is asked of the role in the company that is open: `callerOrg(orgId)[0]`. So ask `callerLineManagesUser`, `tsReviewer`, `hbCanDecide` and `canViewPayOfUser`; `callerHomeIsOperative()` is no longer needed. In the own company the role comes from the account, elsewhere from the company's list, and it is empty while the access is off. `storage.rules` asks the same in its own `callerLineManagesUser` (claim evidence).
- **Leave** keeps one more question for the own company: an admin by the list only, whose account there is an operative one, decides no leave (`'h' in c && !('H' in c) && 'o' in callerHomeFlags()`), as `canDecideLeave` says. At the other three places an admin here passes before the line manager is asked for.
- **`canViewPayOfUser`**: the right of a manager with Operatives belongs to the own company, so it asks the flag `h`.
- **Paid for** by `get()` that is null for a missing document (as `idFree`) in place of `exists` and `get` in `canViewPayOfAsMember`, and by two `exists` before a `get` that is refused anyway for a missing document.
- **Health & Safety records** (`settings/healthSafety_…`): nobody deletes one; a signature picture of its own (`healthSafety_…_signature_…`) is deleted by staff, when a talk is taken back.
- **Tests with several companies** need the role in each: `tests/roleInOpenCompany.rules.test.ts` (14 people, two companies, every question a line manager asks), `tests/roleInOpenCompanyStorage.rules.test.ts`, `tests/healthSafetyRecord.rules.test.ts`. `tests/fullAccount.ts` makes an account with every field.
- **Measured**: 156,059 bytes (budget 156,672), static compile cost 215,657 (215,761 before). Emulator type check 0 issues. Twenty more steps at every place touched leave each answer of the suites as it is.
- **1.199.0**: the older copy of a job's Health & Safety record (`projects|smallWorks/{id}/healthSafety/{doc}`) has no delete any more, as the record itself. 155,953 bytes; the rest of the file is as in 1.198.0.
- **1.201.0**: **an admin of the open company deletes a person whose own company it is**, also when the admin's own company is another one: `adminDeletesUser` keeps its answer for the own company; elsewhere it asks `adminHere(orgId)` (role `admin` here, access on, company open), never for the company's owner or a Super Admin, and for an admin only from the one who made the company (flag `C`), as `userDeleteRefusal` says. The rest of `userDeleteWrites` goes with it: the tax numbers only in the same save as the person, the Operatives and Managers entries by `adminHere`. `isOrganizationAdmin` stays what it was at every other place.
- **Paid for** by `orgBillingOpen`: one `get()` that is null for a missing company in place of `exists` and `get`; the answers are the same. 156,262 bytes and 215,495 with it. Suite: `tests/adminDeletesPerson.rules.test.ts`.
