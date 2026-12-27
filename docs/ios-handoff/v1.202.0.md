# iOS follow-on — rulebook 1.202.0

Generated 2026-12-27 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.201.1 → 1.202.0
Packed hash: cba65835ceec8068f9a3dd20af4a1b3994b10ca334e55a87b037206f57b04496
Rulebook sha256: 257600fa54acde78d26df93c1da234b427a0ad8258d90753061721c12a44a67c
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: da74410491c63e912abf3ef9257834a3faa9516d2726227faf73c48777addf3a
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: staffEntriesNeeded, staffEntryCreateDocument
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/staffEntries.samples.ts, lib/canonical/staffEntries.test.ts, lib/canonical/staffEntries.ts
Done when:
- [ ] Packed hash in iOS equals cba65835ceec8068f9a3dd20af4a1b3994b10ca334e55a87b037206f57b04496
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 257600fa54acde78d26df93c1da234b427a0ad8258d90753061721c12a44a67c)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.202.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.202.0

Found by walking the first day of a new company: nobody could be given a task there.

- **Everybody who works in a company has an entry on its staff lists** (§11, §34): new `staffEntriesNeeded`, `staffEntryCreateDocument`. The website makes the entry when an invited person sets their password, and for anybody still without one while a manager or an admin works on the website. A new operative can then also keep their own qualifications without an admin's first save. Nobody who has an entry gets another, also not somebody of another company whose entry is on the email this company gave them, and no stored entry changes. No security rules change.

## iOS work for 1.202.0

Everybody who works in a company has an entry on Operatives or Managers from the day they join. Until now a new company had none, so no app could offer anybody for a task, and `worksListUnmatchedOperative` told a new operative that their account was not matched. The website's server makes the entries (`staffEntriesNeeded`, `staffEntryCreateDocument`).

**iPhone and Android: no code to write.** Take the packed script and the rulebook. The entries arrive through the listeners you have, and the pickers offer them with `taskAssigneeCandidates` as today.

1. An entry on Operatives has the person's users id as its document id (as a first qualification makes it since 1.169.0). An entry on Managers has a UUID in capitals as its id and carries `linkedUserId`, the users id.
2. Do not make such entries yourself. The making of a row by a first qualification (`qualificationRowPlan`) and by picking a manager for a job stays as it is; both find the new entry first.
3. `staffEntriesNeeded` takes the company's `emailClaims` too; only the server calls it.
4. A task picker with nobody in it is then a company whose people have not joined yet.

## New rulebook sections

- 1.202.0 — 2026-12-27

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
