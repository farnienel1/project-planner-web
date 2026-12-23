# iOS follow-on — rulebook 1.158.0

Generated 2026-12-23 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.157.0 → 1.158.0
Packed hash: 44fa0b7295c4f0a3f7a90220ff7393ec1950feb56d077ac84a95f6bd23f23324
Rulebook sha256: 45f879b2a380c8a3828cf799c09266cd1fe359f4c1b4dd37465af1c815379873
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 816c954e072e77b5b4feb46f72cd7e6ed37f93e97dbb0feb2fd76fe9cb5205b3
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: canDeleteClient, clientCreateDocument, clientCreatedNotices, clientEditFields, clientJobs, clientsListOrder, jobTypesRecoveredFromJobs, variationParentName
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/bookingWizard.ts, lib/canonical/bundleEntry.ts, lib/canonical/canonical.test.ts, lib/canonical/clients.samples.ts, lib/canonical/clients.test.ts, lib/canonical/clients.ts, lib/canonical/cross-platform-contract.json, lib/canonical/crossPlatformContract.samples.ts, lib/canonical/index.ts, lib/canonical/nameOrder.ts, lib/canonical/navigationPages.ts, lib/canonical/offlinePolicy.ts, lib/canonical/operationsDocuments.ts, lib/canonical/variationSaves.ts
Done when:
- [ ] Packed hash in iOS equals 44fa0b7295c4f0a3f7a90220ff7393ec1950feb56d077ac84a95f6bd23f23324
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 45f879b2a380c8a3828cf799c09266cd1fe359f4c1b4dd37465af1c815379873)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.158.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.158.0

- **The clients list in name order** (§21; P568; owner 23 Dec). `clientsListOrder`: by name without capitals or accents, then by id. It is the comparison `schedulablePeople` had, now written once (`nameOrder.ts` `compareNameThenId`). Web's clients page and the client picker of the project and small works forms call it.
- **The jobs on a client's page** (§21; P561; owner 23 Dec). `clientJobs`: their projects, then their small works, through `visibleJobs`, so the page never shows anyone a job their job lists hide. Web's page listed projects only.
- **Adding and editing a client** (§1; P562, P563; owner 23 Dec). `clientCreateDocument` (the create-document form) and `clientEditFields` (on `clientWriteFields`). On web a new client's `updatedAt` is now the server time and the write says who and from where; an email, phone or address emptied on Edit is now saved as `''` (web kept the old value without a word). `clientEditFields(opened, form)` compares with the client as the form opened it, so an edit never undoes a change somebody else saved meanwhile; web compared with the client as it was when Save was pressed. As before, a save that changes nothing writes nothing and a client deleted elsewhere is refused.
- **"New Client Created"** (§13; P564). `clientCreatedNotices`, on `companyActivityNoticeRows`: same words and recipients as web wrote, with row ids that follow the client and the recipient, so sending the notice for the same client again never writes a second row. The `requiresPermission` text web stored on these rows, which nothing reads, is left out.
- **Who deletes a client** (§35; P565; owner 23 Dec). `canDeleteClient`: admin level, as web's button already had it. The security rules, unchanged, also need the person's home company to be this one. The iPhone shows the button to everyone.
- **Job type names still in use** (§1; P566). `jobTypesRecoveredFromJobs` takes the stored job documents, so the names older jobs keep in `type`, `worksType` and `projectWorksType` are found. Web's background check read parsed rows and missed them. The names are shown, never written by themselves; one removed from the list shows again while a job still holds it.
- **Offline** (§2; P567). `clients.save`, `clients.delete` and `settings.job_types` are named in `OFFLINE_ACTIONS`, online only. Nothing changes: an unlisted id was already online only.
- **The job's name on a variation** (§22; P591, P596 c). `variationParentName`, moved from web unchanged ("J-1 · Station Road"; "Job" when the job has neither).
- Contract: `ruleCalls` for each (`clients.samples.ts`).

## iOS work for 1.158.0

# iPhone and Android work for 1.158.0 (clients and job types, P561 to P568; a variation's job name, P596 c)

Line numbers are from iOS `origin/main` cd9b924 on 23 Dec; paths are under `Project Planner/`. The iPhone is on rulebook 1.138.1: take the rules with `scripts/sync-rulebook-from-web.sh`, do the follow-on work of the versions in between as well (their hand-offs), and list anything left out. Everything below goes through `CanonicalBusinessEngine`.

## iPhone

