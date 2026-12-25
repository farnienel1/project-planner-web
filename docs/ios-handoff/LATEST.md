# iOS follow-on — rulebook 1.183.0

Generated 2026-12-25 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.182.0 → 1.183.0
Packed hash: 0214bc6e59cbb6a7f1d60ce0851af7cd9d2cd53ec47725f8333f1ebe338ce6ec
Rulebook sha256: ca41d7e92a5ef460a6d4cb5bfef6c56c6c7e3b86172ccd93428b1a0c9986c453
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 2f9c0eeaaa4f78b1aa2b3065b19338b112475a1353d328c2d8dc354cfd17f381
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: SITE_AUDIT_EDIT_DATE_MESSAGE, SITE_AUDIT_EDIT_ITEM_TITLE_MESSAGE, canEditSiteAudit, canSetSiteAuditVisibility, ownTimesheetManagerBookings, siteAuditEditError, siteAuditEditFields, siteAuditVisibilityToSave
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/ownTimesheetManagerBookings.test.ts, lib/canonical/ownTimesheetManagerBookings.ts, lib/canonical/readsAndSettings.samples.ts, lib/canonical/siteAuditEdit.samples.ts, lib/canonical/siteAuditEdit.test.ts, lib/canonical/siteAuditEdit.ts, lib/canonical/staffAccess.ts
Done when:
- [ ] Packed hash in iOS equals 0214bc6e59cbb6a7f1d60ce0851af7cd9d2cd53ec47725f8333f1ebe338ce6ec
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 ca41d7e92a5ef460a6d4cb5bfef6c56c6c7e3b86172ccd93428b1a0c9986c453)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.183.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.183.0

Two faults the owner decided on 24 Dec, and two of the answers of 25 Dec, all of which need Firestore rules.
- **Hiding a site audit from operatives** is for admins and managers (§29, §16, P701): new `canSetSiteAuditVisibility`, `siteAuditVisibilityToSave`. An audit that an operative saves is visible to operatives.
- **Changing a saved site audit** (§29, §16, P702): admins, managers and its author; nobody deletes one. New `canEditSiteAudit`, `siteAuditEditError`, `siteAuditEditFields`. New on the website: "Edit" on a saved job audit: type, title, date, who sees it and the texts of each photo.
- **Fixed. The days booked while somebody was a manager are on the timesheet they sign after they became an operative** (§8, §10, §16, §17, fault 94): new `ownTimesheetManagerBookings`; `bookingQueryPlan` takes `ownManagerBookingIds`; the security rules let a person read their own manager site bookings and nobody else's. My Schedule, "Up next" on Home and their Overtime page show those days too. Before, only their line manager saw them, and a sheet signed with such a day asked the person to sign it again.
- A timesheet signed before this version keeps its days and its amount, and changes only when the person signs it again. A day on another signed or exported timesheet of theirs is not added to the sheet the person signs; the line manager's page and sign-off are as before. Nothing changes for somebody who was never a manager, or in what line managers and admins see, sign off, export and invoice.
- **Fixed. The server takes a change to a job's deadlines from the people who have the button only** (§16, fault 17).
- Rules: `payProfiles` create and update are one rule with the same conditions, to stay inside the size limit. Published rules 156,521 bytes and static compile cost 219,723; this version 156,277 and 218,715.
- **Deploy:** the website first, then the Firestore rules by the Firebase rules deploy workflow, only after the new website is live: the old one still offers "Visible to operatives" to operatives too, and an audit they hide there would wait under "Not sent". Until the rules are published, a refused read of a person's own manager bookings counts as none, as before. iPhone and Android: those bookings only once the rules are published. No Storage rules, index or function. No `minimumIosBuild` change.

## iOS work for 1.183.0

The days booked while somebody was a manager, on the timesheet they sign after they became an operative (fault 94), and who may change a job's deadlines (fault 17). And who may hide or change a job's site audit (P701, P702). On the iPhone no screen, button, step or way in changes.

**Take points 2 to 5 only once the Firestore rules of 1.183.0 are published.** With the old rules the new manager bookings query is refused, which the phones read as a failed load. The sync alone (point 1) is safe at any time: it changes no query and no figure.

