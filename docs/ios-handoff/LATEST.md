# iOS follow-on — rulebook 1.147.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.146.0 → 1.147.0
Packed hash: 5e51c4f6e1b65e6565c7875332f8fa25752346000b4b8348ec0ae91651853d45
Rulebook sha256: 7e7c50894336edd4a1822ffd96fbffedc0db5bc3aa2ae8264d34535862519033
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: a131b26c672288d599508a141424a0d94eb3aefdedbba89d3ebf7f4df9ed130b
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: MATERIAL_ONE_OFF_NEEDS_NAME_MESSAGE, MATERIAL_SEND_NOT_ALLOWED_MESSAGE, MATERIAL_SEND_RETRY_POLICY, MATERIAL_SEND_UNCONFIRMED_MESSAGE, MATERIAL_SEND_UNCONFIRMED_SAFE_MESSAGE, OFFLINE_RETRY_DELAYS_SECONDS, inviteNeedsTrade, materialOneOffNeedsName, materialOneOffRecipient, materialRecipientAdded, materialRecipientEmailKey, materialSendFailureMessage, materialSendLineQuantityFields, materialSendRecordCreateDocument, materialSendRetryStep, materialSendStatusUpdate, offlineRetryDelaySeconds
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/index.ts, lib/canonical/launchR5.test.ts, lib/canonical/materialOrderAccess.ts, lib/canonical/materialSafeSender.ts, lib/canonical/materialSend.ts, lib/canonical/userForms.ts, lib/canonical/writeRules.ts
Done when:
- [ ] Packed hash in iOS equals 5e51c4f6e1b65e6565c7875332f8fa25752346000b4b8348ec0ae91651853d45
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 7e7c50894336edd4a1822ffd96fbffedc0db5bc3aa2ae8264d34535862519033)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.147.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.147.0

- **The last Android launch rules: the material send sheet, offline retries, Edit user and Add user** (P79, P402–P405, P150, P165, P282, P283, P285). What web did moved unchanged, locked by a golden record taken before the move (`lib/testing/r1147Golden.test.ts`).
- **P79, P402, P403, P404, P405** (§28): new `lib/canonical/materialSend.ts` — `materialSendLineQuantityFields`, `materialOneOffRecipient`, `materialOneOffNeedsName`, `MATERIAL_ONE_OFF_NEEDS_NAME_MESSAGE`, `materialRecipientAdded`, `materialSendRecordCreateDocument`, `materialSendStatusUpdate`, `materialSendFailureMessage`, `MATERIAL_SEND_NOT_ALLOWED_MESSAGE`, `MATERIAL_SEND_UNCONFIRMED_MESSAGE`, and, for the phones, `MATERIAL_SEND_UNCONFIRMED_SAFE_MESSAGE`, `MATERIAL_SEND_RETRY_POLICY`, `materialSendRetryStep`. `materialRecipientEmailKey` is the one email key (it was two private copies). `personSignatureName` (first name and surname, else the email) already existed; the 66 places on web that wrote it out again (43 files) now call it, and a test refuses a new copy written the same way. Two Overtime places that join the names differently, and the email's sender line, still keep their own (follow-up). Every place on web's material email path that compared addresses its own way calls `materialRecipientEmailKey` (the email function's answer was only lower-cased before; it already answers with trimmed addresses, so nothing changes). Web's own versions are deleted.
- **P150** (§2): `OFFLINE_RETRY_DELAYS_SECONDS`, `offlineRetryDelaySeconds` (phones only).
- **P282, P285** (§11): `editUserAccess(...).targetIsSuperAdmin` (web's `subjectIsSuperAdmin` rule is deleted), `inviteNeedsTrade`.
- **P165**: already done in 1.132.0 (`accountTypeSyncState`: no `members` map flags nobody, a stored empty map is judged, `sameEmailUserIds` are read). Nothing added.
- **P283**: suggestions under a trade of "Other" are not a shared rule. The iPhone's list is typed trades kept on that phone; web has none.

## iOS work for 1.147.0

## iOS work (material send sheet, offline retries, Edit user, Add user)

**Nothing breaks if you wait.** The iPhone keeps its own copies until it calls these.

| Swift copy | Rulebook function |
|---|---|
| `Project Planner/Views/MaterialsSendListSheet.swift` `pendingOneOff`, the missing-name line, "already added" | `materialOneOffRecipient(name, email)`, `materialOneOffNeedsName`, `MATERIAL_ONE_OFF_NEEDS_NAME_MESSAGE`, `materialRecipientAdded(rows, email)` |
| `Project Planner/Core/MaterialRequestEmailClient.swift`, `Project Planner/Models/MaterialsModels.swift`, `Project Planner/Views/MaterialsWhatsAppSheet.swift` quantity and length text | `materialSendLineQuantityFields(line)`: spread the result into each line sent, shared and recorded |
| `Project Planner/Core/FirebaseBackend.swift` the send record and its list of date fields | `materialSendRecordCreateDocument(input)` → `documentId`, `set`, `timestampFields` |
| `FirebaseBackend.swift` the line status after a send | `materialSendStatusUpdate(currentStatus, requestType, sentAtMs)` |
| `Project Planner/Core/MaterialOfflineService.swift` the failure words and `MaterialRequestSendRetry` | `materialSendFailureMessage(message)`, `MATERIAL_SEND_UNCONFIRMED_SAFE_MESSAGE`, `materialSendRetryStep(input)` |
| `Project Planner/Core/SmartCacheService.swift` `OutboxRetryPolicy.delays` | `offlineRetryDelaySeconds(pass)`, pass from 0 |
| `Project Planner/Views/ManageUsersView.swift` `isViewingSuperAdminProfile` | `editUserAccess(...).targetIsSuperAdmin` |
| `Project Planner/Views/AddUserView.swift` who needs a trade | `inviteNeedsTrade(level)` |

**What to know:**
- A ghost operative's trade is optional (§11), although `inviteNeedsTrade('operative')` is true. Ask it only for an invite, never on the ghost form (`ghostCreateError` decides that one).
- `personSignatureName(user)` is first name and surname, else the email. Web now calls it everywhere it wrote that out. Any Swift copy of the same rule should call it too. For a row with `lastName`, pass it as `surname`.
- Instants go in as epoch milliseconds and come back the same way. Turn every field in `timestampFields` into a Timestamp and set `serverTimeFields` to the server time.
- `materialSendRetryStep` needs `hasRequestId: true`. Use the same request id for the retry and for the next press.
- Use `MATERIAL_SEND_UNCONFIRMED_SAFE_MESSAGE` only while the request id is kept. An app that does not keep it shows `MATERIAL_SEND_UNCONFIRMED_MESSAGE`.
- `accountTypeSyncState` (P165) has read `sameEmailUserIds` since 1.132.0; the iPhone already calls it.
- Suggestions under a trade of "Other" stay a list on the phone (P283).

**Waiting for the owner** (`docs/OWNER_DECISIONS.md`, 23 Dec P79 to P405): replacing a one-off address, the unconfirmed words, `sentBy` with only the name, and no trade for an admin. Keep `senderSignature` and the iPhone's Add button as they are until then.

**Tests:** the new `ruleCalls` in `CrossPlatformContract.json` run with the sync.

## New rulebook sections

- 1.147.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
