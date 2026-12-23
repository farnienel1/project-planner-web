# Release K: state at hand-over

Worktree `/home/user/wt/k59`, branch `local/k59`, base main = rulebook 1.148.0 (930e0678). Nothing committed, pushed or published. All work is in the working tree; new files are `git add -N`. No file is left broken: `tsc --noEmit` shows only the 4 known `xlsx` errors.

## Items

| Item | State | Rulebook functions | Web moved onto it |
|---|---|---|---|
| P106 firm editor | code + tests + fixtures done | `subcontractorForms.ts`: `subcontractorFirmReady`, `subcontractorFirmFields`, `subcontractorTrades`, `subcontractorFirmList/Matches/InTrade`, `SUBCONTRACTOR_ALL_TRADES` | `SubcontractorsScreen.tsx`, `subcontractorStore.ts` (`subcontractorPayload`) |
| P107 operative editor | code + tests + fixtures done | `subcontractorContactReady`, `subcontractorContactFields`, `subcontractorContactNameParts`, `subcontractorContactsWith`, `SUBCONTRACTOR_CONTACT_POSITIONS`, `SUBCONTRACTOR_DEFAULT_POSITION` | `SubcontractorsScreen.tsx` |
| P27 wholesalers | code + tests + fixtures done for search, town, list, stats, recent activity, history filter. The address text is the already exported `tidyUkPostcodesInText`. The other P27 sub-items (39–45) were not looked at | `wholesalerScreen.ts`: `wholesalerCity`, `wholesalerMatches`, `wholesalerList`, `wholesalerActivity`, `wholesalerSendSummary`, `wholesalerHistoryMatches`, `WHOLESALER_RECENT_SENDS` | `WholesalersScreen.tsx` |
| P290 contacts with no id | code + tests + fixture done | `wholesalerFields` (`operationsDocuments.ts`) takes optional `context.wholesalerId`; without it, unchanged | `wholesalerStore.ts`, `WholesalerEditor` pass it |
| P82 category chips | rule + tests + fixtures done | `materialLines.ts`: `materialCategoryChips(used, typed)`, max 6 | not called on web (web has no chips; its fixed list `lib/materials/materialCategorySuggestions.ts` stays, question 6) |
| P340 who changes a line | rule + tests + fixtures done | `canManageMaterialLine(viewer, line)`, the iPhone's rule | not called on web (question 7): `ProjectMaterialsSection.tsx` still uses `canDelete={!isOperative}` |
| P341 "Material added" | code + tests + fixtures done | `materialAddedNotices(input)` | `materialOrderNotifications.ts`; `materialOrderRecipientsInput.ts` deleted, its two tests are now `materialAddedNotices.test.ts` |
| P342 typed line to catalogue | rule + tests + fixtures done | `materialCatalogueDuplicate`, `materialCatalogueDuplicateMessage`, `materialCatalogueItemFromLine` | the duplicate check in `MaterialCatalogueScreen.tsx`; `materialCatalogueItemFromLine` is not called on web (question 8) |

Exports: one block each in `lib/canonical/index.ts` and `bundleEntry.ts`. Web copies deleted: `cityFromAddress`, `lineMatchesMaterialQuery`, `materialOrderRecipientsInput.ts`, the editor and list code above.

## Checks run
- `lib/canonical/launchForms.test.ts` + `lib/materials/*.test.ts`: 35 pass, 0 fail.
- `lib/testing/launchFormsWebToday.test.ts`: 5 pass. Old web code copied verbatim, compared with the new functions on 3,000 random cases per test. The run was before a type-only change to `MaterialAddedNotice`.
- Contract JSON regenerated with the new samples (`crossPlatformContract.samples.ts`), and 22 names added to `crossPlatformContract.test.ts`.

## Checks NOT run
- `crossPlatformContract.test.ts`: needs the pack built first (`node scripts/build-canonical-bundle.mjs`); then restore `git checkout -- lib/canonical/dist functions/canonical-business.js docs/ios-handoff`.
- eslint on the changed files, `scripts/check-second-calculators.mjs`, `canonical.test.ts` (wholesaler tests near L23994–24048), any browser run, the full suite.

