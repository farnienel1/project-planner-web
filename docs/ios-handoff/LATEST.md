# iOS follow-on — rulebook 1.194.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.192.0 → 1.194.0
Packed hash: 52c963fa8834a27334ae1cb227100fc90a8129bd3dc52b235db6102c3790bbef
Rulebook sha256: 5fa843b14921ada902e97374856b0bcf3e6673ad15eb70498372e990fbca27a1
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 636aba48e17b6e72f866a89e6eac8b8823914747a809cec7298fa60251721d3d
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: COMPANY_DETAILS_UNREAD_MESSAGE, SUPER_ADMIN_NOT_DEACTIVATED_MESSAGE, formerLoginReadIds, organizationSubscriptionRenews
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPerson.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.test.ts, lib/canonical/documentBrandHeader.ts, lib/canonical/index.ts, lib/canonical/listsAndWords.samples.ts, lib/canonical/listsAndWords.test.ts, lib/canonical/orgRoster.ts, lib/canonical/organizationDeletion.ts, lib/canonical/readsAndSettings.samples.ts, lib/canonical/readsAndSettings.test.ts, lib/canonical/siteAuditReport.ts, lib/canonical/siteAuditReportFont.ts, lib/canonical/staffAccess.ts, lib/canonical/toolboxTalkPdfLayout.ts
Done when:
- [ ] Packed hash in iOS equals 52c963fa8834a27334ae1cb227100fc90a8129bd3dc52b235db6102c3790bbef
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 5fa843b14921ada902e97374856b0bcf3e6673ad15eb70498372e990fbca27a1)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.194.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.194.0

A deleted company is erased whole, or is still there whole; old usage records are cleaned up; and a person reads their own timesheets and bookings under a login from before.

- **Erased on day 31** (§20, §24 "Server-side deletes"; words only): a deleted company is erased 30 days after the request, as decided in 1.27.0. Two sentences still said day 61.
- **Not erased while it is still being charged** (§20): new `organizationSubscriptionRenews(org)`. A company whose subscription would be charged again stays as it is, the daily run says so in its log, and the owner console says to cancel it in Stripe first. The next run after that erases it.
- **An erasure always finishes** (§20): a login that could not be deleted is tried again every day, a run that stopped half way is taken up the next day, and one company that fails does not stop the others. A Stripe message that arrives later never creates the company again.
- **A company is restored whole or not at all** (§20): what the erasure needs to know is read first; then one step marks the company, before anything is deleted. From then on nobody can restore it, the platform owner included, and the answer is "The time to restore this organisation is over and it is being erased. It can no longer be restored."
- **What goes with a company** (§20): also the passkeys of the people whose accounts go, insurance share links, account confirmations and requests to change a sign-in email. A member whose own company was erased before, and who belongs to no other one, goes too. The platform owner is known by the email of the login itself as well.
- **No "Your signed timesheet has changed"** from a company that is scheduled for deletion (§20).
- **Old records are cleaned up** (§20, new daily function `deleteExpiredRecords`, its own switch `platformConfig/app.expiredRecordDeletionEnabled`, §18): usage events and sessions after 13 months, the record of a deleted account after 12 months, and a company's member details of somebody whose account is gone.
- Owner console, Status page: a second switch row, "Old record clean-up (deletes for real)".
- **A person's own timesheets under a login from before** (§16, owner 26 Dec): with private pay on, somebody whose earlier login no longer exists opens the timesheets saved under it, and My Timesheets lists them. Website `timesheetLookupPlan` `own`. It answers once the security rules of the next version are published; until then such a read is refused, which counts as none.
- **A person's own bookings under a login from before in a second company** (§16, §17, owner 26 Dec): new `formerLoginReadIds`; `bookingQueryPlan` takes `formerLoginIds` and gives one `mayBeRefused` query for each. The security rules of the next version allow it when that company itself invited both logins to the same email address; until then a refused read counts as none. The same for their timesheets there. Reading only: who may write what is unchanged.
- **A sub contractor booking whose answer was lost** (§37; found by Android): saved after the wait and deleted by a colleague since, the same press makes a new booking with a new id, never the deleted one's (§1). A write that is still on its way is waited for, never sent a second time.

## iOS work for 1.194.0

A deleted company is erased whole, or is still there whole; and old usage records are cleaned up.

**iPhone and Android: no app code to change for this.** Sync the rulebook files. This version is the website, its server functions and the rulebook; no security rules. Two other parts, a person's own records under a login from before and sub contractor bookings, are at the end.

To know:

1. **No answer changes.** `organizationDeletionState`, `organizationDeletedMessage`, `canRestoreOrganization` and `DELETION_RESTORE_DAYS` (30) answer as before. Only the rulebook's words changed: a deleted company is erased on day 31, as decided in 1.27.0.
2. **New `organizationSubscriptionRenews(org)`** is for the server and the owner console. No phone screen needs it, and it must not be used to show anything about a subscription on a phone (§19).
3. **Two more fields can stand in `organizations/{orgId}.deletion`** while a company is being erased: `erasingAt` (a time), and `restoreBy` then reads `platform_owner`. Nothing to do: iPhone (`Core/Rulebook+OrganizationDeletion.swift`) and Android (`SessionRepository.kt`) hand the map to the script as it came. [Certain: read, not run]
4. A person whose company is being erased sees the same screen as before (`organizationDeletedMessage` and Sign out).
5. `platformConfig/app.expiredRecordDeletionEnabled` is a new server switch. No app reads it.
6. "Your signed timesheet has changed" is no longer sent from a company that is scheduled for deletion. Nothing to change in the apps.

**A sub contractor booking whose answer was lost** (§37)

Before the same press sends a day again: is the earlier write still on its way, wait for it and send nothing; is it over and its booking not on the server, give that day a new id (a deleted booking's id is never used again, §1). Android found this and has its own cure: nothing more. iPhone: with the ids per press of 1.192.0, in its first update after launch.

**A person's own timesheets and bookings under a login from before** (§16, §17; first iPhone update after launch, and Android)

No screen, button or step changes. An app that does nothing works as before. The security rules that answer these reads come with the next version; until they are published the new queries are refused, which counts as "none".

1. Bookings in a company that is not the home company: pass `formerLoginIds: formerLoginReadIds(account, operatives, { organizationId, ownReadsOnly })` to `bookingQueryPlan`, beside `ownBookingIds`. `ownReadsOnly` is `enforcedReads` for the open company.
2. A query with `mayBeRefused: true` is its own listener. Permission denied on it is "no bookings" and complete: no error on screen, nothing waits for it, and a timesheet can still be signed. Any other error stays an error. Never put its id in another query: one refused id refuses that whole query.
3. My Timesheets, the person's own list: ask `userId ==` each id of theirs (`personIdSet`), one by one, for every level, also with private pay on. A refused id is skipped, as now. The document-id query stays as it was.
4. Opening one of those timesheets: read the person's other ids as `settings/timesheet_{id}_{period}` when the sheet under the present login is empty. Skip an id that is refused.

## New rulebook sections

- 1.194.0 — 2026-12-26
- 1.193.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
