# Move bookings filed under an Operatives row onto the person's account (owner only, one-off)

Owner decision 1 Dec, item 8 (rulebook 1.98.0). Optional tidy-up. **Without `--apply` it only reads.**

## What this does

Some labour bookings store an **Operatives list row id** as the person, although that person has an app account. The
apps already find these bookings under the person (they read every id a person goes by), so nothing is broken; this
moves them onto the account id so every screen and report reads them the simple way.

`scripts/relink-operative-row-bookings.mjs` looks at every labour booking whose person is an Operatives row id and moves
it only when the row clearly belongs to one account (the row's link to an account, and/or the company's email record
for the row's email — and they agree). It **leaves alone** (and lists with `?`): ghost operatives, deleted people,
rows linked to two different accounts, rows with no account, and accounts of another company.

It writes only the booking's person field. Signed and exported timesheets do **not** change: a moved booking never sends
a timesheet back for signing and never makes a revision due (checked by a rulebook test). Nobody gets a notification.

## Before you start (once)

Each step is one command. Type it (or paste it) into Terminal and press Return.

1. Open **Terminal** (Applications → Utilities → Terminal).
2. Go to the web folder:
   ```bash
   cd ~/Developer/project-planner-web
   ```
   You should see the prompt end in `project-planner-web`.
3. Get the latest code:
   ```bash
   git pull
   ```
   You should see `Already up to date.` or a list of changed files.
4. Install the Firebase tools the script uses (takes a minute):
   ```bash
   cd functions && npm ci && cd ..
   ```
   You should see `added … packages` and be back in `project-planner-web`.
5. Sign in to Google with the account that owns the Firebase project (a browser window opens; pick that account and
   allow access):
   ```bash
   gcloud auth application-default login
   ```
   You should see `Credentials saved to file: …`.
6. Find your company id: in the Firebase console, open **Firestore Database → organizations**. The company id is the
   document id on the left.

## Step 1 — back up first

Make a full copy of the database before writing anything (it goes to the project's storage bucket):

```bash
gcloud firestore export gs://project-planner-f986c.firebasestorage.app/backups/before-relink --project project-planner-f986c
```

You should see `done: true` at the end. If it asks to enable an API, answer `y`.

## Step 2 — look (dry run, writes nothing)

One company (replace `YOUR_COMPANY_ID`):

```bash
node scripts/relink-operative-row-bookings.mjs --project project-planner-f986c --org YOUR_COMPANY_ID
```

Or every company:

```bash
node scripts/relink-operative-row-bookings.mjs --project project-planner-f986c --all
```

You should see one line per booking it **would move** (`would move bookings/… : operativeId "row" → "account"`), lines
starting with `?` for bookings it leaves alone (with the reason), and a `Summary:` line ending
`Nothing was written (dry run; pass --apply).` Read the list. If anything looks wrong, stop and send it to Claude.

## Step 3 — write

Only after checking Step 2, the same command with `--apply`:

```bash
node scripts/relink-operative-row-bookings.mjs --project project-planner-f986c --org YOUR_COMPANY_ID --apply
```

You should see `move bookings/…` lines and a `Summary:` line with the number moved.

## Step 4 — check

Run Step 2 again. You should see `0 to move`. Open the app: the people's schedules, timesheets and the weekly report read
exactly as before.
