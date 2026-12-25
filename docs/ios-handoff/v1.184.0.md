# iOS follow-on — rulebook 1.184.0

Generated 2026-12-25 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.183.0 → 1.184.0
Packed hash: 630049c8b42af2c3b772395732261ddcb132baa51f246ec0515c3a60d1547e7b
Rulebook sha256: 748fd36311865f7a8f0443545007e8e7a342fe417b20b45b394946a83554b974
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: b2eb27fbb358d73966908bced6a5f06df2a94576567691f27bc28fdca84a41de
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: COUNTRY_CAPITAL_POINTS, HS_UPLOAD_WORDS, ORG_COMPLIANCE_SHARE_CREATED_CARD, QUALIFICATION_ROW_OF_COLLEAGUE_MESSAGE, RAMS_SIGNATURE_COPY, companyMapCentre, companyMapCentreQuery, companyMapCentreStays, newCompanyToolboxTalk, newOtherHealthSafetyDocument, newRamsDocument, nextRamsVersion, orgComplianceShareExpiryText, orgComplianceShareLinkRowText, organizationUsersMissingPayRate, ramsDocumentStatus, ramsRecipientChoices, ramsSignatureRequest, ramsSignatureRows, ramsSignatureWrite, siteAuditDroppedItemsText
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPersonId.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/companyMapCentre.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/healthSafetyUploads.ts, lib/canonical/index.ts, lib/canonical/operativeRowOfPerson.ts, lib/canonical/orgComplianceShareLinks.ts, lib/canonical/ownCompany.samples.ts, lib/canonical/ownCompany.test.ts, lib/canonical/payProfile.ts, lib/canonical/qualificationLibrary.samples.ts, lib/canonical/qualificationLibrary.test.ts, lib/canonical/qualificationLibrary.ts, lib/canonical/siteAuditEdit.samples.ts, lib/canonical/siteAuditEdit.test.ts, lib/canonical/siteAuditEdit.ts, lib/canonical/toolboxTalkIssuing.ts, lib/canonical/uploadsAndWords.samples.ts, lib/canonical/uploadsAndWords.test.ts
Done when:
- [ ] Packed hash in iOS equals 630049c8b42af2c3b772395732261ddcb132baa51f246ec0515c3a60d1547e7b
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 748fd36311865f7a8f0443545007e8e7a342fe417b20b45b394946a83554b974)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.184.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.184.0

The owner's five answers of 25 Dec to Android's questions, for every app, and what two people change on one saved site audit. What is paid and counted is worked out as before; no timesheet, invoice, Payrun Snapshot or report changes.
- **The photos of a saved site audit** (§29, P836): `siteAuditEditFields` also takes the items as opened and as they stand now and answers the whole list to store; an item a colleague took off meanwhile stays off and is named (`droppedItemIds`, new `siteAuditDroppedItemsText`). The website's page still changes texts only.
- **The line of an insurance share link** (§31, P110): new `orgComplianceShareLinkRowText`: "3 documents · Expires 18 Dec 2026, 14:05 · Opened 2 times", in the company's time zone, and `ORG_COMPLIANCE_SHARE_CREATED_CARD`; the page a link opens says the same date and time (`orgComplianceShareExpiryText`).
- **The company's map centre** (§4.1, P111): new `companyMapCentreQuery`, `companyMapCentre`, `companyMapCentreStays`: the whole address is looked up in the company's country; not found, the capital, as on the iPhone. A save that leaves the address alone leaves the map alone.
- **A person's row on the Operatives list** (§11, P674): `qualificationRowPlan` and `operativeRowDuplicateOf` also find it by its link, a login from before or that login's email, and never take a colleague's row on a shared email.
- **RAMS** (§1, §39, P709, P710): people are asked to sign only when somebody presses "Send for signatures", which is new on the website; an upload only saves. New `newRamsDocument`, `newOtherHealthSafetyDocument`, `newCompanyToolboxTalk`, `nextRamsVersion`, `ramsDocumentStatus`, `ramsRecipientChoices`, `ramsSignatureRequest`, `ramsSignatureRows`, `ramsSignatureWrite`. A second RAMS with the same title is version 2; "live" and "Active" read as the same.
- **The rate of somebody whose own company is another one** (§8, P811): that company's rate is not shown, not a starting value and not "the rate before", with private pay on or off; the page says where it is changed. New `organizationUsersMissingPayRate` for the notice on Manage Users.
- **Deploy:** nothing. No rules, index or function change; no migration. `minimumIosBuild` not needed.

