## Summary

Two small things the owner asked for. On Home, "Who's on today" shows an unbooked person's name on its own and the missing hours as "−8h" in red in the Hours column. In Settings → Data health, "People with more than one Operatives row" gets a **Keep one row** button: the fullest row stays, the others are switched off, nothing is deleted and pay is not touched.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | Home table reads the name and hours apart. Data health gets the button. A row created by saving qualifications now runs the duplicate check. A profile save picks the preferred row. | `components/home/dashboard/WhosOnTodayCard.tsx`, `whosOnRows.ts`, `app/brand-shell.css`, `components/dataHealth/DuplicateOperativeRows.tsx`, `lib/dataHealth/tidyDuplicateOperativeRows.ts`, `lib/stores/operativeStore.ts`, `lib/stores/userStore.ts` |
| iOS | Not in this PR. The Home table does not exist there. Hand-off: the iPhone can switch a tidied row back on after launch. | `Core/OperativeStore.swift`, `Core/UserStore.swift`, `Rulebook+LinkedRosterRow.swift` |
| Shared rule | `dailyOverviewDay` returns `unbookedRows`; new `duplicateOperativeRowsTidyPlan`, `operativeRowsTidyConfirmText`; one `preferredOperativeRow`. RULEBOOK §6, §11. | `lib/canonical/dailyOverview.ts`, `operativeRowsTidy.ts`, `operativeRowPreference.ts`, `linkedRosterRow.ts`, `timesheetPayrollLines.ts` |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 23 Dec | Home: name alone, −8h in red | ✓ web; iPhone has no such table |
| 23 Dec | Keep one row per person from Data health | ✓ web; ✗ iPhone hand-off |
| 2 Dec | Never a second Operatives row for the same person | ✓ one missing web check added |

Judgement calls: the fullest row is kept; differences are shown and never overwritten; only people with a login and one email can be tidied.

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| web `components/home/dashboard/whosOnRows.ts` | `dailyOverviewDay` `unbookedRows` ✓ |
| web Daily Overview, Book labour | `unbookedNames` ✓ (unchanged) |
| web `components/dataHealth/DuplicateOperativeRows.tsx` | `duplicateOperativeRows`, `duplicateOperativeRowsTidyPlan` ✓ |
| web `lib/stores/operativeStore.ts` `saveOperative` | `operativeRowDuplicateOf` ✓ |
| web `lib/stores/operativeStore.ts` `patchOperativeQualifications` (create) | `operativeRowDuplicateOf` ✓ (missing ✗ fixed here) |
| web `lib/stores/userStore.ts` `syncLinkedOperative` | `linkedRosterRowFor` ✓ (update only; prefers the fullest row) |
| `lib/canonical/linkedRosterRow.ts`, `timesheetPayrollLines.ts` | `preferredOperativeRow` ✓ (two copies ✗ fixed here) |
| iOS `Core/OperativeStore.swift` `addOperative` | `operativeRowDuplicateOf` ✓ (goes ahead when the script does not answer: follow-up) |
| iOS `Core/OperativeStore.swift:1139` `operativeRow(for:in:)` | ✗ first row on the email, active or not (follow-up) |
| iOS `Core/UserStore.swift:4643` `syncActiveOperativesWithUserAccounts` | ✗ switches a row back on with no duplicate check (follow-up) |
| Cloud Functions | only read `operatives` |

## Ways in checked

- Home → Who's on today: the real card in the UI harness, light and dark, 1440 and 390 px.
- Settings → Data health: the real card in a harness, pressed through the question to the save.

## Screen map rows updated

Home / dashboard, Data health.

## Deploy needed

Nothing to deploy.

## minimumIosBuild needed

No. No pay or hours change, and nothing an older iPhone writes is refused.

## Not done / follow-ups

- iPhone: until the hand-off ships, a staff phone can switch the tidied row back on (two active rows again; nothing is lost).
- Home: a partly booked person still reads "Nothing booked" in the Booking column, as before.
- People with no login who have two rows cannot be tidied with the button.

## What I did NOT check

- No production data: Fin Donovan's two real rows were not read.
- No signed-in browser run on the live site; no phone build.
- The iPhone was read, not run.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [x] Every way in opened and matched (list them)
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
