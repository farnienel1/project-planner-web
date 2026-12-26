# iOS follow-on — rulebook 1.194.2

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.194.1 → 1.194.2
Packed hash: 4d2e10e523377e0f1bff21d08733bb1b7bf6d1139e73169bd672c2594d308dde
Rulebook sha256: 2107d18bfcfae9b00ecf0497c036958accecd6cab9877a9618b08f4fee1fa699
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 068cf8907737245137a5542d86ee7c3e8e2cd0a1384221b55ad5837a0d731975
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: EMAIL_ALREADY_USED_MESSAGE, OVERTIME_REPORT_BOOKED_PREFIX, bookingFromFingerprint, overtimePartLines, overtimeReportCheck, overtimeReportEarlyWarning, overtimeRequestPartLines, payrollOvertimeParts
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/accountsLinksNotices.test.ts, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/overtimeReportTimes.samples.ts, lib/canonical/overtimeReportTimes.test.ts, lib/canonical/parity-fixture.json, lib/canonical/payeOvertime.ts, lib/canonical/payePages.ts, lib/canonical/payrollHours.ts, lib/canonical/personIdentity.ts, lib/canonical/reportIntegrity.ts
Done when:
- [ ] Packed hash in iOS equals 4d2e10e523377e0f1bff21d08733bb1b7bf6d1139e73169bd672c2594d308dde
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 2107d18bfcfae9b00ecf0497c036958accecd6cab9877a9618b08f4fee1fa699)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.194.2)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.194.2

An overtime report shows when the overtime itself was worked, and a saved report whose bookings changed since says so. No hours figure changes.

- **The overtime's own start and finish** (§25, owner 26 Dec): new `payrollOvertimeParts(result)`, `OvertimeFigures.parts`, and `overtimeReportRows` takes `organization`. Overtime before and after the working day is two rows on the report. A line whose times cannot be checked against its saved hours stays one row, "Booked 07:00–20:00". Totals and the saved copy are the same; nothing new is stored.
- **The Overtime page** (§25): `overtimeLineDetailText` reads "Fri 6 Nov · overtime 06:15–07:00 + 16:00–20:00 · booked 06:15–20:00 · day 07:00–16:00"; new `overtimePartLines` and `overtimeRequestPartLines` list overtime before and after the working day on a line each, in the card and in the line manager's review.
- **Out of date is said everywhere** (§25): new `overtimeReportCheck`, one answer for the range's page, Past PAYE payruns and the note on the PDF (`outOfDate` of `overtimeReportRows`). Before, only the range's page showed the mark and no downloaded PDF did. Lists that are not here yet, or could not be read, never count either way, the ones that tell the person's ids included: `PAYE_PAGES_COPY.savedReportChecking`, `savedReportsUnchecked`.
- **A question before a report whose period has not ended** (§25, owner 26 Dec: "Add the warning"): new `overtimeReportEarlyWarning`. Overtime reports only; price work and expenses reports are unchanged.
- `bookingFromFingerprint` moved from `reportIntegrity.ts` to `payeOvertime.ts`, unchanged; the server's check of a saved report answers as before.
- **One sentence for an email somebody in the company already has** (§11): "This email has already been used within this organisation." (`EMAIL_ALREADY_USED_MESSAGE`), at Add user, a ghost's app access, Edit user and a person's own new sign-in email. The same email in another company stays fine (owner, 26 Dec).
- **Deploy:** hosting only: no Firestore rules, index, Storage or Functions change. `minimumIosBuild`: no.

## iOS work for 1.194.2

An overtime report shows when the overtime itself was worked; a saved report whose bookings changed since says so; and a report made before its period has ended asks first. An email somebody in the company already has is refused with one sentence.

**No hours figure, no stored field and no security rule changes.** An app that only syncs the files works and prints exactly as before. minimumIosBuild stays.

**1. New in the rulebook** (§25)

1. `payrollOvertimeParts(result)` and `OvertimeFigures.parts`: `[{ start, end, clockHours, breakHours, overtimeHours, text }]`, earliest first. Working day 07:00–16:00, booked 06:15–20:00: `06:15–07:00` "0.75h × 1.5 = 1.13h" and `16:00–20:00` "4h × 1.5 = 6h". Show `text` as it is; add nothing up from the parts. A booking until midnight ends "00:00" here.
2. `overtimeReportRows(snapshot, options)`: two new options. `organization` is the organisation document as the other overtime calls get it, with `timeZone`: overtime before and after the working day is then two rows with the same `bookingId`. `outOfDate`: true puts `outOfDateNote` on the report. Without them the answer is word for word the one before. A line at 0h (declined, removed), or one whose hours no longer come out as saved, is one row, "Booked 06:15–20:00". Pass `organization` only once it has been read, never an empty map: the default working hours would give wrong times.
3. `overtimeLineDetailText(line, slotText)`: "Fri 6 Nov · overtime 06:15–07:00 + 16:00–20:00 · booked 06:15–20:00 (asked 07:00–20:00) · day 07:00–16:00". It needs `figures.parts`; without them it reads as before. `overtimePartLines(figures)` → [] or one line per part ("06:15–07:00 · 0.75h × 1.5 = 1.13h"), listed in the booking's card under that line; the total and ✓ ✕ ⚙ stay one per booking. `overtimeRequestPartLines({ line, booking, organization, timeZone })` is the same under a request line in the line manager's review.
4. `overtimeReportCheck({ report, reads, personIds, bookings, reviews, requests, organization, timeZone })` → `outOfDate`, `upToDate`, `checking`, `unread`.
5. `overtimeReportEarlyWarning({ rangeEnd, todayKey })` → null, or `{ title, message, confirm, cancel }`.
6. `PAYE_PAGES_COPY.savedReportChecking` and `savedReportsUnchecked`.

