# iOS follow-on — rulebook 1.123.0

Generated 2026-12-14 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.123.0 → 1.123.0
Packed hash: b0810580784882c61d4d67cde16b1db86e1291ddb2b68e832d52ead599cdaafb
Rulebook sha256: 7c20912d425e8b7f160dae577a67e0928c4ed3a5840e5333834e806bf085a860
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 45bf36fe12e43e1337bf47fbdeef3685c40a6edc90e85a25ab3e5a038fd4ef43
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingLeaveNotices.ts, lib/canonical/bookingSavePlan.ts, lib/canonical/canonical.test.ts, lib/canonical/createWrites.ts, lib/canonical/cross-platform-contract.json, lib/canonical/sha256.ts
Done when:
- [ ] Packed hash in iOS equals b0810580784882c61d4d67cde16b1db86e1291ddb2b68e832d52ead599cdaafb
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 7c20912d425e8b7f160dae577a67e0928c4ed3a5840e5333834e806bf085a860)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.123.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.123.0

- **Create documents** (§1, Android P51): `bookingCreateDocument`, `subcontractorBookingCreateDocument`, `holidayRequestCreateDocument` (one convention: `set`, `timestampFields`, `serverTimeFields`, `withWriteMetadata`), `NEW_DOCUMENT_ID_FORM`, `isNewDocumentIdForm`. Same stored fields as the iPhone writes; the older builders are unchanged.
- **The booking save plan** (§5, Android P53): `bookingSavePlan`, `bookingBookedByText`. Owner decision 14 Dec: every new booking stores the booker's name ("First Surname", else email) as `bookedBy`; web Book labour, Daily Overview, the Schedule wizard, the week grid and the subcontractor form switch from the account id / email. `bookingGroupId` follows the iPhone (only when more than one person is booked).
- **Booking and leave request notices** (§13, Android P55): `bookingCreatedNotice`, `holidayRequestNotice`, `notificationDocumentId`, `bookingNoticeJobText`, the notice titles; `sha256Hex` (plain JavaScript, every engine). Owner decisions 14 Dec: dates in the organisation's zone, "11 Dec 2026", on every app (the iPhone used the phone's); one "You've Been Booked" per person per save (web wrote one per day; web gathers a save's bookings within 2.5 s); the job reads "{number} {site}" (iPhone: site only).
- **Checking a leave request** (§9, Android P56): `leaveRequestCheck`, `leaveAllowanceWarningText`, `leaveYearLabel`, `leaveAllowanceDaysText`, `LEAVE_REQUEST_DAY_TAKEN_MESSAGE`. Owner decision 14 Dec: every app shows the iPhone's warning; web My leave replaces its shorter current-year line and refuses a day already on leave at Send too.
- Contract fixtures: `ruleCalls` for every new export.


## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
