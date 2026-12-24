# iOS follow-on — rulebook 1.162.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.161.0 → 1.162.0
Packed hash: 62ed86bda7857c910bc9a2ef516dcce12f36bbbdc82c9daee509e85763f69ac7
Rulebook sha256: a9a1c446c5a188a84757f2816a7a6102ed7b80a237713c0c3811dbe5957e7763
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 69ac7e219db776a71e98f7fb9b8f1731a471fd864bf95fe8ac4dbeb1dd8d12e6
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: TOOLBOX_ISSUE_COPY, TOOLBOX_ISSUE_REFUSALS, TOOLBOX_LIVE_CHIP, TOOLBOX_PLATFORM_LIBRARY_DOC_IDS, TOOLBOX_TALK_PICKER_COPY, findTalkForIssue, toolboxPlatformLibraryTalks, toolboxPublishTimeText, toolboxRecipientTrade, toolboxRecipientsSelectedText, toolboxScheduleDefaults, toolboxScheduleTime, toolboxTalkAddRecipientsRows, toolboxTalkAddRecipientsWrite, toolboxTalkById, toolboxTalkCountText, toolboxTalkDetailText, toolboxTalkIssueRows, toolboxTalkIssueWrite, toolboxTalkLibrary, toolboxTalkPicker, toolboxTalkRecipientChoices, toolboxTalkRecipientEligible, toolboxTalkReference, toolboxTalksForJob
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/recordsDocuments.ts, lib/canonical/toolboxTalkIssuing.test.ts, lib/canonical/toolboxTalkIssuing.ts, lib/canonical/toolboxTalkLibrary.json, lib/canonical/toolboxTalkLibrary.test.ts, lib/canonical/toolboxTalkLibrary.ts, lib/canonical/toolboxTalkLibraryPacked.ts, lib/canonical/toolboxTalks.samples.ts
Done when:
- [ ] Packed hash in iOS equals 62ed86bda7857c910bc9a2ef516dcce12f36bbbdc82c9daee509e85763f69ac7
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 a9a1c446c5a188a84757f2816a7a6102ed7b80a237713c0c3811dbe5957e7763)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.162.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.162.0

- **The toolbox talk library and issuing a talk are rulebook rules** (§39; Android launch P470), moved from web. New `lib/canonical/toolboxTalkLibrary.ts`: `toolboxTalksForJob`, `toolboxTalkPicker`, `toolboxTalkById`, `toolboxPlatformLibraryTalks`, `TOOLBOX_PLATFORM_LIBRARY_DOC_IDS`, `findTalkForIssue`, `toolboxTalkReference`, `toolboxTalkDetailText`, `toolboxTalkCountText`, `TOOLBOX_TALK_PICKER_COPY`; in the packed script only, `toolboxTalkLibrary` (a copy of the 568 built-in talks); and, for the website only (not in the packed script), `mergeToolboxTalks`, `overlayToolboxLibraries`, `filterToolboxTalks`, `talkTradeFilters`, `groupTalksByCategory`, `canonicalTalkCategory`, `TALK_CATEGORY_ORDER`. New `toolboxTalkIssuing.ts`: `toolboxTalkRecipientEligible`, `toolboxTalkRecipientChoices`, `toolboxRecipientTrade`, `toolboxRecipientsSelectedText`, `TOOLBOX_LIVE_CHIP`, `toolboxScheduleDefaults`, `toolboxScheduleTime`, `toolboxPublishTimeText`, `toolboxTalkIssueRows`, `toolboxTalkIssueWrite`, `toolboxTalkAddRecipientsRows`, `toolboxTalkAddRecipientsWrite`, `TOOLBOX_ISSUE_COPY`, `TOOLBOX_ISSUE_REFUSALS`. `parseHealthSafetyTalk` is exported, for the website only.
- Web calls them; `lib/healthSafety/hsPeople.ts`, `toolboxTalkNotices.ts`, `mergeToolboxTalks.ts`'s merge and the picker helpers of `hsTalks.ts` are gone. Visible changes on web: a scheduled talk's date and time are the company's clock, not the browser's; its month reads "Sept"; "Goes live…" is not shown once the time has passed; when a save fails, the issue sheet says why (it used to stay open and say nothing), or the page does when the sheet was closed meanwhile, and pressing Issue again issues the talk once, not twice; the sender is named as the shared notice rule names them; a person with two records is listed once; the issued talk is saved with the issue in one write; a talk that is not in the library or on the job is refused ("Choose a toolbox talk."), where web used to issue it by its id; the notice gives the talk's title as the library shows it. "Live" and the job's bookings in `toolboxTalkRecipientChoices` are new, based on the iPhone; web does not use them.
- **The platform's extra talks are read by the health & safety reader** (`toolboxPlatformLibraryTalks`), so a badly formed one behaves differently from before: a first document whose only row has no title ends the search; an empty row beside a real talk no longer loses the talk; `isGeneral: false` with no trades is not under "General"; a status such as "archived" reads "approved"; a version stored as the text "2" reads 2; text is trimmed. Not checked: whether any such document exists on the live system.
- Contract: `ruleCalls` for each.

