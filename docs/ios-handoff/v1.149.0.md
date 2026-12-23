# iOS follow-on — rulebook 1.149.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.148.0 → 1.149.0
Packed hash: 8cab4a89e797d3dfc20351cce9b542b92eab0af6f62b21691ae0b8ba44010fdd
Rulebook sha256: 1244b0c05af9075b0b688de15c54351ff680e91171f9c01cc662f6c3454485b4
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: a85a8a3cfa50f49112ba5ba5dd46d3461485c9026742c3da53e6024d0764c04d
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ADMIN_CLASH_WARNING_TITLE, BOOKING_PERSON_PAYE_NOTE, CLASH_FULL_DAY_WINDOW, JOB_SCHEDULE_EDIT_GROUP_LABEL, JOB_SCHEDULE_NO_BOOKINGS_TEXT, MANAGER_CLASH_WARNING_TITLE, OPERATIVE_CLASH_WARNING_TITLE, UNBOOKED_LABOUR_WARNING_TITLE, UNVERIFIED_OPERATIVE_WARNING_TITLE, WARNING_CARD_ACTION_LABELS, WARNING_DISMISS_COPY, WARNING_DISMISS_TYPE_LABELS, WARNING_REMOVED_NOTICE_TYPE, bookingLeaveGroupWriteFields, bookingPersonIsPayeOnDay, clashDismissKeys, clashDurationText, clashEntryInterval, clashEntryIsAllDay, clashEntryOverlapMinutes, clashEntryTimeText, clashEntryTitle, clashOverlapAnalysis, clashPlacesWord, clashWarningTitle, jobScheduleDayList, qualificationDismissWriteFields, unbookedWarningDays, uniqueResolutionKeys, warningCard, warningDismissDayText, warningDismissRequest, warningDismissWrites, warningHoursText, warningRemovedNotice
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingPersonPaye.ts, lib/canonical/bundleEntry.ts, lib/canonical/clashRows.ts, lib/canonical/clashTimeline.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/jobScheduleDayList.test.ts, lib/canonical/jobScheduleDayList.ts, lib/canonical/warningCards.test.ts, lib/canonical/warningCards.ts
Done when:
- [ ] Packed hash in iOS equals 8cab4a89e797d3dfc20351cce9b542b92eab0af6f62b21691ae0b8ba44010fdd
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 1244b0c05af9075b0b688de15c54351ff680e91171f9c01cc662f6c3454485b4)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.149.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.149.0

- **Warning cards and Dismiss are one rule** (§5, §13; Android P63, P64). New `lib/canonical/warningCards.ts`: `warningCard` (title, priority and words of every card), `clashWarningTitle`, `unbookedWarningDays` (one unbooked card per organisation day), `warningDismissRequest`, `clashDismissKeys`, `warningDismissWrites`, `qualificationDismissWriteFields`, `warningRemovedNotice`, `WARNING_DISMISS_COPY`, `WARNING_CARD_ACTION_LABELS`. New `lib/canonical/clashTimeline.ts`: `clashOverlapAnalysis`, `clashEntryTitle`, `clashEntryTimeText`, `clashDurationText` and their helpers. Moved from web, whose own copies are deleted; reuses `clashPairKey`, `clashResolutionKey`, `warningResolutionWriteFields`, `qualificationDismissKey`, `companyActivityRecipients` unchanged. `managerClashRows` rows gain `personLevel`.
- **An admin's clash reads "Admin booking clash" on every app** (owner 23 Dec), on the card, in the Dismiss question and in the notice; web said "Manager booking clash". **The notice's grammar**: "dismissed **an** operative / admin booking clash / unbooked labour warning" (it said "a"). No other web word, row, key or write changes, except that a Dismiss now also leaves alone a clash pair approved under the older pair order (before 1.53.0).
- **The day list of a job's schedule** (§21; Android P157). New `lib/canonical/jobScheduleDayList.ts`: `jobScheduleDayList` (day title, "3 booked", the iPhone's overtime figure, "Group booking · 3 people") and `bookingLeaveGroupWriteFields`. From the iPhone's list; firms show start to finish only and never count in the day's overtime, and a booking leaves its group only when the edit is saved (owner 23 Dec). Web's Scheduling page is unchanged.
- **The PAYE note on Edit booking** (§25; Android P73). New `lib/canonical/bookingPersonPaye.ts`: `bookingPersonIsPayeOnDay`, `BOOKING_PERSON_PAYE_NOTE`. Phones only; web shows no note.

## iOS work for 1.149.0

# iPhone work (line numbers: origin/main cd9b924f)

