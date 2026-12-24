# iOS follow-on — rulebook 1.169.0

Generated 2026-12-24 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.168.0 → 1.169.0
Packed hash: 237186306559c345265d4b14f278dec59dedfc7c6ca999bbab37560abd9fb302
Rulebook sha256: 87b675af3de8ea79833af288b4d0cf488ebc9d80596d5f12a127af6243de1409
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: dd7348541d71bd9e9bb8da6217408082087797aa2214c0a3e107f8d2ce5075b0
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: DEADLINE_DEPENDANTS_NOTE, DEADLINE_FORM_DELETED_MESSAGE, DEADLINE_STATUS_LABELS, LINE_MANAGER_PEER_NOTICE_TITLE, LINE_MANAGER_PEER_NOTICE_TYPE, OPERATIVE_ROWS_NOT_LOADED_MESSAGE, QUALIFICATION_NAME_TAKEN_MESSAGE, QUALIFICATION_ROW_NOT_LINKED_MESSAGE, deadlineDependants, deadlineFormOverNewer, deadlineFormValues, deadlineHistoryLines, deadlineStampText, deadlineStatusLabel, leaveDecisionPeerNotices, materialCatalogueCounts, materialDraftSend, operativeRowRateFields, paymentRunGlanceLines, qualificationLibraryWrite, qualificationNameCheck, qualificationRowCreateDocument, qualificationRowPlan, taskSearch
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bundleEntry.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/crossPlatformContract.test.ts, lib/canonical/deadlineFormOverNewer.test.ts, lib/canonical/deadlineFormOverNewer.ts, lib/canonical/deadlineHistory.test.ts, lib/canonical/deadlineHistory.ts, lib/canonical/index.ts, lib/canonical/leaveDeadlineTaskWords.samples.ts, lib/canonical/leaveDecisionPeerNotices.test.ts, lib/canonical/leaveDecisions.ts, lib/canonical/materialLines.ts, lib/canonical/notificationRecipients.ts, lib/canonical/paymentRunGlance.test.ts, lib/canonical/paymentRuns.ts, lib/canonical/qualificationLibrary.samples.ts, lib/canonical/qualificationLibrary.test.ts, lib/canonical/qualificationLibrary.ts, lib/canonical/taskSearch.test.ts, lib/canonical/taskViewing.ts
Done when:
- [ ] Packed hash in iOS equals 237186306559c345265d4b14f278dec59dedfc7c6ca999bbab37560abd9fb302
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 87b675af3de8ea79833af288b4d0cf488ebc9d80596d5f12a127af6243de1409)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.169.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.169.0

- **Leave decision, other line managers** (P664, §13): new `leaveDecisionPeerNotices`. Web `notifyHolidayRequestDecision.ts`; its own date text and row code are deleted.
- **Payment runs at a glance** (P586, §4.5): new `paymentRunGlanceLines`. Web `PaymentRunsPanel.tsx`.
- **Deadline history and dependants** (P634, §23): new `deadlineHistoryLines`, `deadlineStampText`, `deadlineStatusLabel`, `deadlineDependants` (`deadlineHistory.ts`). Web `lib/deadlines/logic.ts`, `DeadlinePanels.tsx`.
- **Deadline form over a newer copy** (P636, §23): new `deadlineFormValues`, `deadlineFormOverNewer` (`deadlineFormOverNewer.ts`). Web `lib/deadlines/editForm.ts`, `DeadlinePanels.tsx`.
- **Task search** (P153, §34): new `taskSearch`. Web `TaskList.tsx`.
- **Qualification library** (P673, §11): new `qualificationNameCheck`, `qualificationLibraryWrite` (`qualificationLibrary.ts`). Web: `QualificationsScreen.tsx`, `orgQualificationStorage.ts`, `starterLibrary.ts` (through `qualificationTemplateFirestoreFields`); `qualificationNameTaken` and `qualificationEditCanSave` deleted. Nothing stored or shown changes.
- **A person's qualifications row** (P674, §11): new `qualificationRowPlan`, `qualificationRowCreateDocument`, `operativeRowRateFields`. Web: `operativeRosterUtils.ts`, `operativeStore.ts` (`newQualificationRow.ts`), `payBasis.ts`. Nothing stored or shown changes.
- **Catalogue figures** (P691, §28): new `materialCatalogueCounts`. One visible change on web: "Added today" uses the company's time zone, so it differs only on a computer set to another zone (an item added 00:30 in London on 15 July now counts on 15 July on a computer in New York too).
- **Draft ready to send** (P692, §28): new `materialDraftSend`; web shows the same banner at the same times.
- Fixed on web: in a browser that writes a Canadian date as "10/20/2026", a leave decision notice lost its dates. The day comes from the shared zone helper now.
- Three small differences on web: a person with no name and no email reads "Someone" in the notice to the other line managers, as in every other notice (owner, 20 Dec); the short month in a leave notice to the other line managers is always "Sept" (some browsers wrote "Sep", which gave the same notice another id), and the deadlines that wait on one are found whatever the letter case of the id.
- Nothing else shown or stored changes on web; each function is compared with the code it replaces in its own test. Nothing to deploy. No minimumIosBuild change.

## iOS work for 1.169.0

The words and small rules Android asked for are now shared. For the iPhone nothing is urgent, and no screen, button or step changes. Each one below replaces the iPhone's own code with the same answer; the ones marked **wait** differ from the website today and wait for the owner's answer.

1. **Leave decision, the other line managers** (P664): `notifyAnnualLeavePeerManagers` (`AnnualLeaveDashboardUI.swift`) and `notifyPeerLineManagers` / `peerNotice` (`HolidayView.swift`) save the rows `leaveDecisionPeerNotices` gives. Same ids and words as today. Take `kind` from the rulebook.
2. **Qualification library** (P673): `OperativeStore.addQualification` / `updateQualification` and `FirebaseBackend.qualificationTemplateFirestoreFields` call `qualificationNameCheck` and `qualificationLibraryWrite`. Check first whether spaces inside the optional text fields are trimmed today; the shared function does.
3. **Catalogue figures** (P691): `MaterialCatalogStore.countAddedToday` and `brandCount` → `materialCatalogueCounts`. **Wait** (company clock, and capitals in a brand).
4. **Deadlines** (P634, P636): `DLModels.swift` 177 and `DLComponents.swift` 496 → `deadlineHistoryLines`; `DLScreens.swift` 862 → `deadlineDependants` (same words today). `deadlineFormOverNewer` once a refused save keeps the form open. **Wait** for the history words and the clock.
5. **Payment runs, "At a glance"** (P586): `glanceLines` in `OrganisationInvoicingSettingsView.swift` → `paymentRunGlanceLines`. The date range lines are the same; **wait** for the weekly ones.
6. **Task search** (P153): `TasksDetailView.swift` 171 and `ProjectDetailView.swift` 2792 → `taskSearch`. **Wait** (it finds people too).
7. **A person's qualifications row** (P674): `OperativeProfileLinkPolicy` and `UserStore.swift` 640 → `qualificationRowPlan`, `qualificationRowCreateDocument`. **Wait.**
8. **"Draft ready to send"** (P692): the banner already matches; **wait** for what it opens.

`minimumIosBuild` not needed.

## New rulebook sections

- 1.169.0 — 2026-12-24

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
