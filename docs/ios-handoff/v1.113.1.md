# iOS follow-on — rulebook 1.113.1

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.113.0 → 1.113.1
Packed hash: 4ab63ea2c6eeee49fc7127aecc12fabca67063e9ce9d6e689fc8d15e39652ac8
Rulebook sha256: a379b793d9b49ef9e18b395bdf1b2b20bea61c352b114f382ea82da4b48290e2
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 713114761ecf204c48aba9480e004c0e725c00286dc2c9818f2574d36c98cf92
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/linkedRosterRow.test.ts, lib/canonical/linkedRosterRow.ts
Done when:
- [ ] Packed hash in iOS equals 4ab63ea2c6eeee49fc7127aecc12fabca67063e9ce9d6e689fc8d15e39652ac8
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 a379b793d9b49ef9e18b395bdf1b2b20bea61c352b114f382ea82da4b48290e2)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.113.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.113.1

- **The person's own row: email claims, shared emails and the signed-in email** (§11; review of #530). `linkedRosterRowFor` takes the organisation's email claims (`emailClaims`, from `userEmails/{email}`) for the emails in play, so a row on an email two accounts share goes to the claimed one; a `staff` save's email-match fallback is refused when another live account of the organisation has the same email (the row is matched by id only, so no active flag or pay is written onto a row that is as much the other account's); an id match needs the row's email empty, or the person's current or previous email (`previousEmail`, new); a `self` save reads the person's own account under the signed-in email, so a profile email not confirmed yet still finds the row on the Auth email; a deleted (anonymised) profile has no row. No rules deploy; `minimumIosBuild` not needed.

## iOS work for 1.113.1

1.113.1 is a patch on 1.113.0 (review of web #530). This hand-off is the whole iOS work for 1.113.0 and 1.113.1 together; do both in one sync.

Mirror sync (`scripts/sync-rulebook-from-web.sh`), then move the iPhone's profile → Operatives row copy onto the rulebook. Owner decision 7 Dec: "well yes? its on their card as well as in their profile?" — the phone on a person's profile (`users/{uid}.mobileNumber`) and on their own Operatives row (`operatives/{id}.phone`) must match.

Rulebook functions (call through `CanonicalBusinessEngine`; thin Swift wrappers only, no Swift field list):

- `linkedRosterRowFor({ organizationId, user: { id, data }, rows: [{ id, data }], users: [{ id, data }], emailClaims?, actor, signedInEmail? })` → the row or null. The person's own row: for a login account a row whose account is the person by `operativeRowAccount` (stored link `linkedUserId` / `userId` / `uid` and/or the email claim); a ghost's row by its id or stored link; `actor: 'self'` only a row on `signedInEmail` (pass `Auth.auth().currentUser?.email`, lower case); `actor: 'staff'` falls back, when no account matches, to this organisation's row on the person's id or current email that no other account links or claims (so deactivating a member from another company, or one of two accounts on an email, still reaches the row); an active row wins. `rows` must be this organisation's rows only. Null → write nothing (never create a row).
  - **Pass `emailClaims`** (review of #530): read `organizations/{orgId}/userEmails/{email}` for the signed-in email (self), the person's current email and their previous email (staff), and pass `{ email → userId }`. Without claims, two live accounts on one email make the email ambiguous: the rulebook then matches that row by id only and writes nothing on it.
  - **Pass the Auth email for a self save**: `signedInEmail = Auth.auth().currentUser?.email`, trimmed and lower-cased. The rulebook reads the person's own account under it, so a profile email that is not confirmed yet still finds the row on the signed-in email (the only one the rules let them write).
  - **Pass `previousEmail`** for a staff save (the email before this save): a row whose id is the person's id is theirs only when its email is empty, their current email or that previous email.
  - A deleted (anonymised) profile gets no row (null).
- `linkedRosterRowProfileFields({ user, row, actor: 'self' | 'staff', privatePay, kind?: 'operatives' | 'managers' })` → `{ set, remove }` for the stored `row`. Names, phone (`phone` on an operatives row, `mobileNumber` on a managers row; an empty profile phone removes it), trade; `staff` also `email`, `isActive` (never on a ghost) and pay (none while `privatePay` is on). `self` never writes outside `LINKED_ROW_SELF_FIELDS`.
- `personPhone({ user, row })` → the profile's `mobileNumber` first, else the row's `phone`.

Where:

- `Project Planner/Core/UserStore.swift` `updateUserIdentityProfile` (`:3138-3148` on 1.108): today it copies names, email and phone onto the `operatives` row whose email equals the **previous** email (`opStore.operatives.firstIndex(where: email == oldEmailNorm)`) and calls `updateOperative` with the whole edited `Operative`. Replace with: find the row with `linkedRosterRowFor` (actor `staff` when the editor is not the person, `self` when `Auth.auth().currentUser?.uid == userId`; `users` = the unfolded roster rows of this organisation; `rows` = the operatives rows as stored, with `email`, `linkedUserId`, `isActive`), then write exactly `linkedRosterRowProfileFields(user: the saved profile as a dictionary with this organisation's name, row: the stored row, actor, privatePay: SecuritySwitchContext.privatePay)` as one `updateData` (set + `FieldValue.delete()` for each remove, plus `WriteMetadata`). Pass the profile after the email decision (`savedEmail`), so a pending self email change never moves the row's email. Delete the email-matched copy. The `managers` copy (`updateManagerIdentityInPlace`, `:3150-3170`) may stay as it is for this release (web does not copy managers rows yet); if you move it, use `kind: 'managers'`.
- `updateGhostIdentity` (`:3248-3258`): use the same two functions (`OperativeStore.operativeRow(for:)` becomes `linkedRosterRowFor`, which finds a ghost's row by its id or link).
- `Project Planner/Views/ManageOperativesSearch.swift` `searchableFields` (`:66`): the phone searched is `personPhone(user:, row:)` with the person's own row (`linkedRosterRowFor`), so a number saved on web is found even before the row is updated, and an old row number is not.
- Read-only display (`ManageUsersView.swift` `:3392`, `UserProfileSummaryView.swift` `:303`) already shows the profile's `mobileNumber` — no change.
- `Project Planner/Views/OperativesView.swift` `EditOperativeView` is not reachable (nothing sets `showingEditOperative`); leave it, or delete it in a clean-up PR.

**Owner decision needed (do not build without it):** iOS My Profile (`SettingsHubSupportViews.swift` `SettingsProfileDetailView`) has no phone field, so an operative cannot change their own phone on the iPhone (web My Profile can). If the owner says yes, add it there and save through `updateUserIdentityProfile` (actor `self`).

Tests to add on iOS (through the script): a staff save copies a changed phone onto a row linked by `linkedUserId` whose email differs from the previous email; a self save writes only `LINKED_ROW_SELF_FIELDS`; an empty phone removes the row's phone; with `privatePay` on no pay key is written or removed; a ghost's row gets no `email` / `isActive`.

Firebase: no new fields, no rules deploy (the current rules already accept both writes). `minimumIosBuild` not needed: an older iPhone still copies the phone on its Edit User save (by the previous email).

## New rulebook sections

- 1.113.1 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
