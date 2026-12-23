## 23 Dec: site map, site audit and hub figures, reminders, small words (x.y.z)

The owner was out; every question is logged and each app is left as it is today.

| Date | Decision / question | Status |
|---|---|---|
| 23 Dec | **P8 dropped:** Android uses its own crash reporting; no shared rule. | decided (coordinator; owner to confirm) |
| 23 Dec | **J-Q1. "Last submitted" on a job's site audits:** both web pages take the audit with the newest audit date (one prints the date, the other "3 days ago"); the iPhone takes the one created last ("3 days ago"). They differ only when someone back-dates an audit. Recommend: created last. | question |
| 23 Dec | **J-Q2. "Photos" on a job's site audits:** the iPhone and web's job page count every item; web's Site audit page counts only items with a photo. Example: 3 items, 2 with a photo → 3 or 2. Recommend: items with a photo. | question |
| 23 Dec | **J-Q3. An audit with an unknown type** has no chip on web's job page, is "Other" on web's hub, and is "General" on the iPhone. Recommend: "Other" everywhere. | question |
| 23 Dec | **J-Q4. Map coordinates typed as an address without a comma** ("51.5 -0.12"): web places the job, the iPhone does not. Recommend: web's way. | question |
| 23 Dec | **J-Q5. Variations saved by an old iPhone under a re-formatted job id:** the phones read them, web does not (only jobs whose id is not in capitals or not a UUID). Recommend: web reads both. | question |
| 23 Dec | **J-Q6. Sign-in messages:** the phones list every problem at once and check the email's shape; web checks only for blanks, one at a time. Recommend: web follows the phones. | question |
| 23 Dec | **P5. Android's app-icon number on a background push** needs a Cloud Function change and an owner deploy. | open (owner steps in the release report) |

### x.y.z judgement calls (owner to confirm)

| Date | Choice | Status |
|---|---|---|
| 23 Dec | **Data check (hidden panel):** when no list could be compared it now says "Data check: no lists could be compared this time (checked 14:05)" with the reasons, not "all lists match". | done, owner to confirm |
| 23 Dec | **Reminders a phone sets on itself** follow the company's time zone and spell September "Sept"; the iPhone's cut-off reminder uses the phone's clock today. Applies on the iPhone only once it calls the rule. | rulebook done, owner to confirm; iPhone unchanged |
| 23 Dec | **Who gets the cut-off reminder** follows the user level: a person with no level set counts as a manager and gets it (the iPhone skips them today); an admin with a stray operative-mode flag gets it (skipped today); a person whose role is operative but who carries a manager flag no longer gets it (they do today). | rulebook done, owner to confirm; iPhone unchanged |
| 23 Dec | **Submitting a new site audit works offline** has its own line in the offline table; both phones already did it. Changing a saved audit still needs a connection. | done, owner to confirm |
