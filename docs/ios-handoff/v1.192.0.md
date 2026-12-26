# iOS follow-on — rulebook 1.192.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.191.0 → 1.192.0
Packed hash: d0472affddde350597712592c905fd5e03b671b0ad286ec1e025aa18da403f02
Rulebook sha256: 20155915841fb68ec723d691bed7300e2655069385ba20a8cff9b137707a9ccf
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 50fe35b0344efa289b026fee44b8764886cb0cc6f7ef211165e3c5fd85523e17
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: LEAVE_NOTE_HINT, SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE, SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE, isSameSubcontractorBooking, signedTimesheetLineWords, subcontractorBookingSavePlan, timesheetLineSumAddsUp
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/companyStanding.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/formerPeople.ts, lib/canonical/formerPersonLink.samples.ts, lib/canonical/index.ts, lib/canonical/leaveDecisions.ts, lib/canonical/linkedRosterRow.ts, lib/canonical/ownCompany.samples.ts, lib/canonical/subcontractorBookingRepeat.samples.ts, lib/canonical/subcontractorBookingRepeat.ts, lib/canonical/timesheetDocument.ts, lib/canonical/timesheetExport.test.ts, lib/canonical/timesheetPayLineText.ts, lib/canonical/weeklyReportAsSigned.test.ts, lib/canonical/weeklyReportPay.ts, lib/canonical/weeklyReportTimesheets.ts
Done when:
- [ ] Packed hash in iOS equals d0472affddde350597712592c905fd5e03b671b0ad286ec1e025aa18da403f02
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 20155915841fb68ec723d691bed7300e2655069385ba20a8cff9b137707a9ccf)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.192.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.192.0

What was signed stands, one copy of a job's Health & safety, and no booking twice (owner, 26 Dec: yes to all twelve). Points 37 and 65 of the owner's list, and small corrections found while checking.

- **One copy of a job's Health & safety** (§1, point 37, website only): the phones' copy. What only the website's second copy held is moved over once per job, when its Health & safety is opened or saved on the website; then that copy is marked (`movedToPhonesCopy: true`) and no longer used. Nothing is deleted, and no signature that was given is lost: one that only the website's copy held (it kept them there alone from 25 June to 22 September) counts, with its picture and date. A talk or document a phone removed earlier can come back once. The company export leaves out the old copy once it is moved, unless it holds a signature the phones' copy has not.
- **The same sub contractor booking is made once** (§1, §2, §37, point 65): new `isSameSubcontractorBooking`, `subcontractorBookingSavePlan`, `SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE`, `SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE` (`lib/canonical/subcontractorBookingRepeat.ts`). The website reads the firm's bookings of the picked days from the server before it writes. The same press after a lost answer finds its own bookings; a new press that is an exact repeat is refused; when some days repeat, those are left out and the others are booked, as for the people. Repeats stored earlier stay.
- **What was signed stands in the Weekly report too** (§7): for somebody whose own company is another one, a sheet they signed that is not signed off yet is paid at the signed amount in the report's own rows and totals, as on the timesheet page. Until now the report used this company's rate of today, and its check line showed two different figures. `weeklyReportTimesheetInputs` marks those lines (`pricedAsSigned`, new) and `weeklyReportPayRows` reads them. Nothing stored changes.
- **Linking a former person leaves out a colleague's Operatives entry too** (§11, §16; found by the Android review): `formerPeopleForEmail` and `formerPersonLinkWriteFields` take an optional `operatives` (type `FormerPersonLinkEntry`), the company's `operatives` list whole. An id that is an entry of somebody else in it is neither offered nor linked, as Data health refuses it; the person's own entry and an id with no entry any more are linked as before. Without `operatives` the answers are the same as before. An entry with no email and no account is a person of its own, so it is left out. Entries that could not be read count as `rosterUnread`: nothing is linked, `FORMER_PERSON_LINK_FAILED_NOTE`. 23 new contract samples (12 + 11); no existing sample changes.
- **Which entries are somebody's no longer depends on the company their account names** (§11; found by the Android review): `ownStaffRows`, and `staffRowsActiveWrites` with it, missed an Operatives or Managers entry linked to somebody of another company, or on an email this company gave them, when the `user` given still named their own company (as the website's people list does) and the entry had another email or none. A manager could see somebody turned off here as Active, and Deactivate here left that entry on. Entries on the same email were always found.
- **A row of the timesheet PDF prints its sum only when it comes to its amount** (§8): "1.00 day × £225.00/day = £200.00" (an amount the line manager changed) reads "1.00 day · £225.00/day", with £200.00 in the Amount column. No amount or total changes. A signed row whose booking's live hours and rate do not make the signed amount (changed amount or hours, a new rate or PAYE since) reads from the signed copy when that copy's own hours and rate do make it, as the iPhone already does: "0.50 days × £225.00/day = £112.50". A signed line with no pay basis stored never has one guessed. New functions (exported; no app has to call them, `timesheetDocumentLines` does): `timesheetLineSumAddsUp`, `signedTimesheetLineWords`; `payLineDisplay` also answers `addsUp`.
- **A row whose amount was changed at signing never prints a quantity or a rate nobody had** (§8). Signing scales the stored days to the new amount, so £225 changed to £218 read "0.97 days × £225.00/day = £218.00" and 8 hours at £20 changed to £150 read "8.00 hours × £18.75/hr = £150.00". Now "1.00 day · £225.00/day" and "8.00 hours · £20.00/hr", with and without the booking beside it. When the signed copy does not say what the line was before (signed before 1.46.0, no pay basis, no rate at the time) and the booking has changed or is gone: the hours alone, "8.00 hours". Edit hours keeps its true sum.
- **Pay for no hours prints neither a quantity nor a rate** ("0.00 days · £0.00/day" beside £100.00 is gone).
- **`LEAVE_NOTE_HINT`** (§9, owner 26 Dec): "Please don't write medical details here.", beside every field for a note on annual leave.
- Web: the Weekly report's PDF and print page say "PROJECT PLANNER" (`WEEKLY_REPORT_BRAND`), not "PROJECTPLANNER".
- Web (§24, owner 26 Dec): a photo the browser cannot redraw (HEIC, or a damaged JPEG, PNG or WebP) is uploaded without the place it was taken (`withoutPhotoPlace`, `lib/security/photoPlace.ts`): the GPS part of its Exif, and an XMP or PNG text that holds a place, are blanked where they stand; the file keeps its length and the picture its bytes. A compressed XMP text in a PNG cannot be read here and goes whole. Never refused. When a hidden part cannot be read, an error report (§32, `PhotoPlaceLeft` and the kind of photo, nothing else) says so. Every way in: all uploads through `prepareClientUpload`, claim evidence, site audit photos.
- Web: the supplier page (/processors) says what is used today: Crashlytics (Android), Resend, OpenStreetMap and postcodes.io on the iPhone, Apple address lookup, bank holidays (date.nager.at), Netlify also for the apps (deleting an account; shared company documents on iOS), and Firebase's own reset email also on the web when ours cannot be sent.
- Deploy: hosting only. No Firestore rules, Storage rules, index or Functions change; no migration writes.

