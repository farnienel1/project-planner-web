## 23 Dec decisions (Release D: Weekly report timesheets)

| Date | Decision | Status |
|---|---|---|
| 23 Dec | **D-Q1 (a): a report that could not load everything stops.** When anyone's timesheets, the pay-rate history or the approved clashes cannot be loaded, the Weekly report stops, names the people it could not load and shows Retry; the Payrun Snapshot does the same for what it reads itself (timesheets, overtime, price work and expenses; it reads no pay-rate history or clashes). A person with no timesheet is not a failure. Before, web built the report without them and said nothing. | done web + rulebook (`reportReadsCheck`); iPhone hand-off; Android builds on it |
| 23 Dec | **D-Q2 (already settled: PAYE follows the day, rulebook §8): whose timesheets count is asked pay run by pay run.** Someone who was self-employed for only part of the report still has that part's timesheets counted. Web already does; the iPhone asks once per person, so it can leave one out. | done web + rulebook (`weeklyReportTimesheetReads`); iPhone fix in the hand-off |
| 23 Dec | **D-Q3: timesheets filed under an old id stay as they are for now.** The Weekly report reads each person's current id only, on every app. The rule returns a list of ids per person, so adding old ids later changes no app code. First count how many such timesheets exist, with a read-only script. | kept; follow-up: the counting script |

## Release D judgement calls

| Date | Choice | Status |
|---|---|---|
| 23 Dec | The Payrun Snapshot also stops when overtime requests, reviews and reports, claim reports, price work or expenses cannot be loaded. It already stopped for these on web, with the raw error text; it now shows the shared sentence and Retry. | done web, owner to confirm |
| 23 Dec | Un-approving a clash on an open report reloads the approved clashes. If that reload fails, the report closes and shows the message with Retry, rather than leaving a list that may be wrong. | done web, owner to confirm |
| 23 Dec | The reports now ask the server directly. With no connection they stop; before, the browser's saved copy could answer "no timesheets" and the report was built from that. | done web, owner to confirm |
| 23 Dec | If the company's payment runs have not loaded, Generate now says the report could not be generated. Before, it built the report with no timesheets at all. | done web, owner to confirm |
| 23 Dec | At most 80 timesheets per person are read, as on web today. More than 80 pay runs back could leave an older one out; the iPhone has no such limit. | kept as web, owner to confirm |
| 23 Dec | Not covered by D-Q1: a failed load of the bookings, manager schedule bookings, jobs, annual leave or subcontractor bookings themselves. Web's Weekly report says nothing if one of these fails; the iPhone already stops for bookings. | **question**: should web's report stop for these too? Recommendation: yes, in the next release |
