# iOS follow-on — rulebook 1.113.3

Generated 2026-12-07 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.109.0 → 1.113.3
Packed hash: bea400f3ee65ee261701f39bc6edd8224489e16ef65756c83c609b005dcbb83f
Rulebook sha256: b9e750114d0b2315c06e65e0b601759e0de1192bf9a68adc8dce677bcc9ec358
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
Exports added: DOCUMENT_BRAND_HEADER, LINKED_ROW_SELF_FIELDS, documentBrandInitials, documentBrandLogoSize, documentBrandRow, linkedRosterRowFor, linkedRosterRowProfileFields, personPhone, toolboxTalkAddedRecipients
Exports removed: SITE_AUDIT_REPORT_LOGO_BOX, siteAuditReportLogoPlacement
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/documentBrandHeader.ts, lib/canonical/index.ts, lib/canonical/linkedRosterRow.test.ts, lib/canonical/linkedRosterRow.ts, lib/canonical/notificationRecipients.ts, lib/canonical/siteAuditReport.ts, lib/canonical/siteAuditReportFixture.ts
Done when:
- [ ] Packed hash in iOS equals bea400f3ee65ee261701f39bc6edd8224489e16ef65756c83c609b005dcbb83f
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 b9e750114d0b2315c06e65e0b601759e0de1192bf9a68adc8dce677bcc9ec358)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.113.3)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.113.3

- **Merge only**: brings in 1.110.x (§26 personal site audit save), 1.111.x (§13 toolbox talk added recipients) and 1.112.x (§29.1 document brand header) from the integration branch under 1.113; no rule change of its own.

## iOS work for 1.113.3

1.113.3 is a merge only (brings in 1.110.x, 1.111.x and 1.112.x from batch-dec7); it adds no iOS work of its own. The iOS work for this rulebook is below (1.113.0 to 1.113.2).

1.113.1 and 1.113.2 are patches on 1.113.0 (reviews of web #530). This hand-off is the whole iOS work for 1.113.0, 1.113.1 and 1.113.2 together; do them in one sync.

1.113.2: the staff fallback refuses a row whenever the raw `userEmails` claim for its email names someone else, even an account that is not in `users`, is homed elsewhere or was deleted — nothing to change in Swift beyond passing `emailClaims` (below).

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

- 29.1 The brand row on every document with a company logo (1.112.0)
- 1.113.3 — 2026-12-07
- 1.113.2 — 2026-12-07
- 1.113.1 — 2026-12-07
- 1.113.0 — 2026-12-07
- 1.112.1 — 2026-12-07
- 1.112.0 — 2026-12-07
- 1.111.2 — 2026-12-07
- 1.111.1 — 2026-12-07
- 1.111.0 — 2026-12-07
- 1.110.2 — 2026-12-07
- 1.110.1 — 2026-12-07
- 1.110.0 — 2026-12-07

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