## iOS work for 1.192.0

What was signed stands, one copy of a job's Health & safety, and no booking twice (owner, 26 Dec: yes to all twelve). Points 37 and 65 of the owner's list, and small corrections found while checking.

For the first iPhone update after launch, unless a line says that the sync alone brings it.

**iPhone and Android, Health & safety and sub contractor bookings**

**Point 37: no code change.** They read and write `settings/healthSafety_{projects|smallWorks}_{KEY}` as today. To know: old talks, RAMS and documents that only the website held appear on the phones, once per job, after somebody opens that job's Health & safety on the website. A talk that a phone showed as waiting becomes signed there for everybody who had signed it on the website, and complete when all of them had.

**Point 65: iPhone** (`Project Planner/Views/ScheduleSubcontractorView.swift` `save()`, `Core/SubcontractorStore.swift` `saveBooking`): today each press makes a new id for each day and asks nothing.
1. Make one id per picked day once for a press and keep it until the answer is known.
2. Read `subcontractorBookings` of those days from the server (source `.server`), through `parseSubcontractorBookingDocument`.
3. Call `subcontractorBookingSavePlan`; write `create` only, with those ids. `alreadySaved` counts as saved. `message`: show it and write nothing.
4. No answer: `SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE`, and keep the ids.

**Point 65: Android**: the same four steps where it saves a sub contractor booking.

**iPhone: ask the owner first**

1. **Schedule sub contractor, "Confirm booking"** (`ScheduleSubcontractorView.save()`). This is the only one. Today the screen closes after every save, also when the save was refused, and it has no place for these words. To show the refusal it has to stay open and show an alert. There are two sentences: already booked, and not known yet.
2. Not a new refusal: the edit sheet (`SubcontractorBookingEditSheet.swift`) is not compared, as on the website and as for the people.

**iPhone and Android, Weekly report**

Needs step 9 of 1.191.0 first: `otherCompanyPerson: true` on the report's users whose own company is another one; until then nothing changes. After that no app code: both already pass `sheets` back to the script as they came. The packed script and the contract file are enough. New contract samples: two of `weeklyReportPayRows` ("1.192.0: ..."); the answer of the `weeklyReportTimesheetInputs` sample "1.191.0: another company, signed at another rate, not signed off yet" gains `pricedAsSigned`.

**iPhone, former person link**

Nothing to change. No Swift file calls `formerPeopleForEmail` or `formerPersonLinkWriteFields`: the iPhone's Add user does not offer to link a former person, and an admin does it in Data health on the website. The packed script comes with the usual sync. For the owner, not decided here: should the iPhone get this offer?

