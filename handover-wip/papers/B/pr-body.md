## Summary

Signing your own timesheet, taking a signature off again, the price work and expense form and the line manager's struck-through amounts become shared rules, so Android and the iPhone can call what web does (Android launch P490 to P496). Five owner answers of 23 Dec are built with it; two of them change when a person must sign again.

[Certain] Apart from those answers the website behaves as before: golden tests recorded from the old code pass, except where these answers change the save: in `p234Golden.json` 74 of the 1,690 save cases and one named case were recorded again (entries changed on a signed, exported or revision sheet; a self-signed person signing over an old sign-off; a line manager signing off a sheet the person has not signed). All 74 are of those kinds. And 20,000 random cases per rule gave the same result before the review fixes (5,000 for the totals; not run again since). A second random test (400 sheets) signs the sheet on the screen and the sheet a reload reads: same pay both ways.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | Calls the shared rules. A price work or expense change on a signed sheet takes the signature off, with one sentence first. A message when the end date is ticked and empty. The "adjustments" caption only when the total differs. | `components/timesheets/TimesheetPeriodPage.tsx`, `lib/timesheets/timesheetOwnerSave.ts` (new), `timesheetApprovalPolicy.ts`, `weeklyReportOverride.ts`, `timesheetAdjustments.ts`, `timesheetStorage.ts`, `lib/pay/*` |
| iOS | Not changed here; exact work in the hand-off notes | `InvoicingView.swift`, `TimesheetManagerReviewSupport.swift`, `Rulebook+SecuritySwitches.swift` |
| Shared rule | §8: `timesheetOwnerSignNext`, `timesheetSelfApproved`, `timesheetClearedSignatures`, `timesheetEntryChangeWarning`, `timesheetOwnerEntriesNext`, `timesheetSnapshotStep`, `timesheetEntryDraft`, `timesheetLineAmountShown`, `timesheetTotalsShown`, `personPayProfileIds`, `personPayProfile`, `PAY_RATE_HISTORY_COLLECTION`; `timesheetSavePlan` and `timesheetOwnerWriteFields` apply the owner answers | `lib/canonical/timesheetOwnerSign.ts`, `timesheetEntryDraft.ts`, `timesheetManagerChanges.ts` (new), `timesheetSavePlan.ts`, `timesheetEntryReviews.ts`, `payProfile.ts`, `payRate.ts` |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 23 Dec | Clearing signatures also clears `approvedAt` and the approver's name | ✓ done |
| 23 Dec | A person who now signs their own timesheet can change entries on one an earlier line manager signed off (not exported); the old sign-off goes and they sign again | ✓ done; today's security rules accept it |
| 23 Dec | Adding, changing or deleting an entry after signing, before the line manager signs, removes the person's signature on every app, said first | ✓ web and shared rule; iPhone in the hand-off |
| 23 Dec | The form follows web, plus a message for a ticked, empty end date | ✓ web and shared rule; iPhone in the hand-off |
| 23 Dec | "Includes line manager adjustments" only when the total differs | ✓ done |

Judgement calls for the owner to confirm: the wording of the shared sentence; decisions already made on other entries stay; an entry change is refused, in words, on a signed-off or exported sheet; a line manager's sign-off is refused when the person's signature changed meanwhile; "Accept" on "Re-sign required" only opens the form; the caption compares with what was submitted. One question: whether the "extras" row shows when everything in it was declined (iPhone yes, web no; each unchanged).

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| web `TimesheetPeriodPage.tsx`: the person signs | `timesheetOwnerSignNext` ✓ fixed here |
| web `TimesheetPeriodPage.tsx`: add, edit, delete an entry | `timesheetEntryChangeWarning`, `timesheetOwnerEntriesNext`, `timesheetEntryDraft` ✓ fixed here |
| web `TimesheetPeriodPage.tsx`: line amounts, totals, headings | `timesheetLineAmountShown`, `timesheetTotalsShown`, `timesheetEntryListTitles` ✓ fixed here |
| web `weeklyReportOverride.ts` (also Export and Generate Timesheet) | `timesheetSnapshotStep` → `timesheetSignedSnapshot` ✓ fixed here |
| web `timesheetStorage.ts` `saveTimesheetDraft` | `timesheetSavePlan` ✓; its refusal is now shown, and a signature it took off that was made on another device |
| web `timesheetAdjustments.ts` `managerAdjustmentRows` (the adjustments card) | web only ✗ follow-up: the iPhone has its own card |
| web `lib/pay/payProfileOverlay.ts`, `ownPayRecord.ts`, `userStore.ts`, `lib/annualLeave/useLeaveEmployment.ts` | `personPayProfileIds`, `personPayProfile` ✓ fixed here |
| web pay history: `dayRateHistoryStorage.ts`, `userStore.ts`, `linkPersonId.ts`, `formerPeople.ts`, `OperativeForm.tsx`, `companyExport/sources.ts` | `PAY_RATE_HISTORY_COLLECTION` ✓ fixed here |
| iOS `InvoicingView.swift` `clearSignatures`, `entryEditClearsSignatures`, `TimesheetMoneyEntrySheet`, `ownerTotals` / `submittedTotals` | own code ✗ hand-off |
| iOS `TimesheetManagerReviewSupport.swift` `TimesheetAdjustedAmountText` | own code ✗ hand-off (same answer) |

## Ways in checked

My Timesheets (current and past pay runs), a line manager's or admin's review, Export and Generate Timesheet all go through the same page, `applyWeeklyReportOverride` and `saveTimesheetDraft`. Read in code only.

## Screen map rows updated

Timesheet period detail / review / sign.

## Deploy needed

Nothing to deploy (hosting only; no rules, indexes, storage or functions).

## minimumIosBuild needed

Recommended, not required. When a person must sign again changes: until it updates, an iPhone keeps the person's signature when they add an entry before their line manager signs; web and Android take it off. Nothing an older iPhone writes is refused, no pay rule changes, and the line manager still signs the real figures. Raise it to the iPhone build that ships the hand-off.

## Not done / follow-ups

- iPhone: everything in the hand-off.
- The line manager adjustments card stays web's own.
- Export (`timesheetExport.ts`) still treats an `exportedAt` left beside an invoice as already exported, so such a sheet cannot be exported. Unchanged.
- The sign-off check reads the sheet just before the write, not in a transaction: a change in that moment is not caught.
- Android reads only the current id's pay profile on some screens (notes for the Android chat).

## What I did NOT check

- [Certain] No browser run, no phone build, no production data. The page's wiring was read and type-checked, not clicked.
- iPhone and Android behaviour was read in code, not run.
- The full security rules suite was not run (no rules change); the new suite was, on the emulator.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [x] Every way in opened and matched (list them): read in code only
- [x] Web file + iOS file named per rule; iOS hand-off notes written
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
