# iOS follow-on — rulebook 1.160.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.159.0 → 1.160.0
Packed hash: a8a033c49699e0be1e71cf89c84f894aabbd99a8b2a56ebd24043319ae064a79
Rulebook sha256: a94925c7464db69483f13a6f56039246993cfb4bb9d7ceea333349ce64d8d5ea
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 39da37f6d710443488a410672c0c62dd7132e50da6003b41ecacc82ae9c2fba6
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: editHoursOnlySave, editSlotHoursChanged, findJobActiveUser, inviteTradeFields, materialOneOffRecipientsWith
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/createDocuments.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/editBookingSlot.ts, lib/canonical/index.ts, lib/canonical/jobActiveUsers.ts, lib/canonical/jobBadges.ts, lib/canonical/launchDisplay.test.ts, lib/canonical/launchR5.test.ts, lib/canonical/leaveDisplay.ts, lib/canonical/leaveLists.test.ts, lib/canonical/leaveLists.ts, lib/canonical/materialSend.ts, lib/canonical/r1149.test.ts, lib/canonical/staffTrade.ts, lib/canonical/subcontractorBookingPeople.ts, lib/canonical/userForms.ts
Done when:
- [ ] Packed hash in iOS equals a8a033c49699e0be1e71cf89c84f894aabbd99a8b2a56ebd24043319ae064a79
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 a94925c7464db69483f13a6f56039246993cfb4bb9d7ceea333349ce64d8d5ea)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.160.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.160.0

- **The owner's answers of 23 Dec** to the questions of 1.144.0 and 1.147.0, on web. Web keeps no copy of these rules.
- **Edit booking** (§4.3): a booking saved without changing its hours keeps its stored slot, start, finish and "No unpaid break" (`editSlotSave`, new `editSlotHoursChanged`, `hoursChanged`). Before, web's Daily Overview booking sheet and Scheduling / My Schedule's Edit booking wrote a Full day, AM or PM with no times and the break back on: Full day with "No unpaid break" £170 → £160, Full day stored as 07:30–18:00 £220 → £160 (07:30–16:00 day, 30 minutes unpaid break, £20 an hour); both now stay. Scheduling and My Schedule's Edit booking calls the same rule and keeps Evening and Overtime (£120 and £60 stay; they were saved as a Full day, £160). Web's own slot list and slot reader are deleted. Times typed or a break switched under Custom count after going back to the stored slot, and a booking with no slot word reads as Full day. The lunch question is not asked for an Evening or Overtime booking nobody changed. The read-only My Schedule on web now shows a manager schedule booking with its own "No unpaid break" and overtime rate, so its hours match Daily Overview.
- **Edit a sub contractor booking** (§4.3): new `editHoursOnlySave`. Web rewrote an untouched booking as custom hours, so its days on the Weekly report went from 1.00 to 1.06 (Full day) and 0.5 to 1.06 (AM); both now stay. A stored AM or PM opens on its own half (`editSlotChoices`), so choosing the whole day on it is saved.
- **A job's Active users** (§21): hours by each booking's own day, overtime rate and the weekend rule; one row per person for labour and manager schedule bookings; former and unknown people and missing firms listed; the tile and the list use one fold (`jobBookedPersonFolder`), so they agree; `unlinked` is gone from the result; new `findJobActiveUser`. `canViewJobActiveUsers` takes the roster and lets in every manager of the job, linked by any id. The list says how many different days a person was booked; it counted two bookings on one day as two days.
- **A sub contractor booking's people** (§37): `subcontractorBookingPeopleWriteFields` takes the stored booking: the same people write nothing, others write ids and names together. Web cleared the names while the firm loaded, when a contact had left it, and when the booking had names without ids. An id picked twice is stored once.
- **Leave** (§9): "Your requests" newest first (`leaveRowsForPerson`); web's day counts on leave cards leave out the region's bank holidays, once loaded. The phones' lists (`leavePhoneLists`) no longer join leave booked back to back: one row per record, `recordIds` always one id.
- **Material send** (§28): new `materialOneOffRecipientsWith` (typing an address again replaces it, as web already did). A fourth typed address is now said on Add and on Send, and nothing is sent; web left it out and sent to the other three without a word. A send record stores the sender's name only (web already).
- **An admin is added with no trade** (§11): new `inviteTradeFields`; `invitationCreateFields` and `invitePlaceholderUserCreateFields` leave it out. Web's Add user saved "Electrician" unless it was changed.
- **Names** (§28): the two Overtime places, the Settings header and the email's sender line named as a follow-up in 1.147.0 now call `personSignatureName`, and the test that refuses a new copy also refuses the joined form. Whose name wins is unchanged (the person's name in that company, then their profile, then their email).
- After launch, not built: web remembering an unconfirmed send so "Press Send again" is safe.
- Contract: `ruleCalls` for each.

## iOS work for 1.160.0

## iOS work (the owner's answers of 23 Dec)

Line numbers are iOS `main` at cd9b924f.

**1. Pay first: My Schedule's Edit booking changes a booking nobody changed.** `Project Planner/Views/MyScheduleView.swift` 1165–1170 (manager schedule) and 1218–1224 (labour) write `.customHours` with the sheet's times on every Save. On a 07:30–16:00 day at £20 an hour an untouched AM goes from £80 to £160. Use `editSlotSave` below, and raise `minimumIosBuild` to that build.

