# iOS follow-on — rulebook 1.161.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.160.0 → 1.161.0
Packed hash: a1145f535952fd529731a2eecb673c7b19faceefac0991e5cca5b2c66a2a6878
Rulebook sha256: 4709d24572b1c2f33af10a255447db288a9767920f016b424bfedf748441688a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 4acf3a94325eba32eadc7bbf35966dde96b81b4a79490f1b7969079be3b03f02
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: OPERATIVE_ROWS_TIDY_CHANGED_MESSAGE, OPERATIVE_ROWS_TIDY_LABEL, OPERATIVE_ROWS_TIDY_REFUSAL_MESSAGES, duplicateOperativeRowsTidyPlan, operativeRowsTidyConfirmText, preferredOperativeRow
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/dailyOverview.ts, lib/canonical/index.ts, lib/canonical/linkedRosterRow.ts, lib/canonical/operativeRowPreference.ts, lib/canonical/operativeRowsTidy.ts
Done when:
- [ ] Packed hash in iOS equals a1145f535952fd529731a2eecb673c7b19faceefac0991e5cca5b2c66a2a6878
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 4709d24572b1c2f33af10a255447db288a9767920f016b424bfedf748441688a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.161.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.161.0

- **Missing hours in their own column** (§6; owner 23 Dec). `dailyOverviewDay` also returns `unbookedRows` (`{ personId, personKey, name, missingHours, missingHoursText, bookingText }`), the people of `unbookedNames` in the same order. Web Home "Who's on today" shows an unbooked person's name alone and "−8h" in red in the Hours column (it read "Sam Lee (missing 8h)" with "—"), and "Not fully booked" instead of "Nothing booked" for a person with a booking that day. `unbookedNames` and every other Daily Overview figure and word are unchanged (all golden days compared).
- **Keep one row** (§11; owner 23 Dec: "Check this and fix this please"). New `lib/canonical/operativeRowsTidy.ts`: `duplicateOperativeRowsTidyPlan`, `operativeRowsTidyConfirmText`, `OPERATIVE_ROWS_TIDY_LABEL`, `OPERATIVE_ROWS_TIDY_CHANGED_MESSAGE`, `OPERATIVE_ROWS_TIDY_REFUSAL_MESSAGES`. Settings → Data health "People with more than one Operatives row" gets a button per person: one row stays active, the others are switched off, nothing is deleted and pay is never written. A qualification stored without a name on one row is taken from another row that names it, and a blank first or last name is filled. The question lists what is copied, what differs and what is not copied. Refused for different names, different email addresses, no login, or when the person has no rate of their own and the rows' pay differs.
- **One preferred row** (§11). `preferredOperativeRow` / `compareOperativeRows` (new `operativeRowPreference.ts`) is written once and used by `linkedRosterRowFor`, `schedulablePeople` and the tidy plan; `preferredOperativeRow` is packed for the phones. A profile save on a person with two active rows now updates the preferred row, not the first in the list. `timesheetLinkedOperative`, the row whose rate is read when a person has no rate anywhere else (§8), keeps the choice it had, so no pay changes.
- Web: the row a qualification save creates now runs the duplicate check (`operativeRowDuplicateOf`) and is refused while the list has not loaded.

## iOS work for 1.161.0

## iOS work (Keep one row, missing hours on Home)

Line numbers are iOS `main` at cd9b924f.

**1. A tidied Operatives row must stay off (do this first).** After an admin presses **Keep one row** on the website, a staff iPhone can switch the other row back on.
- `Project Planner/Core/OperativeStore.swift` 1139–1144 `operativeRow(for:in:)` returns the **first** row whose `GhostRulebook.dedupeKey` matches, active or not. `UserStore.syncTargetOperativeRow` (`Project Planner/Core/UserStore.swift` 4638) uses it, and `syncActiveOperativesWithUserAccounts` (4643, 4659) then sets `isActive = true` on that row.
- Take every row with that key and ask `CanonicalBusinessEngine.preferredOperativeRow(a, b)` for the one to use (active, then the most qualifications, certificates and expiry dates, then the newest `updatedAt`, then the lowest id). Pass each row's `id`, `isActive`, `qualifications`, `qualificationCertificateURLs`, `qualificationExpiryDates` and `updatedAt`. Do the same for the `linkedUserId` fallback below it. No Swift copy of the order.
- `syncActiveOperativesWithUserAccounts` needs nothing else: with an active row there, the target is already active.
- Tests: the switched-off row listed first beside an active one (the active one is the target, the other is not written); both off (the row with more qualifications); the same answer with the list reversed; level rows (lowest id); a ghost with no email never gets another no-email row.

**2. Other "first row on this email" lookups** call the same function: `Project Planner/Views/ManageUsersView.swift` 1881, `Project Planner/Views/HolidayView.swift` 2010, `Project Planner/Views/OperativeAnnualLeaveViews.swift` 1800, `Project Planner/Core/WorkAccess.swift` 129. Until then a qualification edit can go to the switched-off row, which gives no expiry warnings.

**3. Profile saves.** `Project Planner/Core/Rulebook+LinkedRosterRow.swift` 167 `rowDocuments`: also pass `qualifications`, `qualificationExpiryDates`, `qualificationCertificateURLs` and `updatedAt`, so `linkedRosterRowFor` picks the preferred row.

| Swift copy | Rulebook function |
|---|---|
| `OperativeStore.swift` `operativeRow(for:in:)` | `preferredOperativeRow(a, b)` |

**Nothing to build:** Home "Who's on today" (the iPhone Home has no such table; `unbookedNames` on Daily Overview is unchanged) and the **Keep one row** button (no Data health screen on the iPhone).

`minimumIosBuild` not needed. Until step 1 ships a tidied person can come back on the Data health card; press the button again.

## New rulebook sections

- 1.161.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
