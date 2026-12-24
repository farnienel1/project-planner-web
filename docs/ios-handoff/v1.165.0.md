# iOS follow-on — rulebook 1.165.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.164.0 → 1.165.0
Packed hash: e99106890a8a8493b1e6db88af73fc82159d7abaa53b1c2068254fe27bb0ddbe
Rulebook sha256: a0940bbb8f9fcb30714bd15ec67971914a2ffa7bfc085b10faae00b22531ee44
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: f2729a8f54d459711775501e01a27ca2f35a3d524c36ef275f8a12c1dfe7693d
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/canonical.test.ts, lib/canonical/recordsDocuments.ts
Done when:
- [ ] Packed hash in iOS equals e99106890a8a8493b1e6db88af73fc82159d7abaa53b1c2068254fe27bb0ddbe
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 a0940bbb8f9fcb30714bd15ec67971914a2ffa7bfc085b10faae00b22531ee44)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.165.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.165.0

- **A Health & safety save no longer loses what somebody else saved meanwhile** (§1). `healthSafetyDocumentWriteFields` takes `options.keepStoredRows`: the caller sends only the rows it adds or changes, a stored row it did not send stays exactly as it is stored, and only a row named in `removedIds` goes. Without it the answer is as before.
- The website uses it for every save (issue, schedule, send to more people, sign, remind, and uploading a talk, RAMS or another document), in one transaction on both stored copies. Before, it wrote back the whole copy the page showed: two saves at once kept only the second, a long upload put the job back to how it was when it started, and saving anything put back a talk or a person the iPhone had removed. One case stays until the owner answers which stored copy counts (24 Dec): a talk a phone removed comes back when somebody on the website, which still shows it, sends it to more people.
- A save the website runs again because its answer was lost leaves a talk or an upload that is already stored alone, and each person is told once. Sending a talk to more people when somebody has removed it in that moment is refused, with the reason, and tells nobody.
- When the last two people sign a talk at once it is completed; before, it could stay awaiting. A signature that is stored is never reported as failed because the talk's status was not saved: the next save on the job puts the status right. Two RAMS uploads of one title at once are two versions, not the same one twice.

## iOS work for 1.165.0

Health & safety saves on the website. Nothing to change on the phones for this version: `healthSafetyDocumentWriteFields` answers their calls exactly as before.

**1. New, only for a caller that asks.** `healthSafetyDocumentWriteFields(stored, next, { removedIds, keepStoredRows: true })`: `next` holds only the rows this save adds or changes. A stored row that is not in it stays exactly as it is stored, also one without an id; a row named in `removedIds` goes; new rows go first and a stored row keeps its place. Never send the whole copy with it: every row sent is written, so an old copy would put back what others changed or removed. Without the input a stored row that is not sent is dropped, so `next` has to be the whole list, built from the stored document.

**2. Same on the website now.** It wrote back the whole copy its page showed, so it could drop a talk, a person or an upload saved on a phone in the same moment, and could put back a talk or a person the phone had just removed. Both are gone, except that a talk the phone removed comes back when somebody on the website sends it to more people: the website still shows it from its second copy.

**3. Waiting for the owner, build nothing yet:** which of the website's two stored copies counts, and one shared rule for sending RAMS for signature.

`minimumIosBuild` not needed: nothing stored has a new shape.

## New rulebook sections

- 1.165.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
