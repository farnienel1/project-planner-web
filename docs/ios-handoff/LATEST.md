# iOS follow-on — rulebook 1.185.0

Generated 2026-12-26 by `npm run rulebook:handoff` in project-planner-web. Paste this whole file into the iOS agent.
The web repo copy of `docs/RULEBOOK.md` is canonical. iOS mirrors it exactly; never edit the iOS mirror by hand.

```
╔══════════════════════════════════════════════════════════════════╗
║ FOLLOW-ON — paste into the iOS agent                             ║
╚══════════════════════════════════════════════════════════════════╝
Started on: web
Rulebook version: 1.184.0 → 1.185.0
Packed hash: d5aada1072924dac1b60be12b69d57a192548d1c55818c7029fd53a8e849eb0c
Rulebook sha256: a3b5cd2745461ceecc3b7c596af3b1743460658f72381eeae6a4defc45e904c0
Copy (do not edit by hand) — run scripts/sync-rulebook-from-web.sh in the iOS repo, which copies:
  web lib/canonical/dist/canonical-business.js      → iOS Project Planner/Canonical/canonical-business.js
  web lib/canonical/dist/canonical-business.sha256  → iOS Project Planner/Canonical/canonical-business.js.sha256
  web lib/canonical/dist/canonical-manifest.json    → iOS Project Planner/Canonical/canonical-manifest.json
  web docs/RULEBOOK.md                              → iOS docs/RULEBOOK.md
  web lib/canonical/parity-fixture.json             → iOS ProjectPlannerTests/CanonicalParityFixture.json
  web lib/canonical/cross-platform-contract.json    → iOS ProjectPlannerTests/CrossPlatformContract.json
  web lib/canonical/data-parity-fixture.json        → iOS ProjectPlannerTests/DataParityFixture.json
Contract sha256: 5899b0a71da1e9cf58d32be5e419c8fb8b16537bc54e3b63b3d1e521b152d9ad
Data-parity fixture sha256: c2db4a64c22f36ddda48453c0d26da28fc802df9c8c93c0d876e8097a9eb176f
Call: CanonicalBusinessEngine — no second calculator in Swift.
Exports added: APP_CHECK_HEADER, APP_CHECK_PHONE_ROUTES, APP_UPDATE_REQUIRED_MESSAGE, APP_UPDATE_REQUIRED_TITLE, companyMapDefaultText, dailyOverviewMayPublish
Exports removed: none
Web files that changed the rules: docs/RULEBOOK.md, lib/canonical/appCheck.ts, lib/canonical/bundleEntry.ts, lib/canonical/companyMapCentre.ts, lib/canonical/cross-platform-contract.json, lib/canonical/dailyOverview.ts, lib/canonical/index.ts, lib/canonical/platformConfig.ts, lib/canonical/uploadsAndWords.samples.ts, lib/canonical/uploadsAndWords.test.ts
Done when:
- [ ] Packed hash in iOS equals d5aada1072924dac1b60be12b69d57a192548d1c55818c7029fd53a8e849eb0c
- [ ] iOS docs/RULEBOOK.md is byte-identical (sha256 a3b5cd2745461ceecc3b7c596af3b1743460658f72381eeae6a4defc45e904c0)
- [ ] RulebookParityTests pass (CanonicalBusinessEngine.rulebookVersion() == 1.185.0)
- [ ] Every Swift caller of a changed rule calls CanonicalBusinessEngine
- [ ] Same Firebase fields read and written as web
- [ ] Any disagreement traced to its first divergence — no copied screen number
```

## What changed in 1.185.0

Small shared parts for the Android app. Who sees what, what is paid and what is counted is as before, and no page of the website changes.
- **The unread number in a push for Android** (§13, P5): the push function sends the number the iPhone already gets (`functions/pushUnreadNumber.js`). No new app version is needed for it.
- **Who is unbooked waits for the bookings** (§6, P817 b): `dailyOverviewMayPublish` moved into the rulebook as it is.
- **The line under Country on Company details** (§4.1, P837): new `companyMapDefaultText`, in the iPhone's words.
- **The words of the update screen** (§18, P148) and **the App Check header** (§18, P149): `APP_UPDATE_REQUIRED_TITLE`, `APP_UPDATE_REQUIRED_MESSAGE`, `APP_CHECK_HEADER`, `APP_CHECK_PHONE_ROUTES`. The same words and header as before; nothing is refused.
- **Deploy:** one Cloud Function, by the owner: `firebase deploy --only functions:inbox-push:sendDevicePushOnNotificationCreate --project project-planner-f986c`. No rules or index; no migration. `minimumIosBuild` not needed.

## iOS work for 1.185.0

Small shared parts for Android (P5, P817 b, P837, P148, P149). The sync alone is safe: no figure, query or payment changes, and nothing here has to be in the launch build.

1. `scripts/sync-rulebook-from-web.sh`.
2. **After launch, the same words and header as today, from the rulebook:** `Views/CompanyDetailsEditView.swift` "Map default: …" is `companyMapDefaultText(countryCode)` in place of `CountryCapitalDirectory.fallbackDescription`; `Views/ForcedUpdateView.swift` shows `APP_UPDATE_REQUIRED_TITLE` and `APP_UPDATE_REQUIRED_MESSAGE`; `MaterialRequestEmailClient.appCheckHeader` is `APP_CHECK_HEADER`.
3. **After launch, App Check** (§18, P149): `Core/AccountDeletionClient.swift` sends the App Check token in that header too, as the email requests do; without a token the request goes as today.
4. **To ask the owner first** (§6, P817 b): the iPhone's Daily Overview does not wait before it names unbooked people; the website and Android ask `dailyOverviewMayPublish`.

**Android:** sync, then P817 b (`DailyOverviewData.kt`: only the unbooked names and their figure wait, for the booking lists and the day's bank holidays; the bookings that have come show), P837 (the line under Country), P148 and P149 (the constants). P5 needs no change in the app: the number comes with the push once the owner has published the function.

`minimumIosBuild` not needed: no stored field changes its meaning, and nothing is refused.

## New rulebook sections

- 1.185.0 — 2026-12-26

## Workflow for the iOS agent

1. Run `scripts/sync-rulebook-from-web.sh` (or copy the files above), then run the iOS tests.
2. Produce a numbered Gap Report (Finding / Evidence / Rule / Severity / Solution / Action) for the changes above and **stop**.
3. Implement only what the user approves, in the iOS repo only.
4. Report any web-side gap back to the web agent instead of diverging on iOS.
