# iOS follow-on — rulebook 1.189.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.188.0 → 1.189.0
Packed hash: e741d347e20c8f098f3e7ed1edb47aefc6dcfda394a41746955eb3d750cb0813
Rulebook sha256: 2b27b1e5ac5da8e781ad3653778d713c2329f557f49833063c5a77bdc3f93fcb
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: b3e264713def3905a248b711464894276bbd9648a372134a51197892eed8d99e
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: EMPLOYMENT_TYPE_NOT_SET_LABEL, EMPLOYMENT_TYPE_REQUIRED_MESSAGE, PAY_NOT_READ_MESSAGE, TIMESHEET_RATE_NOT_SET_TEXT, employmentTypeNotChosen, payKeptInCompanyProfile, timesheetLinesAsSigned, timesheetRateMissingNote
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/ownCompany.samples.ts, lib/canonical/ownCompany.test.ts, lib/canonical/payAccess.ts, lib/canonical/payProfile.ts, lib/canonical/payRate.ts, lib/canonical/payrunSnapshot.test.ts, lib/canonical/payrunSnapshot.ts, lib/canonical/timesheetBookingChanges.ts, lib/canonical/timesheetDocument.ts, lib/canonical/timesheetLines.ts, lib/canonical/timesheetPayLineText.ts, lib/canonical/timesheetPayrollLines.ts
Done when:
- [ ] Packed hash in iOS equals e741d347e20c8f098f3e7ed1edb47aefc6dcfda394a41746955eb3d750cb0813
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 2b27b1e5ac5da8e781ad3653778d713c2329f557f49833063c5a77bdc3f93fcb)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.189.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.189.0

Pay in a second company is that company's own (owner, 26 Dec): a rate or employment type from another company never counts here. Without one of its own a company says "Rate not set" and "Not set", and warns before anybody signs. Nothing changes for somebody whose own company is this one.

