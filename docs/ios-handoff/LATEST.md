# iOS follow-on — rulebook 1.199.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.198.0 → 1.199.0
Packed hash: 9b33006f321ede329df086c79cb8dab80adf2326d9754b6204b54b3afe43d958
Rulebook sha256: 4307884363950fc5ac058cc70f59160c35f328ab92b65d731c03a11927028ea8
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: d21cc46aa5f15e4b4b0f4baa6706ea17f556668b78882699e9408691d1616e73
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bookingPersonId.ts, lib/canonical/cross-platform-contract.json, lib/canonical/operativeQualifications.ts, lib/canonical/operativeRowGiven.ts, lib/canonical/operativeRowOfPerson.ts, lib/canonical/qualificationLibrary.samples.ts, lib/canonical/qualificationLibrary.test.ts, lib/canonical/qualificationLibrary.ts
Done when:
- [ ] Packed hash in iOS equals 9b33006f321ede329df086c79cb8dab80adf2326d9754b6204b54b3afe43d958
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 4307884363950fc5ac058cc70f59160c35f328ab92b65d731c03a11927028ea8)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.199.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.199.0

Repairs from the independent review of the iPhone app that launches. No answer changes without its new input.

- **A booking page keeps the day it was opened for** (§37). Daily Overview followed midnight and took an open Book labour page along, so a Confirm pressed the next day booked the next day. The website holds the day at the press, also on the Book labour page opened with no day.
- **A new booking the server refuses keeps its page open** (§37), as Replace already did. After a partly refused booking of several people the next press books the rest; before, it stopped at the person just saved.
- **The entry on the email this company gave somebody** (§11): `qualificationRowPlan` and `operativeRowsForPerson` take `emailClaims`, `operativeRowDuplicateOf` takes `companyEmailClaims` (new `operativeRowGiven.ts`). A person whose own company is another one, and whose Operatives entry is only on the address used here, is found by it and gets no second entry. A claim never gives a colleague's own entry away. Entries that are double already stay as they are.
- **Security rules** (§16): the older copy of a job's Health & Safety record under the job cannot be deleted, as the record itself since 1.198.0.

## iOS work for 1.199.0

Repairs from the review of the iPhone app that launches. No answer changes without its new input.

**Take the packed script, the contract file and the rulebook with the next sync.**

**iPhone**

1. A booking page or sheet keeps the day it was opened for (§37): Daily Overview, Date Overview, My Schedule's Add booking, sites map, Home, Quick add, Edit group, sub contractor booking. The page behind moves on at midnight as before.
2. A new booking the server refuses keeps its page open with the reason; with several people it names the refused ones, and those saved are not booked again at the next press. A booking kept without a signal counts as saved.
3. `qualificationRowPlan`: give `emailClaims`, an object from email (trimmed, lower case) to users id, read from `organizations/{orgId}/userEmails`, null when not read, so that a person whose own company is another one gets no second Operatives entry. Only after this sync: the older script ignores the input.

**Android**

- The same three. `operativeRowDuplicateOf` takes the claims as `companyEmailClaims` (its older `emailClaims` means the accounts' own emails), and `operativeRowsForPerson` as `emailClaims`.

## New rulebook sections

- 1.199.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
