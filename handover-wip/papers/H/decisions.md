## 23 Dec decisions (Release H: missing hours on Home, one Operatives row per person)

| Date | Decision | Status |
|---|---|---|
| 23 Dec | **Home "Who's on today": an unbooked person shows the name alone, and the Hours column shows the missing hours as −8h in red.** | done web + rulebook (x.y.z, `dailyOverviewDay` `unbookedRows`); iPhone n/a (no such table) |
| 23 Dec | **People with more than one Operatives row can be tidied from Data health: "Keep one row".** One row stays active, the others are switched off, nothing is deleted, pay is not touched. | done web + rulebook (x.y.z, `duplicateOperativeRowsTidyPlan`); iPhone hand-off (it can switch the other row back on until fixed) |

## Release H judgement calls (owner to confirm)

| Date | Choice | Status |
|---|---|---|
| 23 Dec | The row kept is the fullest one: active, then most qualifications, then newest. That is the row the app already prefers for this person. | done, to confirm |
| 23 Dec | When the two rows disagree (pay, an expiry date, a certificate, phone, trade, notes), the kept row's value stays and the difference is shown before saving. Nothing is chosen silently. | done, to confirm |
| 23 Dec | Only people with an app login whose rows share one email can be tidied. Rows with no login, or with different emails, are refused with a plain message, because they may be different people. | done, to confirm |
| 23 Dec | A qualification held on both rows gave two expiry warnings; it gives one after tidying (the kept row's date). One held only on the other row keeps its warning, under the kept row; if someone had dismissed it, it can show once more. | done, to confirm |
| 23 Dec | A partly booked person still reads "Nothing booked" in the Booking column (e.g. −3.5h). It did before too. Reword to "Partly booked"? | question |
