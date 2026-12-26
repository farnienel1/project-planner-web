# iOS follow-on — rulebook 1.194.1

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.194.0 → 1.194.1
Packed hash: eb07f89f981a7fe2b38fe4622eda04f9ace0b4b738b51bd82cd0bf3b2a3be3fb
Rulebook sha256: 62e04102658c1ec0a2ab31eadeb05da5b90510bbf45d6c1479efea91245c5f4a
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 636aba48e17b6e72f866a89e6eac8b8823914747a809cec7298fa60251721d3d
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: none
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, firestore.rules
Done when:
- [ ] Packed hash in iOS equals eb07f89f981a7fe2b38fe4622eda04f9ace0b4b738b51bd82cd0bf3b2a3be3fb
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 62e04102658c1ec0a2ab31eadeb05da5b90510bbf45d6c1479efea91245c5f4a)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.194.1)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.194.1

Firestore rules: company ids, a person's own records under a login from before, and the record a company keeps of a person.

- **Company ids** (§16): `orgIdsMatch` compares two ids as text, and the id of a new company is a UUID, all in capitals or all in small letters, that no company has yet in either form. Every id the apps make is of that form, so nothing changes for anybody using them. Companies that exist keep their id. No app code.
- **Own timesheets and bookings under a login from before** (§16, §17; the website asks for them since 1.194.0): `callerFormerId`, for timesheets under a login that no longer exists and that the company itself put on the account; `invitedHereAs`, for bookings and timesheets in a second company that invited both logins to the same email address. Reading only.
- **`firestore.rules`: the record a company keeps of somebody whose own company is another one** (owner 26 Dec): `organizations/{orgId}/memberDetails/{uid}` is written by that company's admins (all fields, and its delete) and by the person (own mobile number and photo), read by its active members, by nobody else. No app writes it yet; the website does from its next version.
- **Deploy:** the Firestore rules, right after the merge, by the Firebase rules deploy workflow. No index, Storage or Functions change. `minimumIosBuild`: no.

## iOS work for 1.194.1

Firestore rules only: company ids are compared as text and a new company's id is a UUID (§16); a person reads their own timesheets and bookings under a login from before; and the rules of `memberDetails`.

**iPhone and Android: no code change.** Both already make such company ids (a UUID). Take the packed script, the contract file and the rulebook with the next sync, as usual. Everything that was allowed stays allowed.

**A person's own timesheets and bookings under a login from before**: the four steps in the note of 1.194.0 are answered once these rules are published.

**`memberDetails`** (no app writes it yet): `organizations/{orgId}/memberDetails/{uid}` is read by active members of the company, written and deleted by its active admins; the person writes only their own mobile number and photo. Clear a field with a field delete, never `null`, and always send `updatedBy`. What the apps do with it comes with the version that uses it.

## New rulebook sections

- 1.194.1 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