**Android, former person link**

At Add User, before the offer is shown and before the link is written, read `organizations/{org}/operatives` whole from the server and give it to both functions as `operatives`: `[{ id, email, linkedUserId, userId, uid }]`, the fields as stored and `id` the document's id (not a stored field `id`). Do not leave out an entry with no email or an odd one. When it could not be read: leave `operatives` out for the offer and give `rosterUnread: true` for the link, then say `FORMER_PERSON_LINK_FAILED_NOTE`; the person is added all the same. Give both functions the same `roster` (every account, unfolded). An empty answer of the offer: show no offer. The website reads the entries only when a former person had the typed email, so nobody else waits.

**iPhone and Android, whose entries**

No code change: `ownStaffRows` and `staffRowsActiveWrites` now find an entry linked to the person, or on an email this company gave them, whichever company the `user` you give names. An app that already gives the open company gets the same answers as before.

**iPhone, small corrections**

- `TimesheetInvoiceRows.withDocumentDetails` (InvoicingView.swift): the script now never answers a false sum. Pass every live line that has a rate and take the script's words also for an edited amount (the check `abs(liveAmount - row.amount) < 0.005` and the pre-filter of changed signed lines can go). Until then an old edited row says "8h · £225.00/day" on the iPhone and "1.00 day · £225.00/day" on the website. `testAnEditedAmountIsNeverPrintedAsAFalseSum` then expects "07:30–16:00 · 1.00 day · £225.00/day". A signed row with a changed amount is right on the iPhone after the sync alone (it reads from the signed copy, with its `appliedReviewKey`).
- `LEAVE_NOTE_HINT` in the small grey text under: the decline reason (HolidayView.swift near 439, "Reason"), the reason of Adjust leave (AnnualLeaveAdjustmentViews.swift near 134). Look for any other leave note field.
- To check: whether every photo is redrawn as JPEG before upload (not traced here, also a HEIC picked as a file).

**Android, small corrections**

- Timesheet PDF: nothing to build (`TimesheetExportPdf.kt` prints the script's words); sync only.
- `LEAVE_NOTE_HINT` (`textConstant`) under: the decline reason (LeaveDecisionViews.kt near 163), the reason of Adjust leave (PersonLeaveScreen.kt near 393).
- Photos: `lib/security/photoPlace.ts` with its tests is the way to take the place out of all four kinds; nothing is refused for it.

**Answers changed on purpose**

- New only: `isSameSubcontractorBooking`, `subcontractorBookingSavePlan` and their two texts, `timesheetLineSumAddsUp`, `signedTimesheetLineWords`, `LEAVE_NOTE_HINT`.
- `weeklyReportTimesheetInputs`: a line priced at the signed amount carries `pricedAsSigned: true`; `weeklyReportPayRows` pays that booking from it. Only for somebody whose own company is another one.
- `ownStaffRows`, `staffRowsActiveWrites`: for a `user` that names another company than the open one, entries linked to them or on an email given to them are found too (new sample: 'the account as stored, an entry linked to them and one on an email given to them').
- `formerPeopleForEmail`, `formerPersonLinkWriteFields`: with the new optional `operatives` an id that is a colleague's entry is left out; without it the same answers as before.
- Website, seen by people: (a) "This sub contractor is already booked on this job at these times." in place of a second booking; (b) with no connection "Connect to the internet to change this", where the button used to hang; (c) no answer in 15 seconds: "It is not known yet whether this booking was saved. Check your connection, then confirm it again: the same booking is never made twice."; (d) when one day is refused, the words name the days that are saved.
- Website, Health & safety: what a phone changed now counts on the website. Somebody a phone took off a talk is off on the website too; a signature they gave stays with the talk. When the phones' copy cannot be read the page says "H&S unavailable" instead of showing an empty job.
- Company export: a job's old copy is left out once it is moved. `settings` is read after the jobs' own Health & safety, so a job that is moved while the export runs is in it twice at worst, never missing. In health-safety.csv the rows of the jobs' own documents now stand before those of `settings`.
- `timesheetDocumentLines` (and `timesheetLabourDetails`, `signedTimesheetLineDetails`): `details` / `description` of a labour row whose sum did not come to its amount. Every other row is the same letter for letter (a sweep of 2,304 lines, 20,266 rows of 6,000 made-up sheets against 1.191.0, and the P235 golden: only edited rows, rows with pay for no hours, and signed rows whose booking's rate changed later). `amount`, order and totals never. `details` is '' for pay for no hours without clock times; `description` then ends after the job.
- `timesheetHoursRateLine` (the text on the website's timesheet page): unchanged.
- Two goldens were written again: `lib/timesheets/p235Golden.json` (those rows) and `lib/weekly-report/p236Golden.json` (only the `html` and `pdf` hashes of its 26 reports).

`minimumIosBuild` not needed.

## New rulebook sections

- 1.192.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
