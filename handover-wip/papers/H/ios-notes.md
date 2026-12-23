# iPhone work

1. **Home "Who's on today"** — nothing to do. The iPhone Home has no such table: `unbookedNames` is read only by Daily Overview (`Project Planner/Views/DailyOverviewView.swift:265`, `:668`; `Project Planner/Canonical/CanonicalBusinessEngine.swift:695`), whose words are unchanged. `unbookedRows` may be used there later.
2. **A tidied Operatives row must stay off (do this one first).** After an admin presses **Keep one row** on the website, the iPhone can switch the other row back on:
   - `Project Planner/Core/OperativeStore.swift:1139` `operativeRow(for:in:)` returns the **first** row on the email, active or not.
   - `Project Planner/Core/UserStore.swift:4643` `syncActiveOperativesWithUserAccounts` (run on staff phones shortly after launch, `ContentView.swift`) sets `isActive = true` on that row when it is inactive.
   - Fix: choose the row as the rulebook does — active, then the most qualifications, certificates and expiry dates, then the newest `updatedAt` — and never switch a row back on when the person already has another active row.
3. **Qualification edits can go to the switched-off row** for the same reason (`HomeView.swift:1879`, `ManageUsersView.swift:1879`, `:4516`, `UserProfileSummaryView.swift:197`); a row that is off gives no expiry warnings. The fix in 2 covers those that use `operativeRow(for:in:)`. Direct "first row with this email" lookups need the same: `ManageUsersView.swift` about 1881, `HolidayView.swift:2010`, `OperativeAnnualLeaveViews.swift:1801`.
4. **Profile saves** — `Rulebook+LinkedRosterRow.swift:167`: pass each row's `qualifications`, `qualificationExpiryDates`, `qualificationCertificateURLs` and `updatedAt` to `linkedRosterRowFor`, so it picks the preferred row.
5. **Duplicate check** — `OperativeStore.addOperative` (:737) already runs it, but goes ahead when the script does not answer. Refuse instead, as Add user does (owner 10 Nov).
6. **Data health** — no iPhone screen, so no Keep one row button.
7. Contract fixtures: `ruleCalls` gain `duplicateOperativeRowsTidyPlan` (two) and `operativeRowsTidyConfirmText`; `dailyOverviewDays` gain `unbookedRows`.

`minimumIosBuild` not needed. Until 2 ships, a tidied person can come back on the Data health card; press the button again. Nothing is lost.

# Android

- Home and Daily Overview: `unbookedRows` gives the name and the missing hours apart.
- Anything that picks one `operatives` row for a person uses the order in 2, and never switches a row back on when another active row of the person exists.