## iOS work for 1.184.0

Answers to the questions of the Android chat (P110, P111 e, P674, P709, P710, P811, P836). The sync alone is safe: no figure, query or payment changes.

The owner said yes to points 2 to 7 for the website, iPhone and Android (25 Dec, `docs/OWNER_DECISIONS.md`, "the five Android answers"). The text in point 8 waits for his answer.

1. `scripts/sync-rulebook-from-web.sh`.
2. **Share links** (§31, P110), `Views/InsuranceAccreditationsView.swift`: the line of a link is `orgComplianceShareLinkRowText(link, timeZone)`: `text` is the whole line; `title`, `detail` and `warning` are its parts, for a row of two lines. The heading of the list stays.
3. **Map centre** (§4.1, P111 e), `Views/CompanyDetailsEditView.swift`: `resolveMapCenter` becomes `companyMapCentreQuery(details)` (null: nothing to look up) and `companyMapCentre({ geocoded, countryCode })`. The same answers as today; `CountryCapitalDirectory` is then only the list of countries. `companyMapCentreStays(details, stored)` (a save that leaves the address alone leaves the map alone) is the website's; the iPhone waits for the owner's answer there.
4. **A person's row on the Operatives list** (§11, P674): `qualificationRowPlan` with `person.formerUserIds` and `users` (every account of the company) answers what `OperativeProfileLinkPolicy.existingRow` answers, and never a colleague's row on a shared email. Give both; without them it answers as before.
5. **Uploads** (§1, P709), `Views/ProjectHealthSafetyView.swift` `addRams`, `addOtherDoc`, `addUploadedTalk`: the row is `newRamsDocument`, `newOtherHealthSafetyDocument`, `newCompanyToolboxTalk`; the status on the screen is `ramsDocumentStatus`.
6. **RAMS to be signed** (§39, P710), the same file: **an upload stops asking people to sign.** `addRams` calls `issueRams` with `liveRecipientUserIds` today; it now saves the RAMS only, with no issue and no signatures. The document is saved together with its request today, so it needs a save of its own (as `addOtherDoc` has). Keep the button "Send for signatures" on a RAMS's page (`HSRamsDocumentDetailView`) and its sheet (`HSAddRecipientsSheet`, "Send RAMS for signatures"): its list is `ramsRecipientChoices` (people who can sign, "Live" after "All", those already asked left out), its write `ramsSignatureWrite`, with `issueId` made once when the sheet opens. RAMS requests already stored stay as they are.
7. **Pay** (§8, P811): give `organizationId` to `payEditorStartingValues` with private pay on and off. Where `homeCompanyEditRefusal` answers for the pay fields, show its sentence and no rate. The notice on Manage Users is `organizationUsersMissingPayRate`. That record is for the editor only: never put it into the list of people (`refreshPayFromPayProfile` puts the editor's record into `organizationUsers` today; keep the person's stored pay there, as the website's `savedUserForRoster` does), or the timesheets on that phone would be worked out without a rate. Leave what timesheets, invoices and the snapshot are worked out with as it is.
8. **Changing a saved site audit** (§29, P836), `Views/SiteAuditView.swift`: give `siteAuditEditFields` the items as the form opened with them (`itemsOpened`) and as they stand now (`itemsNow`), read the audit again in the transaction for `stored`, and show `siteAuditDroppedItemsText(droppedItemIds)` when it answers.

`minimumIosBuild` not needed: no stored field changes its meaning, and nothing is refused.

For Android, the same functions:

- P836: `siteAuditEditFields` with `itemsOpened`, `itemsNow`, then `siteAuditDroppedItemsText`. A new photo is uploaded first; its item carries the new `imageURL`.
- P110: `orgComplianceShareLinkRowText`, `ORG_COMPLIANCE_SHARE_CREATED_CARD`. P111 e: `companyMapCentreStays` first, then `companyMapCentreQuery`, `companyMapCentre`; the address is looked up in the company's own country.
- P709, P710: the builders of point 5; an upload saves only; "Send for signatures" with `ramsRecipientChoices` and `ramsSignatureWrite`, `issueId` made once a press.
- P674: pass `formerUserIds` and `users`, not only the id and the email.
- P811: point 7. The contract samples "another company, …" under `payEditorStartingValues` are the cases that were asked for.

## New rulebook sections

- 1.184.0 — 2026-12-25

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