## iOS work for 1.162.0

## iOS work (the toolbox talk library and issuing)

Line numbers are iOS `main` at cd9b924f, in `Project Planner/Views/ProjectHealthSafetyView.swift` unless named.

**1. Stop saving the built-in talks into a job (do this first).** `load()` 61–72 sets `loaded.talks = ToolboxTalkLibrary.bundledTalks()` when a job has none and calls `saveHealthSafetyData`; when it has some, the missing built-in talks are added to `data.talks`, so the next whole-list save writes them too. That breaks rulebook §1 (never save what nobody changed). Keep `data.talks` exactly as stored, and list `CanonicalBusinessEngine.toolboxTalksForJob({ platformTalks, storedTalks })` instead. `data.talks` may be passed exactly as stored: a row with parts missing is listed with what it has, and an empty row is skipped. Remove nothing already stored: a stored copy of a built-in talk is read as that talk.

**2. The library and the picker.** Read `toolboxTalkPicker({ platformTalks, storedTalks, search, trade })` for the chips, groups, count and words, and `toolboxTalkById` for the talk behind a row. `platformTalks` is `toolboxPlatformLibraryTalks(data)` of the first `platformConfig` document in `TOOLBOX_PLATFORM_LIBRARY_DOC_IDS` that has talks. The 568 built-in talks are inside the packed script; do not pass them. The platform's extra talks are now read by the health & safety reader, so a badly formed one reads differently from how the website read it before: `isGeneral: false` with no trades is not under "General", a status such as "archived" reads "approved", a version stored as text reads as a number, and text is trimmed. It was not checked whether any such document exists on the live system.

**3. Who can be sent a talk.** `toolboxTalkRecipientChoices({ users, jobId, bookings, managerSiteBookings, operatives, managers, alreadySentUserIds, search, trade })`. It leaves out ghost operatives, people who have not finished sign-up, and inactive or deleted people (the iPhone lists the first two today), lists each person once, and searches name, email and trade. "Live" is `TOOLBOX_LIVE_CHIP`; a manager site booking counts although it is stored with no status, as on the iPhone today.

**4. Issuing.** `issueTalk` 114–158 → `toolboxTalkIssueWrite`, inside a transaction that reads `settings/healthSafety_…` first. Make the `issueId` once per press and reuse it on a retry: the retry writes nothing and gives the same notices again, for the people on the stored issue. Pass the issuer with `firstName` and `surname` (or a `roster` with names), or the notice names them by email. A talk that is not in the library or on the job is refused ("Choose a toolbox talk."), and the notice gives the title as the library shows it. Write `update` with the fields in `timestampFields` as Timestamps and the ones in `serverTimestampFields` as server time, add the write metadata, then write each notice under its own `id`. When `refusal` is not null write nothing and show `message`. The talk is copied onto the job by the same write.

**5. Send to further operatives.** `addRecipients` 425–465 → `toolboxTalkAddRecipientsWrite`, the same way. It matches a person under every id they go by. **Write its notices straight after the save**: a retry finds the people already on the talk and gives no notices.

**6. Scheduling** is new on the iPhone: `toolboxScheduleDefaults`, `toolboxScheduleTime` (the company's clock), `TOOLBOX_ISSUE_COPY`. Build it only if the owner asks.

| Swift copy | Rulebook function |
|---|---|
| `load()` 61–72 (built-in talks saved and added) | `toolboxTalksForJob` (display only) |
| `tradeFilters` 783–791, `filteredLibraryTalks` 793–815, `groupedLibraryTalks` ~840 | `toolboxTalkPicker` |
| `HSIssueTalkSheet` 1980: `talkTradeFilters`, `filteredTalks` | `toolboxTalkPicker` |
| `availableTrades` 2028, `filteredRecipients` 2035, `isEligibleRecipient` 2054, and the copies ~2535–2555 and 2662–2695 | `toolboxTalkRecipientChoices` |
| `liveRecipientUserIds` 894 | `live` on each choice |
| `issueTalk` 114–158, `addRecipients` 425–465 | `toolboxTalkIssueWrite`, `toolboxTalkAddRecipientsWrite` |
| `Core/ToolboxTalkLibrary.swift` (`bundledTalks`, `catalogById`, `merge`, `parseBundledMarkdown`) and its markdown | deleted once 1 and 2 read the rulebook |

**Differences waiting for the owner** (24 Dec): people who have not finished sign-up (iPhone lists them), the library's order, and when a scheduled talk tells people. The rule follows the website until answered.

**In the packed script:** `toolboxTalkLibrary`, `toolboxTalksForJob`, `toolboxTalkPicker`, `toolboxTalkById` and everything named above. Not in it, website only: `mergeToolboxTalks`, `overlayToolboxLibraries`, `filterToolboxTalks`, `talkTradeFilters`, `groupTalksByCategory`, `canonicalTalkCategory`, `TALK_CATEGORY_ORDER`, `parseHealthSafetyTalk`.

`minimumIosBuild` not needed.

## New rulebook sections

- 39. Toolbox talks: the library, issuing, what a person is asked to sign, and reminding (1.152.0, 1.162.0)
- 1.162.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