**2. What is read for each saved report before anyone calls it out of date** (website, Android, later iPhone)

For the report's **own** `rangeStart`–`rangeEnd` (not the page's range, not the current payrun):

1. the organisation document (`reads.workingHours`);
2. the company's users **and** its `operatives` rows, both from the server (`reads.people`): they give **every id of the person**, `overtimePersonIds` (the account, its folded and former ids, and every operatives row on the email). A stored copy of the user list does not count. Without them bookings on an operatives row's id are missing, and a good report would read as out of date;
3. `bookings` where `operativeId` is one of those ids, one query per id (`reads.bookings`);
4. `managerSiteBookings` where `userId` is one of the account's ids, one query per id (`reads.managerSiteBookings`). An operative refused this read has none: that counts as `read`;
5. `overtimeRequests` where `userId` is the person's own id, that one only (`reads.requests`);
6. `overtimeReviews` where `userId` is the person's own id, that one only (`reads.reviews`).

The website loads each list once, without a date limit, and the check takes the days of the report out of it. Each is `reading` until the **server** has answered (rows out of the phone's memory do not count), then `read`, or `failed`. All ids must have answered. Never decide this in the app: an empty list that has not arrived would read as "Out of date". `outOfDate` → pill and `outOfDate: true` for the PDF. `upToDate` → nothing. `checking` → the download waits, `savedReportChecking` under the report. `unread` → no pill, the download works, `savedReportsUnchecked` above the list. When the ids change, the bookings are `reading` again. The website waits 10 seconds in all, once per person, and then counts what is missing as `failed`; a later answer still counts.

**3. iPhone: the PDF and the lines** (after launch, and only once the owner says yes; first the pages, then the code)

1. `Core/Rulebook+PayeOvertime.swift`: `OvertimeFigures` gets `parts: [OvertimePart]?`. `overtimeReportRows(_:generatedByName:now:)` passes `organization` and `outOfDate`. Add `overtimeReportCheck`, `overtimeLineDetailText`, `overtimePartLines` and `overtimeRequestPartLines`.
2. `Views/Overtime/OvertimeViews.swift`: `lineDetail(_:)` is its own copy of the words and calls `overtimeLineDetailText` instead. `share(_:)` (saved reports of the range), the list under Past PAYE payruns and `generateReport(lines:)` hand the working hours and the check's answer to `OvertimeReportPDF.makeFile`. `savedReports(_:lines:)` calls `overtimeReportOutOfDate` without knowing whether the lists have arrived, and Past PAYE payruns has no pill: both take `overtimeReportCheck`.
3. `Views/Overtime/OvertimeReportPDFLayout.swift`: nothing to change. Two rows with the same `bookingId` break nothing there: rows are drawn by their place in the list, and a long time text makes the row taller. [Certain: read, not run]

**4. iPhone: ask first** (separate from part 3)

The question before Generate is a new step on the iPhone. It needs the owner's own yes and comes after launch at the earliest. Nothing is to be built before that.

**5. Android**

1. Everything in part 1 and 2: the rows with `organization` and `outOfDate`, the detail text and the two lines in the card and the review, the check on both lists of saved reports.
2. The question on Generate overtime report, for a payrun and a custom range alike. It closes when the page changes to another range or person while it is open. `todayKey` is the company's day. Words and both buttons come from the rule. Null → no question. Cancel leaves the page as it was; nothing is saved until "Generate anyway", and pressing it twice saves one report. Downloading or sharing a saved report never asks. Not for price work and expenses reports.

**6. An email somebody in the company already has** (iPhone and Android; §11, owner 26 Dec)

1. Show `EMAIL_ALREADY_USED_MESSAGE`, "This email has already been used within this organisation.", instead of your own words: at Add user, a ghost's app access, Edit user and a person's own new sign-in email. The refusal of `personIdentityWrites` already carries it. Nothing changes in who is refused: the same email in another company stays fine.
2. Where an app picks one of two accounts on one email by an order of its own, use the person `rosterPeople` keeps (admin, signed in, newest change, active, rank, lower id).
3. Bookings of one person with two records on one email are not counted together. Nothing to build.

## New rulebook sections

- 1.194.2 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
