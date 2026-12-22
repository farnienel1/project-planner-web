# iOS follow-on — rulebook 1.139.0

Generated 2026-12-22 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.138.1 → 1.139.0
Packed hash: 36ea2b4697b8888361c1a4769d9722a6657827c5a5c07df63f64b33c63adba11
Rulebook sha256: 4d1f577969234b4f7f42879296854291ece61505cb5556789683d4d334f38c7e
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 5114869e21e99007f62424134dfe669c223d63f3e28cbaeae5add079352d9350
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: BOOKING_HOURS_CHANGED_NOTICE_TITLE, JOB_NUMBER_SUGGESTIONS_MAX, TIMESHEET_LOOKBACK_PERIODS, TIMESHEET_SUBMITTED_NOTICE_TITLE, bookingHoursChangedNotice, changedFirestoreFields, jobNumberSuggestions, lateExtraRowKey, lateExtrasForWrite, lateExtrasStoredLayout, lateExtrasUnreadAfter, payrollLineEditFieldsOf, personSignatureName, timesheetDocumentWriteFields, timesheetOwnerLateExtrasError, timesheetPeerSummaryText, timesheetSavePlan, timesheetSaveRefusal, timesheetSheetReviewEntries, timesheetSheetStoredExported, timesheetSubmittedNotice, timesheetsLandingIsAdmin, unreadLateExtraRows
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/changedFields.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/storedInstants.ts, lib/canonical/timesheet-save-samples.json, lib/canonical/timesheetNotices.ts, lib/canonical/timesheetPeriod.ts, lib/canonical/timesheetRevisions.ts, lib/canonical/timesheetSavePlan.ts
Done when:
- [ ] Packed hash in iOS equals 36ea2b4697b8888361c1a4769d9722a6657827c5a5c07df63f64b33c63adba11
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 4d1f577969234b4f7f42879296854291ece61505cb5556789683d4d334f38c7e)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.139.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.139.0

- **Saving a timesheet is a rulebook rule** (§8; Android launch P234), moved from web unchanged and locked by golden tests recorded before the move (`lib/timesheets/p234Golden.test.ts`: 27 named saves, a 1,690-case matrix, the stored map, export stamp and revision creates). New `timesheetSavePlan`, `timesheetSaveRefusal`, `timesheetDocumentWriteFields`, `timesheetSheetReviewEntries`, `timesheetSheetStoredExported`, `timesheetOwnerLateExtrasError`, `payrollLineEditFieldsOf`, `unreadLateExtraRows`, `lateExtraRowKey`, `lateExtrasStoredLayout`, `lateExtrasForWrite`, `lateExtrasUnreadAfter`, `changedFirestoreFields`. Web `saveTimesheetDraft` is a wrapper.
- `timesheetSignOffWriteFields`, `timesheetStatusWriteFields`, `timesheetExportWriteFields` add `set`, `timestampFields`, `serverTimestampFields` beside their `…Ms` keys; `timesheetRevisionCreateFields` adds `timestampFields`, `serverTimestampFields`.
- **Notices and small rules** (§8, §13): `timesheetSubmittedNotice`, `bookingHoursChangedNotice`, `timesheetPeerSummaryText`, `personSignatureName`, `timesheetsLandingIsAdmin`, `jobNumberSuggestions`, `JOB_NUMBER_SUGGESTIONS_MAX`, `TIMESHEET_LOOKBACK_PERIODS`, `TIMESHEET_SUBMITTED_NOTICE_TITLE`, `BOOKING_HOURS_CHANGED_NOTICE_TITLE`. Same words and ids as web and the iPhone.
- **"Someone"** for a person with no name and no email, in the reviewer's "needs sign-off" row and in the other line managers' row (its text and, because the text is part of it, its id); web wrote a blank name.
- **Review of P234:** the plan keeps late extras the device cannot read when the app leaves them out, reads stored times given as epoch milliseconds, and never writes an empty date over a stored one; web's price work and expense form needs its date.
- Contract: `ruleCalls` for each, inputs in `lib/canonical/timesheet-save-samples.json`; the plans are run against the security rules (`tests/timesheetSavePlan.rules.test.ts`).

## iOS work for 1.139.0

## iOS work (saving a timesheet, rulebook §8)

**Nothing has to change for this release.** Web's save moved into the rulebook unchanged; the iPhone's own save keeps working, and the builders it already calls (`timesheetSignOffWriteFields`, `timesheetExportWriteFields`, `timesheetRevisionCreateFields`) keep every key they had. New keys beside them (`set`, `timestampFields`, `serverTimestampFields`) are ignored by the typed decoders in `CanonicalBusinessEngine.swift` (`CanonicalTimesheetExportFields`) and by `Rulebook+TimesheetRevisions.swift`.

Wait for the owner's answers (`docs/OWNER_DECISIONS.md`, 22 Dec P234) before replacing `saveToCloud`: the two apps differ there and the rule holds web's way today.

| Swift copy (`Views/InvoicingView.swift` unless named) | Rulebook function | When |
|---|---|---|
| `saveToCloud` (which fields a save writes, deletes or refuses) | `timesheetSavePlan` / `timesheetSaveRefusal` | after the owner's answers |
| the stored map of a sheet | `timesheetDocumentWriteFields` | with it |
| the "Timesheet needs sign-off" row (`Core/NotificationService.swift`) | `timesheetSubmittedNotice` | any time; same words and id |
| the "Hours changed" row (`Core/NotificationService.swift`) | `bookingHoursChangedNotice` | any time; same words |
| the peer notice's text | `timesheetPeerSummaryText` | any time; it is part of the row's id, so both apps must match |
| the name beside a signature | `personSignatureName` | any time |
| "User Timesheets" or "Operative Timesheets" | `timesheetsLandingIsAdmin` | any time |
| job number suggestions | `jobNumberSuggestions` (returns the job rows) | any time |
| the 24 earlier pay runs | `TIMESHEET_LOOKBACK_PERIODS` | any time |

**When adopting the plan:** pass the stored sheet's times as `{ seconds, nanoseconds }` (epoch ms is read too, but not for a revision create); write each `timestampFields` value as a `Timestamp` and each `serverTimestampFields` key as `FieldValue.serverTimestamp()`; `create` is `setData(merge: true)`, `update` is `updateData`; add the write metadata. Hidden `lateExtras` rows are kept by the plan when `lateExtrasUnread` is left out.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync; no Swift test changes.

## New rulebook sections

- 1.139.0 — 2026-12-22

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
