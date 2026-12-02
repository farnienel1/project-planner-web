# iOS follow-on — rulebook 1.102.0

Generated 2026-12-02 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.102.0 → 1.102.0
Packed hash: 187b83b9459a100864d5b23a887778355ba32dc9fd6f26cff8e43a73ad881a46
Rulebook sha256: 978376126a8c4659c0d4fc5919ea1e177ea9d0f9252f1fc9d618ade39480ea52
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 713114761ecf204c48aba9480e004c0e725c00286dc2c9818f2574d36c98cf92
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TIMESHEET_CHANGE_PAY_CHANGED_BACK_PERSON
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/index.ts, lib/canonical/timesheetBookingChanges.ts, lib/canonical/timesheetClarity.ts
Done when:
- [ ] Packed hash in iOS equals 187b83b9459a100864d5b23a887778355ba32dc9fd6f26cff8e43a73ad881a46
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 978376126a8c4659c0d4fc5919ea1e177ea9d0f9252f1fc9d618ade39480ea52)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.102.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.102.0

- **Pending people cannot be booked** (§11, owner decision 2 Dec, (a)): new `personSignUpPending` (`passwordSet === false` or status pending; a missing field reads as signed up), `isBookablePerson` (`lib/canonical/userRosterSegment.ts`); unbooked labour's "finished sign-up" test is `personSignUpPending` (a `status` of "Pending" in another letter case now counts too). Web: the Schedule wizard (`buildSchedulablePeople`: no pending operative invite, no Operatives row on a pending email), Quick Add on the job week grid, Book labour, leave-cover people (`leavePeopleFrom`); a kept pending placeholder never hides the live account (`preferBookableAccount`). Existing bookings unchanged and still shown.
- **Pay compared on bookings the line manager edited** (§8, decision (c)): `timesheetPayCompareSkippedBookingKeys` takes `{ signedOff }` — after the counter-signature a reviewer-edited booking is compared (only removed ones and `edited` / `declined` line reviews are skipped); the opened sheet, the rate notice and the working-hours notice use it.
- **Export compares pay itself** (§8): web `periodBookingChanges` takes `{ payLoaded }` (and its cache keys on the person object); `prepareExport` passes it once the pay inputs are ready.
- **Pay rows in "Changed since you signed"** (§8, item 4): `signedTimesheetChangeDetails` rows `kind: 'pay'`, `payRows`, `TIMESHEET_CHANGE_PAY_REASON`, `TIMESHEET_CHANGE_PAY_CHIP`; `timesheetNextStep` pay reason (`TIMESHEET_NEXT_STEP_PAY_CHANGED_REASON`, `timesheetChangeIsPayOnly`, new optional ids on `change`).
- **A marker whose change was undone** (§8, item 5): with `payLoaded`, `signedTimesheetBookingChanges` never settles a current marker (review of #486: otherwise list and page disagree and nobody can act) — it waits for the person before the counter-signature and the line manager after, until their signature replaces it. When every marker day's bookings pay what was signed again, only the wording changes: `payChangeMarkerChangedBack`, `TIMESHEET_CHANGE_PAY_CHANGED_BACK_PERSON` / `TIMESHEET_CHANGE_PAY_CHANGED_BACK`.
- **⚙ writes only changed fields** (§8, item 6): `timesheetReviewBookingEditWrites` writes `isBreakRemoved` only when it differs from the stored value (missing = false).
- **Wording** (§8, item 7): `timesheetReviewerChangesForPerson(...).summary` says "removed" / "changed or removed".
- Not built (owner question (d)): reports keeping the last signed figures with "Awaiting line manager approval" after a pay change; `timesheetChangeIsPayOnly` is the test such a rule would read.

## iOS work for 1.102.0

# iOS notes for 1.102.0 (owner decisions 2 Dec)

Call the packed rulebook through `CanonicalBusinessEngine`; keep no Swift copy of any rule below.

## (a) Pending people cannot be booked anywhere → `isBookablePerson` / `personSignUpPending`

A pending person is a users document that has not finished sign-up (`passwordSet` exactly false, or `status` pending in
any letter case); never a ghost. A missing `passwordSet` reads as signed up (as `parseUserDocument` does). Existing bookings of a pending person stay and are still shown; only new bookings are
refused.

- `Core/ScheduleBookingConflictSupport.swift` — `ScheduleBookablePersonBuilder.operativesForScheduling` (its comment says
  "`passwordSet` is not required"; it now is) and `build` (`users where user.passwordSet …` for managers): offer only
  users for whom `isBookablePerson(user)` is true, and leave out any Operatives row on a pending invite's email (unless a
  signed-up users document shares that email). Used by `Views/ScheduleOperativeView.swift` (Scheduling wizard / Select
  Operatives, lines ~433 and ~581).