1. **Deleting a booking from a clash card must not dismiss the clash** (owner 20 Dec, row 16) — `Project Planner/Views/WarningsDetailView.swift` `removeOperativeBooking` (1255) and `removeManagerBooking` (1267): delete only that booking; remove the dismiss that follows it (it runs even when the delete was refused). The clash leaves by itself when it is no longer one.
2. **Dismiss** — `confirmRemoveWarning` (1191), `warningsToDismiss` (1220) and `Core/WarningResolutionStore.swift` `dismissResolutionKeys` (435) → `warningDismissRequest(...)` for the keys, `warningDismissWrites({ keys, resolvedKeys, … })` for the documents, one batch.
   - Already done on the iPhone: a cluster of three or more bookings writes its own key and every overlapping pair's (`dismissResolutionKeys`, used at 392). The change is only where the keys come from.
   - A key already resolved (an approved pair, in either pair order) is left as stored; the iPhone overwrites it today.
3. **Notice** — `Core/NotificationService.swift` `notifyWarningRemoved` (959–980) → `warningRemovedNotice`. `relatedId` is the card's first warning key (today nil), the row id comes from `dedupeKey` (today a random UUID; `dedupeKey` is null only when the request has no key: then keep a random one), and the name is the name, else the email, else "Someone" (today "An admin"). The words say "an operative booking clash", not "a". Write it only once the dismissal is saved. Recipients stay `companyActivityRecipients`.
4. **One unbooked card a day** — `groupUnbookedLabourByDay` (625) → `unbookedWarningDays`.
5. **Titles and words** — `Models/WarningModels.swift` `bookingClashTitle` (50), `removalNotificationDetail` (94), `resolvedPersonKind` (242); `Core/WarningsComputation.swift` `clashPersonKind` (1627), `formatOverlapSummary` (1649); the card words in `WarningsDetailView.swift` (741, 888, 1024–1036, 1639–1699) and `WarningTimelineMath` → `warningCard`, `clashWarningTitle`, `clashOverlapAnalysis`, `clashEntryTitle`, `clashEntryTimeText`.
   - Overlap reads "2.5h overlap" (owner 23 Dec). The admin title is already the iPhone's; `managerClashRows` rows now give `personLevel`.
   - `Views/WeeklyReportView.swift:1537` prints the clash title: keep whatever it prints today.
6. **Expired qualification** — `WarningsDetailView.swift` `dismissExpiredQualification` (1133) and `Project Planner/FirebaseBackend.swift` `dismissExpiredQualification` (about 9332) → `qualificationDismissWriteFields`.
7. **Job day list** — `Views/ProjectDetailView.swift` 1900–1960 (titles, counts, overtime), 2230–2490 (day card, group header, rows), 2901–2925 (filters) → `jobScheduleDayList`. People's names stay `scheduleRowPerson` and a firm's the Sub Contractors list. **The booked contact names under a firm must not drop off**: the rule does not return them, so read them from the booking (`bookedOperativeNames`), found by the row's `bookingId`. Pending marks and who may tap a row stay in the app.
   - Visible changes: a firm's row shows start to finish only and its hours leave the day's "+OT" (owner 23 Dec); day and month words are English, not the phone's language; an overtime that rounds to 0 is not shown; a rate prints exactly ("x1.25", today "x1.2").
8. **Editing one booking of a group** — `detachBookingFromGroupAndEdit` (2358) removes the group before the editor opens, so Cancel still leaves the group. Open the editor first and add `bookingLeaveGroupWriteFields(booking)` to the **same** update as the saved edit (owner 23 Dec). `remove` means a field delete.
9. **PAYE note** — `Views/BookingHoursEditSheet.swift` `LabourBookingEditOptions.isPaye` (2405–2417), used at `ProjectDetailView.swift` `isPayeOperativeBooking` (2541) → `bookingPersonIsPayeOnDay`; words `BOOKING_PERSON_PAYE_NOTE` (1192). Null shows no note. While private pay is on, pass users with their pay profile laid over (`overlayPayProfile`).
10. Contract fixtures: `ruleCalls` gain 80 calls over 22 functions; no older call changed.

`minimumIosBuild` not needed.

# Android (unblocked)

- **P63, P64** `ui/warnings/WarningsScreen.kt` (Dismiss beside Approve, about 434; card words, about 451) and `WarningsActions.kt`: `warningCard`, `unbookedWarningDays`, `warningDismissRequest` → `warningDismissWrites` → then `warningRemovedNotice`; `qualificationDismissWriteFields` for an expired qualification. Pass every resolved key as `resolvedKeys`.
- **P157** `ui/schedule/JobDayList.kt`, `JobDayListSection.kt`: `jobScheduleDayList` replaces the hand-built order and gives counts, overtime and groups. Pass `jobId` when the bookings are not already only that job's. "Edit" on a grouped row adds `bookingLeaveGroupWriteFields` to the save.
- **P73** `ui/booking/BookingEditorUi.kt:56` `payeNote`: `bookingPersonIsPayeOnDay(...) == true`.
- C1 and C2 were already in the rulebook (1.146.0).

## New rulebook sections

- 1.149.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