1. **List order** (`clientsListOrder`). `Views/ClientsView.swift:57` lists `projectStore.clients` unsorted. Sort there, and in the client pickers: `Views/CreateProjectView.swift:575`, `Views/CreateSmallWorksView.swift:572`, `Views/EditProjectView.swift:496`. (`Views/ProjectsView.swift:942` is inside `AddProjectView`, line 911, which nothing opens: delete it or leave it.) Sort in the views, not in the store: `CreateSmallWorksView.swift:218` picks `projectStore.clients.first` as the starting client, and that client must stay the same.
2. **A client's jobs** (`clientJobs(client, jobs, viewer, context)`). `Views/ClientsView.swift:214` `clientProjects` filters by client and calls `WorkAccess.visibleWorks`. Pass both kinds, each job with its `collection` and `client.id`, and the viewer and context `Core/Rulebook+WorksLists.swift:126` already builds for `visibleJobs`. New order: projects first, then small works. The heading (line 275) says "Projects (n)" though it lists both kinds; web's now says "Projects and small works (n)".
3. **Delete client** (`canDeleteClient(user)`). `Views/EditClientView.swift`: show the section at lines 76 to 94 and the alert (110) only when it is true. Today everyone sees it; for someone who is not an admin the client leaves the list, the app gives the "saved" feedback (line 159), and the server refuses. Check it first in `Core/ProjectStore.swift:1256` `deleteClient` too, before `clients.removeAll` (1258). Hiding the button is not enough: the security rules also need the person's home company to be this one, so an admin here whose home is another company sees the button and is refused. When the server refuses the delete, **put the client back in `clients`** and show the error; `onFailure` (about line 1272) only logs it today, and `Views/EditClientView.swift:159` says "saved" whatever happened. Give that feedback only after a confirmed delete.
4. **Add a client** (`clientCreateDocument(form, { id, organizationId, createdAtMs })`). `FirebaseBackend.swift:2639` `saveClient`, create path, and `clientDocumentPayload` (2680). `timestampFields` names `createdAt` (epoch milliseconds, stored as a Timestamp). `serverTimeFields` names `updatedAt`, which `WriteMetadata.stamped` already adds with `updatedBy` and `updatedFrom`: keep that one, never write it twice. Same stored fields as today.
5. **Edit a client** (`clientEditFields(opened, form)`). Same function, edit path; `Views/EditClientView.swift:127` `saveClient` sends the boxes. **`opened` is the client the screen was opened with**, the one its boxes were filled from (`init(client:)`, line 23). `Core/ProjectStore.swift:1247` `updateClient` compares with `clients[index]`, the client as it is at Save, so today a phone number a colleague added while the screen was open is stored as `""` when somebody only changes the name. Keep the opened client in the view's own `@State` beside the boxes (the `client` property can follow the parent, the boxes do not), pass it to `updateClient` as `previous`, and lay the rule's `set` over the client now in the list instead of replacing it. Refuse the save when the stored client is gone (`EDIT_OF_MISSING_DOCUMENT_MESSAGE`). An emptied box must reach the rule as `""`, not nil: nil means "the form has no such box" and leaves the old value. The iPhone stores `""` for an emptied box today; keep it so. `contactPerson` is never written. `changed: false` writes nothing.
6. **The notice** (`clientCreatedNotices`). `Core/NotificationService.swift:724` `notifyClientCreated`, called at `Core/ProjectStore.swift:1239`. Pass the client's `documentId` as `id`. The key text and the words are the same as today, so the row ids stay the same for a client made on the phone. The name is `noticePersonName(actor)`: pass the signed-in person, not `creatorDisplayNameForNotifications()`.
7. **Job type names from jobs** (`jobTypesRecoveredFromJobs(documents)`). `Core/ProjectStore.swift:1479` `jobTypesRecoveredFromWorks` (used at 431, 456, 599) reads `Project` rows, whose `jobType` drops a name it does not know. Pass the stored `projects` and `smallWorks` documents as `{ id, data }`.
8. **Offline** (`Core/Offline/OfflinePolicy.swift`): add `clients.save`, `clients.delete` and `settings.job_types` to `OfflineAction` (each id must be a row of `OFFLINE_ACTIONS`; `ProjectPlannerTests/OfflineBookingTombstoneTests.swift:100` compares the two lists). Job types is already greyed out offline (`Views/JobTypesManagementView.swift:39`, 70, 104, 190). Add, edit and delete client are not: `Views/CreateClientView.swift` and `Views/EditClientView.swift` have no offline check, though the store treats them as online only. Add `.onlineOnly` to the three buttons.
9. **A variation's job name** (`variationParentName({ jobNumber, siteName })`). `Models/VariationModels.swift:308` `parentName`, used at `Views/Variations/VariationEditorSheet.swift:331`, `VariationsListView.swift:129` and 205. One difference: with neither a number nor a site name the rule gives "Job" (web), the iPhone "". The owner has not chosen yet: keep the iPhone's `""` for that one case until he does.

## Android

- A45: on this version `canOpenClients` and `canOpenJobTypes` (1.141.0) can open both pages. Use `clientsListOrder`, `clientJobs`, `clientCreateDocument`, `clientEditFields`, `canDeleteClient`, `clientCreatedNotices` stored with `notificationCreateDocument`, and `jobTypesRecoveredFromJobs` with `mergeJobTypeCatalogues`.
- Grey the buttons with `offlineAvailability('clients.save')`, `'clients.delete'` and `'settings.job_types'`.

## New rulebook sections

- 1.158.0 — 2026-12-23

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