- `Views/BookLabourFlowView.swift` — candidates come from `unbookedLabourRowsOnDay` / `leaveCoverageRows` (already
  without pending people); also skip a candidate whose users document is not `isBookablePerson` (a leave-cover row).
- Quick Add: `Views/ScheduleQuickAddSheet.swift`, `Core/ScheduleWeekGrid.swift`, `Views/ProjectDetailView.swift` — a
  row whose account is not `isBookablePerson` gets no Quick Add (the booking itself stays on the grid).
- Leave-cover people (wherever iOS builds `LeavePerson`s for `leaveCoverageRows`): only `isBookablePerson` people; an
  Operatives row on such a person's email is not a second person (web `leavePeopleFrom`).
- A kept pending invite placeholder must never hide the person's live signed-up account on the same email (or the one
  listing it in `formerUserIds`): where Book labour or the week grid resolves a row's account and gets a non-bookable one,
  use that live account (web `preferBookableAccount`, used by `bookLabourUserForRow` and the week grid's Quick Add).
- My Schedule books the signed-in person only (never pending); Daily Overview's booking sheet edits an existing
  booking (no person picker); subcontractor flows book firms, not users — no change.
- Web change for reference: `lib/scheduling/scheduleRosterUtils.ts` `buildSchedulablePeople`,
  `components/projects/scheduling/ProjectScheduleWeekOverview.tsx` (Quick Add), `lib/book-labour/candidates.ts`.

## (c) Pay compared on bookings the line manager edited, once signed off

No Swift change: the packed `signedTimesheetBookingChanges` now compares a reviewer-edited booking's pay with the signed
copy after the counter-signature (only removed bookings and `edited` / `declined` line reviews are skipped). Sync the
script; an iPhone that passes `payLoaded: true` on the opened sheet sees it.

## Export compares pay itself

- `Views/InvoicingView.swift` — the export loop (`SignedTimesheetChanges.change(...)` ~5791, re-checked before
  `exportedAt` is stamped): pass `payLoaded: true` once the person's pay inputs (pay profile overlay, rate history,
  organisation working hours) have loaded, as web `prepareExport` now does. Without it a pay change with no server
  marker yet could be exported on the stale signed copy.

## Explain pay changes

- `signedTimesheetChangeDetails` returns rows of `kind: 'pay'` (chip "Pay changed", amber): before = the signed amount,
  after = "£260.00 (pay rate / working hours changed)"; marker-only rows (no pay loaded) name the day with no amount.
  New result field `payRows`; `bookingRows` no longer counts pay rows. Render them like the other rows (iOS change card
  in `Views/InvoicingView.swift` ~3017 / ~6692).
- `timesheetNextStep`: pass the change's `changedBookingIds`, `addedBookingIds`, `removedBookingIds`,
  `snapshotGapBookingIds`, `payChangedBookingIds` and `payChangeMarked` in `change` — when only pay changed the line reads
  "… — pay changed (pay rate or working hours)".

## A marker whose change was undone

- A marker is never settled (review of #486): `signedTimesheetBookingChanges` reads it as the lists do until the next
  signature (the person signs again before the counter-signature, the line manager after). When, with `payLoaded: true`,
  pay is back to what was signed, the result carries `payChangeMarkerChangedBack: true` and the card row reads
  `TIMESHEET_CHANGE_PAY_CHANGED_BACK_PERSON` / `TIMESHEET_CHANGE_PAY_CHANGED_BACK`. Nothing to build beyond rendering
  the row.

## ⚙ writes only changed fields

- `timesheetReviewBookingEditWrites` now writes `isBreakRemoved` only when it differs from the stored value (missing =
  false). Check `Views/TimesheetManagerReviewSupport.swift` passes the stored booking as read (it does not add a
  default `isBreakRemoved: false` before the call).

## Reviewer changes card wording

- `timesheetReviewerChangesForPerson(...).summary`: "1 booking removed by Pat Lee" when every row is a removal, "3
  bookings changed or removed by Pat Lee" when some are. Shown as returned.


## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
