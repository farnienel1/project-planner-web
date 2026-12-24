# iOS follow-on — rulebook 1.168.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.167.0 → 1.168.0
Packed hash: 849ebd9d2402db702684125d5df5bcb2feb89e13edd515f172fcea6fd8722fef
Rulebook sha256: 1962e86a7c39c93e0ed1057f217008c1bba91aeee5143a896d0749ab1dc903bd
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: a787b0d41a3eca7a8a317b766f23415e1abc1d4f6c8b6a218b829c168ed3dc5a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: ONLINE_REPLACE_DECISIONS, onlineReplaceDecision
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/index.ts, lib/canonical/onlineReplace.test.ts, lib/canonical/onlineReplace.ts, lib/canonical/peopleDocuments.ts, lib/canonical/storedTimes.test.ts, storage.rules
Done when:
- [ ] Packed hash in iOS equals 849ebd9d2402db702684125d5df5bcb2feb89e13edd515f172fcea6fd8722fef
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 1962e86a7c39c93e0ed1057f217008c1bba91aeee5143a896d0749ab1dc903bd)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.168.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.168.0

- **Two people adding a variation at the same moment never get the same number** (§22, P658). Web checked the number against the rows on screen and wrote the job's log afterwards, so both saves went through. The check, the variation and its two copies are now one transaction. Add to tracker, a drag and Change number see such a save too.
- A drag that changed several variations could lose some of their log entries (one read and write of the log per variation, all at once). The log is now written once.
- Adding a new variation with no connection fails with "Connect to the internet to change this"; it used to wait. An edit or a status change with no connection can still wait, as before. Pressing Save again on a new variation never adds a second one.
- **Web lists variations an older iPhone filed under the job's id in capitals** (§1, P659): job page, company list, counts, renumbering and the company export. Their numbers are not given out again. Only jobs the person already sees. The export lists a variation once when two jobs differ only in the letter case of their id.
- Known, no change: the rules let an admin, not the job's manager, reorder or renumber such an old variation when the job's id is not a UUID (they look the job up under the old id). The manager reads "Nothing was renumbered: Missing or insufficient permissions." and nothing is written.
- **Materials, leave and My Schedule on a computer in another time zone than the company** (§1). Materials: a line picked on the 22nd was saved on the 21st and listed under the 23rd; a wholesaler's order history and its "Last order" name the company's day too. Leave: on a Madrid computer for a London company Monday was refused and Saturday accepted, and west of the company a leave row named the day before. The today mark, "past" and the today / this week / past counts of the week screens and the booking calendar used the computer's day. A computer in the company's zone sees no change.
- Job ids are compared without letter case in two more places: catalogue suggestions "used on this job", and who counts as on the job in the deadline assignee picker. Neither decides who may see or do anything.
- Checked, no change: the website has no edit of a job site audit. The only save is a new audit from the outbox, which must create the document.
- New `onlineReplaceDecision` (§5, `ONLINE_REPLACE_DECISIONS`): whether a Replace chosen online goes on, which web and iOS each decided in their own code. Same refusals, same words.
- Fixed on web: when a Replace was saved but the answer was lost, the page said "The existing booking was already removed on another device — not replaced." It now reads as saved, once, and the overtime and "Booking cancelled" notices are sent.
- Fixed on web: when two people replaced the same booking at once, the second could read "Not replaced — you can no longer remove the existing booking." The save is now read once more and says it was already removed.
- **A stored day no calendar has** ("2026-02-30", §1) is read the same everywhere: `documentInstantMs` asked the browser, and Safari and the iPhone answered "no date" where Chrome says 2 March. Found by the iPhone's own test run. No app writes such a day.
- **A manager can open the timesheet PDF they have just exported** (§8, §24). `storage.rules` tested "admin of this organisation" before "their own file"; a manager whose users document holds a full `permissions` map then ran out of the 1,000 expressions one request may use, and Android's email went without the link to the PDF. The exporter's own file is tested first now. Who may read an export does not change. Publish the Storage rules after the merge.

## iOS work for 1.168.0

Three things for the iPhone. None changes a screen, button or step, except where it says so.

**1. Replacing a booking while online** (P712). `FirebaseBackend.runReplaceTransaction` and `createBookingReplacing` decide in their own code. In the transaction, read the new booking (`createRef`) and `deletedBookings/{new id}`, then every replaced booking and its tombstone, and ask `onlineReplaceDecision` through `CanonicalBusinessEngine` (each live document in the shape `offlineReplaceReplayDecision` gets, `NSNull` when missing, `fingerprint` = `row.expected`, the organisation's time zone). `apply`: write as today. `alreadySaved`: write nothing and finish as after a save. Anything else: `bookingReplaceError(message)` with the rulebook's words. No answer from the script: write nothing, `BookingReplaceMessages.notSaved`. On error 7 or 5 from the server run it once more and take that answer. What a person notices: after a lost answer it no longer says the booking "was already removed".

**2. Two people adding a variation at once** (P658). `saveVariation` checks only the rows on screen (`VariationEditorSheet.swift`, about 2040). Make the id once per opened sheet; in one transaction read `settings/variationItem_{id}` (an earlier save of that id is kept) and the log `settings/variations_{jobId}`, run `newVariationNumberChoice` over the screen's rows plus the log's, and write the variation, its copy and the log together. The log is written in a transaction for edits, order and number changes too (`FirebaseBackend+Variations.swift` 230, 330, 485, 586). **Wait for the owner:** a transaction needs a connection, so adding a variation offline would be refused instead of saved for later. The website already does this.

**3. Nothing to do.** The Storage rule for a manager's own exported timesheet, and the website's day fixes.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.168.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