| Swift copy | Rulebook function |
|---|---|
| `Project Planner/Views/BookingHoursEditSheet.swift` `ScheduleBookingEditSave` (2262–2395), used by `DailyOverviewView.swift` (1096, 1243, 1308), `ProjectDetailView.swift` (2090–2180), and `MyScheduleView.swift` as above | `editSlotChoices` to open, `editSlotSave({ chip, collection, times, openedTimes, stored })` to save. When `hoursChanged` is false write none of the four fields |
| `Project Planner/Views/ProjectActiveOperativesView.swift` its rows, hours and who may open it | `jobActiveUsers(input)`, `findJobActiveUser(people, rowId)`, `canViewJobActiveUsers(viewer, job, managers, roster)`, `jobActiveUserHoursText` |
| `Project Planner/Core/Rulebook+PeopleHome.swift` 406–411, `ProjectDetailView.swift` 492–515, the tile's number | also pass `formerPeople` to `jobTileBadges`, so the number equals the list |
| `Project Planner/Core/SubcontractorStore.swift` `saveBooking` (124–137) | `subcontractorBookingPeopleWriteFields(contactIds, firm, stored)`: write only the fields it returns; `{}` means leave the people alone |
| `Project Planner/Views/SubcontractorBookingEditSheet.swift` 129–141 `saveBooking` (opened from `DailyOverviewView.swift` 1194 and `ProjectDetailView.swift` 356, 2188): every Save writes `.customHours` with the break off, so an untouched Full day goes from 1.00 to 1.06 days on the Weekly report and an AM from 0.5 to 1.06 | `editHoursOnlySave({ times, openedTimes, stored })`: write none of the four fields when `hoursChanged` is false |
| `Project Planner/Views/HolidayView.swift` 1419, 1452, 2023 joined leave rows and the request order | `leavePhoneLists` / `leavePersonPageLists` (1.152.0): from 1.160.0 one row per record, `requests` newest first; delete the Swift joining |
| `Project Planner/Views/MaterialsSendListSheet.swift` 436–442 Add, 428 the limit, `pendingOneOff` 564–572 | `materialOneOffRecipientsWith(rows, recipient, { savedContactEmails, senderEmail })`: use `rows`, show `message`. Add stays enabled at the limit, so the message can be shown. **Send too:** today a fourth address typed and not added is left out and the email still goes to three. Show `message` and send nothing |
| `MaterialsSendListSheet.swift` 674–686 `senderSignature` | `sentBy` is `personSignatureName(user)` only: no phone, email or company |
| `Project Planner/Views/AddUserView.swift` 1661–1662 the invite's trade | the iPhone already sends no trade for an admin (`needsTrade`). Take the two fields from `inviteTradeFields(level, { tradeTypePreset, tradeTypeCustom })` and `needsTrade` from `inviteNeedsTrade(level)`, so there is one rule. Lines 150–156 are the ghost form: leave them |

**What to know:**
- `editSlotSave` compares the times and break on screen with those the sheet opened with, whatever slot is selected. Always pass `times`, `openedTimes` and the break, for a named slot as well. Picking a chip must not change the times or the break kept behind it, or going to Custom and back would count as a change.
- `savedContactEmails` is every saved contact of every wholesaler, and `senderEmail` the signed-in person's. Those addresses take none of the three places.
- The people of a sub contractor booking: `{}` for the same people, else always ids and names together. Do not let someone change the people before the firm has loaded.
- Show `jobActiveUsers` `days` as "N days", never the number of bookings: two bookings on one day are one day.
- A sub contractor booking stored as AM or PM opens on its own half (`editSlotChoices` `openedTimes`), so choosing the whole day on it counts as a change.
- `jobActiveUsers` no longer returns `unlinked`. Everyone is in `people`; `unresolved` marks a person with no profile to open.
- `inviteNeedsTrade` and `inviteTradeFields` are for an invite, never the ghost form.
- `materialRecipientAdded` stays for "is it in the list", but it must not switch Add off.
- "Pressing Send again is safe" stays on the phones only. The website gets it after launch.

## Android work

- `app/src/main/java/us/projectplanner/android/ui/booking/BookingEditorController.kt` 273–280 → `editSlotChoices`; 773–777 → `editSlotSave`. Leave the four fields out when `hoursChanged` is false. Pay: check an untouched Full day with "No unpaid break", an Evening and an Overtime.
- `app/src/main/java/us/projectplanner/android/ui/materials/MaterialSendListController.kt` 166–176 and 239–251 → `materialOneOffRecipientsWith` with `savedContactEmails` and `senderEmail`; `sentBy` is `personSignatureName` only. `SendEmailUi.pending` drops a fourth typed address in silence and `beginSend` still sends to three: show the message and send nothing; keep Add enabled at the limit.
- Sub contractor Edit booking (`BookingEditorController.kt`, no break controls) → `editHoursOnlySave`. An untouched save already writes nothing there; check an untouched Full day and AM stay so.
- `SubcontractorBookingSaver.kt` 70 and 127 → `subcontractorBookingPeopleWriteFields(contactIds, firm, stored)`.
- `core/rulebook/src/main/java/us/projectplanner/android/rulebook/PeopleFormRules.kt` 159, the stand-in for `inviteNeedsTrade` → `inviteNeedsTrade` and `inviteTradeFields`.
- Active users → `jobActiveUsers`, `canViewJobActiveUsers`; My annual leave → `leavePhoneLists`: from this version one row per record, never joined (`recordIds` holds that one id).

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync.

## New rulebook sections

- 1.160.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
