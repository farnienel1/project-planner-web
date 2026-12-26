# iOS follow-on — rulebook 1.196.1

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.196.0 → 1.196.1
Packed hash: da85cd27695935d53e2b66b578db5c40919e0a6110acb783e5fd18440cdfb393
Rulebook sha256: bb1d6b30e5270197bbe66523864921f98a0588c44ff74c502013131e21a4fbc5
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 810d071eb936cfa0a7dfc1c1349ba68ec7005731235fcdd038c2cba640cf7043
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: FORMER_PERSON_LINK_IDS_PER_SAVE, formerPersonLinkSaves
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.test.ts, lib/canonical/formerPeople.ts, lib/canonical/formerPersonLink.samples.ts, lib/canonical/index.ts
Done when:
- [ ] Packed hash in iOS equals da85cd27695935d53e2b66b578db5c40919e0a6110acb783e5fd18440cdfb393
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 bb1d6b30e5270197bbe66523864921f98a0588c44ff74c502013131e21a4fbc5)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.196.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.196.1

Security rules, and one order everywhere for a person with two accounts on one email.

- Firestore rules: what an admin or a manager does in a company needs an access to it that is on, and a membership is made only under the exact id of a company (§16). Rules deploy needed; no index, Storage or Functions change; nothing for iPhone or Android to do as long as they write the company's id as it is stored.
- Firestore rules: an account's list of logins from before takes only ids that belong to nobody else (§16). Rules deploy needed; no index, Storage or Functions change; linking a former person in Add user goes in several saves, see below.
- Firestore rules: an admin's save of a person with a full record is no longer refused for its length (Edit user, Change user type, a pending person). Only the order of two questions changed; no answer did.
- **Exported timesheets** (§8): one person with two accounts on one email is listed under the account the people list keeps (`rosterPeople`), no longer by an order of its own. Web `exportedSheetOwnerResolver`.
- **Linking a former person's old records** (§11): new `formerPersonLinkSaves`, the write of `formerPersonLinkWriteFields` in saves of at most five ids (`FORMER_PERSON_LINK_IDS_PER_SAVE`), because the rules above take only a few ids a save. Web `AddUserScreen.tsx`; Android and the iPhone take it in place of the single save.
- Contract: four cases for `formerPersonLinkSaves`; no existing case changes. Tests: `tests/activeAdmin.rules.test.ts`, `tests/linkedIds.rules.test.ts`, `lib/timesheets/timesheetLookups.test.ts`, `canonical.test.ts`.

## iOS work for 1.196.1

Firestore rules for people whose access to a company is off and for the list of logins from before; one new shared function; one order for a person with two accounts on one email.

**Take the packed script, the contract file and the rulebook with the next sync, as usual.**

**Linking a former person in Add user** (§11): call `formerPersonLinkSaves(input)` in place of `formerPersonLinkWriteFields`. Same input; it answers a list of the same writes with at most five ids each (`FORMER_PERSON_LINK_IDS_PER_SAVE`), empty when there is nothing to link. Make them one after the other, the next only after the one before is accepted. When one is refused, stop and show `FORMER_PERSON_LINK_FAILED_NOTE`: what is linked by then stays, and Data health links the rest. The old function is unchanged.

**Exported timesheets** (§8): one person with two accounts on one email is listed under the account the people list keeps (`rosterPeople`). iPhone: `PersonTimesheetLookup.exportedOwnerResolver`. Android has no order of its own there.

**Firestore rules** (§16). Nothing changes for somebody whose access is on. An admin or a manager whose access to a company is off (`accountActive: false` on the membership, or `isActive: false` on the account in their own company) is refused there like somebody without that role. For the apps:
- a refused read shows the usual words for no access; a refused write leaves the queue, it is not tried again for ever;
- a membership is made only under the company's id exactly as it is stored, letter for letter;
- a person whose access is off does not take their own membership away; an admin of that company does.

## New rulebook sections

- 1.196.1 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