1. `scripts/sync-rulebook-from-web.sh`.
2. **The query** (§17): `bookingQueryPlan` in `Core/Rulebook+JobAccess.swift` also takes `ownManagerBookingIds`. Give it for the signed-in person, the ids of `ownReadIdsForAccount` with the email left empty and no `operatives` rows; an empty list is enough to ask for their account id. The answer then holds queries on `managerSiteBookings` with the field `userId`; `bookingReadSources` (`Core/FirebaseBackend+ReadPlans.swift`) reads `field` and must not expect `operativeId`. Without the option the answer is as before.
3. **The timesheet, in the same build as point 2** (§8): the person's own timesheet page (`Views/InvoicingView.swift`) gives `Core/TimesheetPayrollCollector.swift` the manager site bookings that `ownTimesheetManagerBookings({ personId, sheet, change, otherSheets, managerSiteBookings })` answers, only when the person does not read every booking (`readsEveryBooking`) and is on their own sheet.
   - `sheet`: the timesheet they have open, with `operativeSignedAt`, `managerSignedAt`, `exportedAt` (or the names with `Ms`), `operativeSignedBookings`, `reviewerBookingEdits` and `weeklyReportOverride`; null when none is stored.
   - `change`: the answer of `signedTimesheetChangeForPeriod`, worked out first from every booking, never from the shorter list.
   - `otherSheets`: the person's other stored timesheets, whatever the pay run (`settings` where `userId` is their account), without the open one and its other versions (`parseTimesheetRevisionDocId`). null when they could not be read. Read them only when the pay run holds a manager site booking, and let Sign wait until they are read or have failed.
   - The lines on the screen, the totals, `operativeSignedBookings` at signing and the invoice are made from that list. The check for changes stays on every booking.
   - A line manager's or an admin's page, the sign-off, the export and the Weekly report do not use it.
4. **Overtime** (§25, `Core/FirebaseBackend+Overtime.swift`): the page of somebody at operative level also listens to their `managerSiteBookings`; a refused read counts as none, never an error.
5. My Schedule shows these days by itself once point 2 is in.
6. **Deadlines** (§16): nothing to do. `canManageDeadlines()` is already the only way in, and the server now refuses the same people.

**Who may hide a job's site audit from operatives, and who may change a saved one** (P701, P702). These three points work with the old and the new rules:

7. **Who may hide one** (§29, P701): `canManageSiteAuditOperativeVisibility` in `Core/UserStore.swift` becomes `canSetSiteAuditVisibility(user)`: admins, and everybody who is not an operative. Today the iPhone asks for the stored manager flag, so a person with no flags gets the switch too.
8. **Changing a saved audit** (§29, §16, P702): `canEditSiteAudit` in `Views/SiteAuditView.swift` becomes `canEditSiteAudit(audit, { user, userId, earlierIds, organizationId, homeOrganizationId })`: `userId` is the signed-in account, `earlierIds` the ids they had before, then the open company and the one their account names. The same people as today, with the difference of point 7, and the author also under an id from before in their own company. An operative who still has an old manager flag sees Edit on other people's audits today; the server refuses that once the rules are published. There is no button to delete a saved audit; keep it so.
9. **What a save writes in "Visible to operatives"** (`Views/SiteAuditView.swift`, about line 1499) becomes `siteAuditVisibilityToSave({ user, chosen, stored })`. One case differs from today: when an operative changes their own audit that a manager has hidden, the iPhone makes it visible again and the rule keeps it hidden (with the owner; do not switch that case before the answer). An audit that waits to be sent asks this again only while the person who made it is signed in with the audit's own company open; otherwise it sends what was chosen.

Work prepared for bookings on a person's second record (`otherRecordIds`, the `secondRecord…` functions) is not in this version: leave it out. It waits for the owner.

`minimumIosBuild` not needed: nothing is refused mid-save. An older build keeps leaving these days off for the person themselves. When they signed on the website with such a day on the sheet, the older build can say the bookings changed and ask them to sign again, and would then sign without that day. Before, this happened only for a sheet signed while they were still a manager. So points 2 to 5 go in the first build after the rules are published.

For Android, the same rules, also only once the rules are published:

- `OrganizationData.kt`: give `bookingQueryPlan` `ownManagerBookingIds` as in point 2 (`ReadPlanRules.kt` passes it on). `ownBookingIds` stays as it is.
- The person's own timesheet (`OwnTimesheetLabour.kt`, `OwnTimesheetSaver.kt`): `managerSiteBookings` is the answer of `ownTimesheetManagerBookings`, as in point 3, in the same build. The check for changes stays on every booking.
- Overtime: as in point 4.
- `DeadlineRulesEmulatorTest.kt`: the server now refuses an operative's deadline write; the note and the test can say so.

Site audits (P701, P702), with the old and the new rules:

- The switch "Visible to operatives" when `canSetSiteAuditVisibility`; store `siteAuditVisibilityToSave`, asked again before a waiting audit is sent only as in point 9.
- "Edit" when `canEditSiteAudit`, with `siteAuditEditError` and `siteAuditEditFields` through `siteAuditWriteFields` over the audit read again from the server; nothing changed writes nothing. No delete. The rules take a changed audit from its author only when `createdByUserId` stays as it is.

## New rulebook sections

- 1.183.0 — 2026-12-25

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
