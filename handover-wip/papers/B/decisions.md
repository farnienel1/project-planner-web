## 23 Dec decisions (Release B: signing your own timesheet, P490 to P496)

| Date | Decision | Status |
|---|---|---|
| 23 Dec | **Clearing the signatures on a timesheet also clears the old "approved" time and the approver's name.** | owner yes · done web + rulebook (`timesheetClearedSignatures`); iPhone hand-off |
| 23 Dec | **A person who now signs their own timesheet can change price work or an expense on one an earlier line manager signed off** (not exported): the change is saved, the old sign-off goes and they sign again. Never for someone whose line manager signs. | owner yes · done web + rulebook (`timesheetSavePlan`); today's security rules accept it (emulator); iPhone hand-off |
| 23 Dec | **Adding, changing or deleting price work or an expense after signing, before the line manager signs, removes the person's signature on every app**, and the screen says so first. Late extras after sign-off are unchanged; a save that changes nothing removes nothing. | owner yes · done web + rulebook (`timesheetEntryChangeWarning`, `timesheetOwnerEntriesNext`); iPhone hand-off |
| 23 Dec | **The price work and expense form follows the website**, plus "Choose an end date." when the end date is ticked and empty. | owner yes · done web + rulebook (`timesheetEntryDraft`); iPhone hand-off |
| 23 Dec | **"Includes line manager adjustments" shows only when the total differs** (the iPhone's rule). | owner yes · done web + rulebook (`timesheetTotalsShown`) |

### Judgement calls (owner to confirm)

| Date | Choice | Status |
|---|---|---|
| 23 Dec | The shared sentence: "Adding, changing or deleting price work or an expense removes the signature from this timesheet. You will need to sign it again." | done, owner to confirm |
| 23 Dec | **A line manager's declines and edits stay after the person's change** — on booking lines and on other entries — also when a person who now signs their own timesheet takes an earlier line manager's sign-off off. | done, owner to confirm |
| 23 Dec | A line manager's sign-off is refused when the person changed or re-signed the timesheet meanwhile: "This timesheet changed while you were reviewing it, so your signature was not saved. Reload it: you can sign it off once the person has signed it." | done web + rulebook, owner to confirm |
| 23 Dec | When the person had signed on another device: "Your change is saved. You had signed this timesheet on another device, so that signature was removed. Please sign it again." | done web, owner to confirm |
| 23 Dec | Late extras open again on a timesheet whose "exported" time was only left by a generated invoice, as the security rules already allow (1.54.1). | done web + rulebook, owner to confirm |
| 23 Dec | If the line manager signs while the person is still changing an entry, the save is refused with "This timesheet is signed off — add it to your next timesheet." and nothing is written. | done, owner to confirm |
| 23 Dec | "Accept" on "Re-sign required" only opens the form. Before, it removed the signature and saved straight away, so cancelling the form lost the signature. | done web, owner to confirm; iPhone hand-off |
| 23 Dec | On a signed-off timesheet the "adjustments" caption compares with what the person submitted, read from the signed copy's own edited and declined rows; a late extra is an addition, not an adjustment. | done, owner to confirm |
| 23 Dec | An end date before the start date is still accepted, as on both apps today. | unchanged |
| 23 Dec | **Question: when the "extras" row shows.** After a line manager declines everything, the iPhone still shows the row (£0, the old amount struck through); the website hides it. Recommended: show it, so the person sees what was declined. | question; each app unchanged |
