## 23 Dec decisions (Release F, x.y.z: Payrun Snapshot, overtime and PAYE claims for the phones)

| Date | Decision | Status |
|---|---|---|
| 23 Dec | **F-Q1 (settled by rulebook 1.90.0): on the website's Payrun Snapshot a draft revision reads "REV 1 · waiting for line manager"**, not "waiting for Sam". The website had dropped the draft mark. | done web + rulebook (x.y.z, `payrunSnapshotSheetWithChange`) |
| 23 Dec | **F-Q5 (settled by platform guardrail 2): the website shows when a saved report was made in the company's time zone**, not the browser's. "24/11/2026, 14:05:33" reads "24 Nov 2026, 14:05"; "made 24/11/2026" reads "made 24 Nov 2026". | done web + rulebook (x.y.z, `savedReportTimeText`); the iPhone already does |

### Questions waiting for the owner (each app stays as today)

| Date | Question | Status |
|---|---|---|
| 23 Dec | F-Q2: should the iPhone's Payrun Snapshot show the note "One timesheet could not be checked for booking changes, so its stored sign-off is shown."? The website does. | question |
| 23 Dec | F-Q3: one set of words on a person's own pages while their pay details load or cannot be read? The website and iPhone differ. | question |
| 23 Dec | F-Q4: one set of button words on the custom date range? The website says "View Overtime" on every page; the iPhone's differ per page. | question |
| 23 Dec | F-Q6: one sentence after an overtime report is saved? The website says "Report saved and downloaded. Send it to payroll yourself."; the iPhone's starts "Report saved." | question |
| 23 Dec | F-Q7: should the iPhone's weekly report refuse Generate with no connection? The rule says online only; the screen does not check. | question |

### Judgement calls

| Date | Choice | Status |
|---|---|---|
| 23 Dec | A saved overtime report's time drops the seconds and reads "24 Nov 2026, 14:05", the shared style for a date and time. | done, owner to confirm |
