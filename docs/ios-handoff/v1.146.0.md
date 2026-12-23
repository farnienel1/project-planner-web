# iOS follow-on — rulebook 1.146.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.145.0 → 1.146.0
Packed hash: b86d20c049c4e268f02e96a4bf1786f0aa5560770c7cd7551f2f848b41120323
Rulebook sha256: 0542d87ab484476cb04e0e906c5f28edc8bf666e3e4f63f37e2f4b7945b70190
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 09416b5460002d494948c54d349f1eaa764588f3dbac64dd6542b215410b2f58
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: EDIT_USER_TRADE_REQUIRED_MESSAGE, VARIATION_NUMBER_REQUIRED_MESSAGE, VARIATION_TRACKER_ADDED_DESCRIPTION, bookLabourCandidates, bookLabourOperativeDraft, bookLabourUserForRow, editUserTradeError, newVariationNumberChoice, newVariationRow, overtimeReopenedNotifications, paymentRunModeChange, paymentRunSettingsAfterModeChange, personRoleChips, variationAddedNotices, variationCopyDocumentIds, variationEditFields, variationFields, variationItemCopyFields, variationLogEntryFields, variationLogSave, variationNoticeRecipients, variationRenumberCopyWrites, variationRenumberedNotices, variationRowWithCounters, variationRowWithStatus, variationSaveRow, variationStatusChangeFields, warningScopeListsUnbookedLabour
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookLabour.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/launchR4.test.ts, lib/canonical/organizationSettings.ts, lib/canonical/payeOvertime.ts, lib/canonical/timesheet-save-samples.json, lib/canonical/timesheetSavePlan.ts, lib/canonical/userForms.ts, lib/canonical/variationSaves.ts
Done when:
- [ ] Packed hash in iOS equals b86d20c049c4e268f02e96a4bf1786f0aa5560770c7cd7551f2f848b41120323
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 0542d87ab484476cb04e0e906c5f28edc8bf666e3e4f63f37e2f4b7945b70190)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.146.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.146.0

- **Book labour, overtime reopen notices, variation saves, the trade on Edit user and the payment run mode are rulebook rules** (Android launch P214–P216, P72, P132, P133, P247, P248, P303, P116). What web did moved unchanged, locked by a golden record taken before the move (`lib/testing/r1146Golden.test.ts`: rows, exact written documents, notices).
- **P214, P216** (§5): `bookLabourCandidates`, `warningScopeListsUnbookedLabour`, `personRoleChips`. **P215**: `bookLabourOperativeDraft`, new, based on the iPhone (the start after existing bookings); web does not call it (owner question).
- **P72** (§25): `overtimeReopenedNotifications`. Text only: stray spaces in a person's name are trimmed in the message their line manager gets.
- **P132 (a) (b) (e), P133, P247, P248** (§22): `variationSaveRow`, `variationFields`, `variationItemCopyFields`, `variationEditFields`, `variationLogEntryFields`, `variationLogSave`, `variationCopyDocumentIds`, `newVariationNumberChoice`, `newVariationRow`, `VARIATION_NUMBER_REQUIRED_MESSAGE`, `VARIATION_TRACKER_ADDED_DESCRIPTION`, `variationRowWithStatus`, `variationStatusChangeFields`, `variationRenumberCopyWrites`, `variationNoticeRecipients`, `variationAddedNotices`, `variationRenumberedNotices`. Web saves through these; its own copy ids, log entry, item copy and counters are deleted.
- **P303** (§11): `editUserAccess` answers `sections.trade`; `editUserTradeError`, `EDIT_USER_TRADE_REQUIRED_MESSAGE` (web does not call them: owner questions).
- **P116** (§4.5): `paymentRunSettingsAfterModeChange` (web Settings and organisation setup), and `paymentRunModeChange` packed.
- **Field order never counts in a shared rule** (§8, found by the iPhone checks): `lateExtraRowKey` matched a kept late extra by its fields in the order given, so on a phone, whose maps keep no order, `timesheetSavePlan` wrote the hidden rows after the others. Only the order of the list was wrong: no row, figure or decision changed, and web is unaffected. Every contract `ruleCalls` case now also runs with its fields reversed.
- Contract: `ruleCalls` for each.

## iOS work for 1.146.0

## iOS work (Book labour, overtime reopen notices, variation saves, the trade, payment run mode)

**Nothing breaks if you wait.** The iPhone keeps its own copies until it calls these.

| Swift copy | Rulebook function |
|---|---|
| `Project Planner/Views/BookLabourFlowView.swift` the people listed, chips and trade | `bookLabourCandidates(input)`, `warningScopeListsUnbookedLabour(scope)`, `personRoleChips(user)` |
| `BookLabourFlowView.swift` `pickCustomOperativeHoursView`: opening hours, Full day button, break switch, hours lines | `bookLabourOperativeDraft(input)`; call it again with `draft` after each change |
| `Project Planner/Core/OvertimeReopenNotice.swift` `send` | `overtimeReopenedNotifications(input)`; `after` nil for a delete |
| `Project Planner/Core/FirebaseBackend+Variations.swift` `saveVariation`, `saveVariationItemDocument`, `saveVariationToSettingsFallback` | `variationFields`, `variationEditFields`, `variationItemCopyFields`, `variationLogEntryFields` + `variationLogSave` |
| `Project Planner/Core/VariationStore.swift` `newVariationNumberChoice`; the new variation itself; status changes | `newVariationNumberChoice(typed, existing)`, `newVariationRow(input)`, `variationStatusChangeFields(row, change)` |
| `FirebaseBackend+Variations.swift` `applyVariationOrder`, `changeVariationNumber`: the two settings copies and the notices | `variationRenumberCopyWrites(input)`, `variationRenumberedNotices(input)`; new variations `variationAddedNotices(input)` |
| `Project Planner/Views/ManageUsersView.swift` the trade refusal (`Please choose a trade type…`) | `editUserAccess(...).sections.trade`, `editUserTradeError(before, after)` |
| `Project Planner/Views/OrganisationInvoicingSettingsView.swift` choosing a mode (`draft.paymentRunMode = mode`) | `paymentRunSettingsAfterModeChange(settings, nextMode)`: keep `draft` while editing, show and save `saved` |

**What to know:**
- Dates come back as epoch milliseconds. Turn every path in `timestampFields` into a Timestamp. A number written as it is breaks sorting.
- Read a variation with `variationSaveRow` before changing it. The edit is worked out against the copy the editor opened, never the server copy.
- `variationRenumberCopyWrites`: `item` is null when there is no `settings/variationItem_{id}`; do not create one.
- Pass `personIds` with every id the person goes by, and their bookings on every job for the day and the day before.
- Notices: add the id and `createdAt`, and send them after the save. A failed notice never stops the save.

**Waiting for the owner** (`docs/OWNER_DECISIONS.md`, 23 Dec P214 to P116): the evidence folder, the notice type and wording for a new variation, the trade on the website, switching the payment run mode, and hours when booking one person. Keep the iPhone's evidence folder and `variation_added` until then.

**The order of fields:** `timesheetSavePlan` no longer depends on it (it wrote hidden late extras after the others on a phone). The two failing `timesheetSavePlan` cases in `DailyOverviewDayContractTests` pass with this script. Compare `timestampFields`, `serverTimestampFields` and `serverTimeFields` without order.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync.

## New rulebook sections

- 1.146.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
