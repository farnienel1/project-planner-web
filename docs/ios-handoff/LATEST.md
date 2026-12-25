# iOS follow-on — rulebook 1.182.0

Generated 2026-12-25 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.181.0 → 1.182.0
Packed hash: d44771a226c9c6a7e624b7e38b1fcb82cf7e37ff09019f531b5e24b6cf940609
Rulebook sha256: 0d3832710210a34cb54b379cd144fb16f8f38d6f9efbbd2026bbd9549a9acd95
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 5151b621fa00b88a95ab1a7a793b76b0cbf17d78b52e09fd244b93b49c0e56a9
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: COMPLIANCE_SHARE_CREATOR_STOPPED_TEXT, ORG_COMPLIANCE_SHARE_FAILED_MESSAGE, ORG_COMPLIANCE_SHARE_ROUTES, PERSON_IDENTITY_MESSAGES, PERSON_IDENTITY_RULE, USER_DELETE_EMAIL_UNREAD_MESSAGE, complianceShareLinkStatusText, emailClaimGoesWithPerson, orgComplianceShareOutcome, orgComplianceShareRequest, personIdentityWrites
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/accountsLinksNotices.samples.ts, lib/canonical/accountsLinksNotices.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/notificationPreferences.ts, lib/canonical/orgComplianceShareLinks.ts, lib/canonical/personIdentity.ts, lib/canonical/userDelete.ts
Done when:
- [ ] Packed hash in iOS equals d44771a226c9c6a7e624b7e38b1fcb82cf7e37ff09019f531b5e24b6cf940609
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0d3832710210a34cb54b379cd144fb16f8f38d6f9efbbd2026bbd9549a9acd95)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.182.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.182.0

Rules the Android app needs, moved from the website, and two faults. What is paid and counted, who may do what, and what every page shows is as before, except the two faults.
- **A notice to the other line managers** (§13, P830): `notificationDestination` opens Annual leave for `line_manager_peer_update` when the row carries a holiday booking's id, and the signed timesheets when it carries none. A row written by the iPhone for a timesheet used to open Annual leave.
- **Deleting a person who shares an email** (§11, P812): new `emailClaimGoesWithPerson`. The company's claim on that address stays when it names another account. It used to go with the deleted person.
- **A changed name, email or mobile on Edit user** (§11, P776): new `personIdentityWrites`: every document that changes and its fields, and the words when it is refused. As the website already did.
- **Insurance share links** (§31, P110): new `orgComplianceShareRequest`, `orgComplianceShareOutcome` and `complianceShareLinkStatusText`: the requests, what each answer means and why a link stopped. No route or setting changes.
- **Deploy:** nothing. No rules, index or function change; no migration. `minimumIosBuild` not needed.

## iOS work for 1.182.0

Two faults and rules that Android needs, moved from the website. On the iPhone nothing changes beyond the points below: no other screen, button, step or way in.

1. `scripts/sync-rulebook-from-web.sh`.
2. **Where a notice opens** (§13, P830). `Navigation/NotificationDeepLink.swift`, `userInfo(for:)`: pass `notification.deepLinkUserId` alone, not `?? notification.userId`, and in `rowTarget` (`route`) drop only the fallback to `fields["userId"]`; keep `userInfo[userIdKey]`, which then carries the row's own `deepLinkUserId`. Today a tap on a "Line manager update" opens the signed timesheets of the person who got the notice; about leave it now opens Annual leave. Check each kind in `personSpecificKinds` with a row that names no person: it opens the list.
3. **Deleting a person who shares an email** (§11, P812). `UserStore.deleteUser`: read `userEmails/{email}` first, pass its `userId` as `emailClaimUserId` (null when there is none) and all account ids of the company as `accountIds`. When the read fails nothing is deleted and `USER_DELETE_EMAIL_UNREAD_MESSAGE` is shown, as for the bookings.
4. Edit user and share links stay as they are: their differences are with the owner (rows "To ask" of 25 Dec).

`minimumIosBuild` not needed.

For Android, the same rules:

- **P830:** in `AccountRules.kt`, `notificationDestination`, pass the row's own `deepLinkUserId` only, not `?: row["userId"]`.
- **P812, first part:** `UserDeleter` reads the claim and passes `emailClaimUserId` and `accountIds`, the person's own id included. A list without the person counts as no list. When the claim cannot be read nothing is deleted (`USER_DELETE_EMAIL_UNREAD_MESSAGE`). The other person's Operatives and Managers rows on the shared address (`personRosterRowBelongs`) are not in this version: after launch.
- **P776:** Edit user calls `personIdentityWrites`, with the other accounts and rows on the address after the save, never those on the old one, writes `account` as a partial update of `users/{id}` with the usual write metadata and `writes` in the same batch; shows `refusal` and writes nothing when there is one.
- **P110:** `orgComplianceShareRequest`, `orgComplianceShareOutcome`, `complianceShareLinkStatusText`. The line of a link and the card with a new one wait for the owner.

## New rulebook sections

- 1.182.0 — 2026-12-25

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