## Left to do
1. The checks above.
2. Section text in `docs/RULEBOOK.md`: §28 (wholesalers, chips, line owner, notice, catalogue), §30 (firm and operative editors), §1 (P290 in the wholesaler writer). None written.
3. `docs/CANONICAL_ARCHITECTURE.md` row "Rulebook x.y.z"; L189 there mentions the material notice. `docs/SCREEN_MAP.md` rows: Sub contractors, Wholesalers, Materials, catalogue.
4. Papers in this folder: `changelog.md`, `ios-notes.md`, `pr-body.md`, `decisions.md`. None written.
5. Replace `x.y.z` in code comments, one fixture name and its JSON when the version is chosen.

## Questions sent to the lead: no reply seen. Each app keeps today's behaviour
1. Operative Position list and blank trade: recommended website's.
2. Trade suggestions: recommended the company's own firms' trades.
3. Saving a new trade to `settings/tradeTypeInventory` (iPhone only): recommended leave as is.
4. Wholesaler search by contact phone: recommended yes on every app.
5. "Last order": web counts quotes too, iPhone orders only. Recommended orders only; the rule returns `lastSendMs` and `lastOrderMs`.
6. Category chips source: recommended the company's own categories.
7. Operative changing material lines: recommended the iPhone's rule, which matches the server rules.
8. Typed material added to the catalogue (iPhone only): no recommendation, owner to decide.
9. Duplicate question when adding a line to a job (iPhone only): recommended keep.

## iPhone facts (origin/main as read; line numbers approximate where marked ~)
- `SubcontractorsView.swift`: ~L885–891 trade suggestions, L971–985 operative sheet onAppear, L987 `applyTradeSelection`, L1016 trade inventory.
- `Project Planner/FirebaseBackend.swift`: L11024–11100 `saveSubcontractor` / `mergeOrganizationTradeTypes`; L10502 and L10512 `upsertMaterialCatalogueFromMaterial`; L11475 `normalizedMaterialCategory`; ~L10930–10939 wholesaler save.
- That upsert runs on any save, new or edited, with no `catalogueItemId`, for people who pass `canManageMaterialCatalogue`. It passes only `defaultUnit` / length, so a Reel becomes a Drum. The new function also carries the order unit and contents, which is a behaviour difference.
- `WholesalersRevampViews.swift`: L49–62 search, L999–1015 stats.
- `MaterialsModels.swift`: L390–430 `involves` and labels, L475–500 `WholesalerFormatting.city`, L652 `materialCanBeManagedByCurrentUser` (used in `MaterialsView.swift` L373 and L470, `MaterialsProjectListUI.swift` L287).
- `MaterialsCatalogueFlow.swift`: ~L435 category suggestions, ~L649 duplicate check.
- `Views/MaterialsAddWithCatalogueSheet.swift`: L67 category suggestions (catalogue + recent lines, max 6), ~L662 duplicate check (new line with nothing picked only).
- `Core/MaterialCatalogDuplicateDetection.swift` L45: same normalisation as `materialIdentityKey`.
- `NotificationService.swift` L858 `notifyMaterialAdded`.

## Android facts
None recorded. My notes hold no Android file:line, so the Android spots still have to be looked up in `/home/user/farnienel1/project-planner-android` (read only).

## Already in lib/canonical, do not rebuild
`staffTrade.ts` list and `staffTradeComplete`; `wholesalerFields` (P68 a); `MATERIAL_CATALOGUE_CSV_LIMIT_TEXT`, `personSignatureName` (P82 b, c); `tradeTypeInventoryWriteFields` / `parseTradeTypeInventory`; `materialSend.ts` (P79 and related); `subcontractorWriteFields`; `canManageMaterialCatalogue` (takes `{ level }` or the resolved role, not a users document).

## Noticed, not fixed
- A sub contractor save drops contact fields the website does not know, and gives a contact with no created time a new one each save (as today).
- Web lets an operative open anyone's material line; the server then refuses the save (question 7).
