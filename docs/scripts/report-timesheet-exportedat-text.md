# Report: timesheets whose export date is stored as text (read only)

A timesheet's `exportedAt` (when it was exported) should be a Firestore timestamp. If it is stored as text instead, the
apps read the sheet as exported (frozen), but the security rules do not (rulebook §16, 1.54.1). This report counts how
many timesheets are stored that way, per organisation, and lists them, so they can be looked at. Expected: **0**.

It **only reads**. It never writes, deletes or changes anything.

## Steps

1. Open Terminal and go to the web folder:
   `cd ~/Developer/project-planner-web`
   (nothing visible happens)
2. Get the latest code:
   `git pull`
   You should see the files updated, or `Already up to date.`
3. Make sure firebase-admin is installed (once):
   `cd functions && npm ci && cd ..`
   You should see `added … packages`.
4. Sign in for Google Cloud reads (once per machine):
   `gcloud auth application-default login`
   A browser opens; sign in with the owner account.
5. Run the report for every organisation:
   `node scripts/report-timesheet-exportedat-text.mjs --project project-planner-f986c --all-orgs`
   (or `--org <organisationId>` for one)

## What you see

- `READ-ONLY report (nothing is written)` first.
- One line per organisation: timesheets checked, how many have `exportedAt` stored as text, and how many of those are blank text.
- `TOTAL …` and, if any, each timesheet document with the text it holds.
- `Nothing was written.` last.

If the total is **0**, nothing needs doing. If it is above 0, send Claude the list: those sheets show as exported in the
apps while the security rules still let them be changed.