- **A rate at another company never counts here** (§8, owner 26 Dec): somebody whose own company is another one, with no rate here, reads "Rate not set" on the timesheet, its totals, PDFs, exports, the invoice, the Payrun Snapshot and Manage Users, as on the Weekly report. New `payKeptInCompanyProfile`; `payEditorStartingValues` with `organizationId` also leaves out the employment type and reads this company's pay profile with `privatePay` off.
- **An employment type nobody chose reads "Not set"** (§7, §8): for somebody whose own company is another one, with none stored here. New `employmentTypeNotChosen`, `EMPLOYMENT_TYPE_NOT_SET_LABEL`, `EMPLOYMENT_TYPE_REQUIRED_MESSAGE`; `payRateRequiredError` asks for a type with the first rate and lets a type be saved alone; `payrunSnapshotRows` takes `employmentTypeNotChosen` on a person. No calculation changes.
- **This company can give them its own rate** (§8): Edit user, same fields, with private pay on or off. It goes on this company's pay profile and rate history, never on their account.
- **A warning before signing** (§8): new `timesheetRateMissingNote`; `timesheetPayrollLines` takes `otherCompanyPerson` and answers `rateMissing`. Signing is not blocked.
- **What was signed stands** (§8): new `timesheetLinesAsSigned`; the page, its total, the line manager's signature, the PDF and the export use the amount the person signed above £0, never today's rate here (`payNotCompared`). A day signed at £0 "Rate not set" is asked again once this company sets a rate for it: the person signs again, or the line manager if they had signed it off already.
- **Pay that was not read is never "Rate not set"** (§8): a line manager's page reads the pay of the people this company gave them, again when those records arrive, and waits for it before anything is signed. Edit user and the Operatives entry save nothing while the pay here could not be read, new `PAY_NOT_READ_MESSAGE`.
- **Pay a manager may not see** (§8): an Operatives manager who may not read what this company pays somebody of another company sees no rate and no employment type of them, instead of "Not set", and saves the rest. `canChangePersonPay` takes `otherCompanyPerson`: only this company's admins change that pay, as the security rules already had it.
- **The missing pay rate notice** counts them with private pay off too, once an app reads their pay (`organizationUsersMissingPayRate`, `otherCompanyPayRead`).
- **People list** (§1): a live change or a save no longer turns an operative here into the manager they are in their own company. An account that names no company takes the level on this company's own list (point 97, reading only).
- **Deploy:** nothing (the live rule already lets this company's admins read and write `payProfiles`). **`minimumIosBuild`:** for the owner's release decision (guardrail 4).
- **Until the phones are updated**, sign and sign off the timesheets of people whose own company is another one on the website. The iPhone still works them out with the other company's rate, so a signature on one side can make the other side ask once more. It does not go round and round.

## iOS work for 1.189.0

Pay in a second company is that company's own (owner, 26 Dec): a rate or employment type from another company never counts here. Without one of its own a company says "Rate not set" and "Not set", and warns before anybody signs. Nothing changes for somebody whose own company is this one.

For the first iPhone update after launch, unless a line says that the sync alone brings it.

**iPhone**

1. Lay `organizationPayPerson({ organizationId, person, payProfile })` over every person once, where the people list is made (`UserStore`), before any pay function. Keep the account's own type beside it for annual leave.
2. Read `payProfiles` of people whose own company is another one with private pay off too (`payKeptInCompanyProfile`). A failed read is "not loaded", never "no rate".
3. Pass `organizationId` to `payEditorStartingValues` in `ManageUsersView`, `OperativesView`, `UserProfileSummaryView`, `OwnPayOverlay`.
4. Saves of pay: give the answer of `payKeptInCompanyProfile` as `privatePay` to `homeCompanyEditRefusal` and `sharedDocumentPayWrite`; write B's pay profile and history.
5. Pass `otherCompanyPerson: true` to `timesheetPayrollLines` and `signedTimesheetChangeForPeriod`; show `timesheetRateMissingNote` in `SignTimesheetView` and `ManagerTimesheetSignOffView`.
6. Missing pay rate notice: `organizationUsersMissingPayRate` with `otherCompanyPayRead: true` only once step 2 is in.
7. Check the people list keeps the level here after a live change (`organizationLevelFor`).
7a. Plan whose pay and rate history is read (`payProfileReadPlan`, `rateHistoryQueryPlan`) with this company's line managers (`memberLineManagers`), and read again when those records arrive. Somebody of another company the plan does not name is "not loaded": no "Rate not set", and no signature stores their pay.
7b. After `signedTimesheetBookingChanges`, give the lines to `timesheetLinesAsSigned({ lines, sheet, change })` and use its answer on the page, for the total, for the counter-signature's stored copy, the PDF and the export. The comparison itself keeps today's lines. Each line needs `amount`, `paidHours`, `payrollBasis`, `dayRate`, `hourlyRate`, `standardDayHours`, `otMultiplier`, `isOvertimeLine` and `payNotCompared` as `timesheetPayrollLines` answered them.
7c. A read of their pay here that FAILED opens no pay editor and stops the save with `PAY_NOT_READ_MESSAGE`. One that was REFUSED opens the editor without the rate, its history and the employment type, and saves nothing of their pay. One that is MISSING is "Rate not set" and "Not set". Pass `otherCompanyPerson` to `canChangePersonPay`.

8. "Not set": keep the missing type of such a person missing where the person is read (do not normalise it), and show `EMPLOYMENT_TYPE_NOT_SET_LABEL` where `employmentTypeNotChosen` is true, in `ManageUsersView` (`EditUserView`), `UserProfileSummaryView`, the overtime people list, My Profile and the Payrun Snapshot (`employmentTypeNotChosen` on its people). Only after their pay here was read; before that "Loading", after a failed read the existing "not loaded" words.
9. Edit user: the picker gets "Not set" while none is stored; give `payRateRequiredError` the types as stored, blank when missing; write `employmentType` only when somebody chose it, also when the choice is self-employed.

**Android**

- `organizationPayPerson` is unchanged from 1.185.0: same input, same answer. Android can call it as it is.
- `PeopleData.kt` 476 calls `payEditorStartingValues` without `organizationId`: pass it.
- `OwnTimesheetLabour.kt`, `OwnTimesheetSaver.kt`: `organizationPayPerson` first, then `otherCompanyPerson: true`; show `timesheetRateMissingNote`.
- "Not set": call `employmentTypeNotChosen({ organizationId, homeOrganizationId, employmentType })` with the type `organizationPayPerson` or `payEditorStartingValues` answered (null when none), and show `EMPLOYMENT_TYPE_NOT_SET_LABEL`. Words on the website: "Not set"; "Sam Lee's employment type is not set: their overtime is on their timesheet."; "Sam Lee's employment type is not set: these are the entries on their timesheets, read-only."; "1 person needs a pay rate" / "3 people need a pay rate" when the list holds one of them. In the Overtime filter they are under Everyone only.
- A rate without a type: `payRateRequiredError(person, { organizationId, homeOrganizationId, opened })` with blank types where none is stored; its sentence: "Choose PAYE or self-employed. The rate is saved together with it."
- Snapshot: `employmentTypeNotChosen: true` on the person.
- iPhone steps 7a, 7b and 7c hold for Android too: whose pay is read, `timesheetLinesAsSigned` after the comparison, and a failed read.
- `bookingPersonIsPayeOnDay` already answers null for a person with no type (no note is shown): unchanged.
- Its two questions about the website: (1) yes, a manager's counter-signature stored the home rate in B's signed copy; fixed, because the lines come from the same reader. (2) yes, the Snapshot, User timesheets, Users' overtime, Edit booking and the overtime reopened notice read A's employment type; fixed.

`minimumIosBuild`: with the first iPhone update after launch, for the owner (pay of people of another company).

## New rulebook sections

- 1.189.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
