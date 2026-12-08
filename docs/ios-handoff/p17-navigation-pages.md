# iOS hand-off — P17: which main pages a person gets (rulebook 1.119.0, §35)

Read against iOS `origin/main` dd4d5b74 (rulebook 1.117.1). Line numbers are from that commit. Applies to rulebook 1.119.0 and its review patch 1.119.1 (no behaviour change).
Web PR: `feat/p17-navigation-pages`. Rule: `docs/RULEBOOK.md` §35. Owner decisions 8 Dec 2026 (Q1–Q6 below).

## What moves

Which of the ten tab pages a person gets is now ONE rulebook function, `navigationPages(user, { profileLoading })`,
returning page keys in the iPhone's order:
`home, projects, smallWorks, operatives, annualLeave, managers, wholesalers, subContractors, settings, help`.
Swift stops putting the rule together itself; it passes `AppUser.permissionSubject` and shows the keys it gets back.

## 1. Wrapper to add (no Swift copy of the rule)

New file beside `Rulebook+SubcontractorDocuments.swift`, e.g. `Project Planner/Core/Rulebook+NavigationPages.swift`:

```swift
enum RulebookNavigationPage: String, CaseIterable {
    case home, projects, smallWorks, operatives, annualLeave, managers, wholesalers, subContractors, settings, help
}

extension CanonicalBusinessEngine {
    /// RULEBOOK 1.119.0 §35 `navigationPages(user, { profileLoading })`. `subject` is `AppUser.permissionSubject`,
    /// nil before the profile is read. If the script does not answer: the pages everyone gets plus Help (§35 "not
    /// known yet") — never more.
    nonisolated static func navigationPages(_ subject: [String: Any]?, profileLoading: Bool) -> Set<RulebookNavigationPage> {
        let raw = callJSON("navigationPages", arguments: [subject ?? NSNull(), ["profileLoading": profileLoading]]) as? [String]
        let keys = raw ?? ["home", "projects", "smallWorks", "annualLeave", "settings", "help"]
        return Set(keys.compactMap(RulebookNavigationPage.init(rawValue:)))
    }
}
```

(Check `callJSON`'s handling of `NSNull` against how other wrappers pass a missing user; the rule accepts `null`.)

## 2. Swift it replaces — `Project Planner/Core/UserStore.swift`

Add one helper, e.g. `func canOpenPage(_ page: RulebookNavigationPage) -> Bool` =
`CanonicalBusinessEngine.navigationPages(displayUser?.permissionSubject, profileLoading: isHomeProfileLoading).contains(page)`
(cache per `displayUser` / organisation if needed). Then:

| Lines | Today | After |
|---|---|---|
| 1724–1726 `isAnnualLeaveFeatureEnabled()` | `true` | `canOpenPage(.annualLeave)` (same answer) |
| 1758–1765 `canViewOperatives()` | not operative mode; super admin; else `canManageOperatives` | `canOpenPage(.operatives)` |
| 1775–1782 `canAccessWholesalers()` | not operative mode; super admin; raw `permissions.manager/adminAccess` or role + `effectivePermissions.wholesalersOrderHistory` | `canOpenPage(.wholesalers)` |
| 1785–1787 `canViewWholesalerOrderHistory()` | `canAccessWholesalers()` | unchanged |
| 1827–1829 `canViewProjects()` | `true` | `canOpenPage(.projects)` (same answer) |
| 2102–2105 `canViewManagers()` | not operative mode; `hasAdminAccess()` (`isRosterAdmin`) | `canOpenPage(.managers)` |
| 2108–2110 `canEditManagers()` | `canViewManagers()` | unchanged |
| 2146–2154 `canManageSubcontractors()` | not operative mode; **true while `isHomeProfileLoading`**; else `canManageSubcontractors` | `canOpenPage(.subContractors)` (Q6: no longer true while loading) |
| Help (no function today: `!isOperativeMode()` in ContentView) | not operative mode | add `canViewHelp()` = `canOpenPage(.help)` |

`isOperativeMode()` (2456–2469) and `hasAdminAccess()` (1718–1721) stay: other screens use them. They are not the
tab rule any more.

## 3. Tab lists — `Project Planner/ContentView.swift`

Every tab condition must ask the same helper, so the bar, the page switch and the tab-order validator cannot disagree:

| Lines | Today | After |
|---|---|---|
| 93–106 `tabViewIdentity` | `hasAdminAccess()` for tag 4, `!isOperativeMode()` for tag 6, the functions above | `canViewManagers()` for 4, `canViewHelp()` for 6 |
| 676–about 755 `mainTabContent` | case 4 `hasAdminAccess()`, case 6 `!isOperativeMode()` | case 4 `canViewManagers()`, case 6 `canViewHelp()` |
| 1005–1017 `isValidTabTag` | case 4 `hasAdminAccess()`, case 6 `!isOperativeMode()` | `canViewManagers()`, `canViewHelp()` |
| 1120–1135 `defaultPrimaryTabItems` | Operatives: `!isOperativeMode() && canViewOperatives()` | `canViewOperatives()` |
| 1137–1162 `defaultSecondaryTabItems` | operative early-return; **Sub Contractors only inside `if canAccessWholesalers()`**; Help always appended for non-operatives | no early return; append Managers / Wholesalers / **Sub Contractors (its own `if`, not nested — Q4)** / Settings / Help each from its own check |

Other ways in that call the same `UserStore` functions and so follow automatically (check them):
`Navigation/MainMenuCatalog.swift` 184, 195, 286, 308; `Core/NotificationService.swift` 2036, 2038;
`Views/OperativesView.swift` 92; `Views/SubcontractorsView.swift` 81.
**Change by hand:** `Views/HomeQuickActionRegistry.swift` 273 —
`(userStore.canManageSubcontractors() || userStore.isHomeProfileLoading)` → `userStore.canManageSubcontractors()` (Q6; web did the same in `lib/home/quickActions.ts`).
`ProjectPlannerTests/StaffEmailIdentityTests.swift` 556–594 asserts `canViewOperatives` / `canAccessWholesalers`; re-run.

## 4. Fixtures

`ProjectPlannerTests/CrossPlatformContract.json` (synced) has `navigationPages`: 23 cases, each `{ name, user, options?, expected }`
(`user` is a users document as stored, or null). Add a test: for each case,
`CanonicalBusinessEngine.navigationPages(user, profileLoading: options.profileLoading ?? false)` equals `Set(expected)`.
Also run the tab-order code against `expected` (order is `RulebookNavigationPage.allCases`).

## 5. Who sees a different set of tabs on iPhone after the switch

1. **Managers with Sub Contractors on and Wholesalers off** GAIN the Sub Contractors tab (Q4). Today it is hidden because it is nested under Wholesalers.
2. **While the profile is loading**, the Sub Contractors Home tile no longer shows for a moment (Q6). The tab was already hidden while loading (nested under Wholesalers).
3. **Nobody loses a tab** once the profile has loaded. People with no level flag and the Operatives toggle on keep Operatives (Q1: the iPhone's behaviour is the rule; web gained it).
4. **An organisation's creator passed as `organizationSuperAdmin: true` with no admin flag stored** may GAIN Operatives and Wholesalers (the rule gives the Super Admin both). A gain, not a loss.
5. [Likely] no one else changes: Managers (`isRosterAdmin` vs `permissionLevelOf`), Wholesalers (raw vs effective manager/admin flags) and Help agree for every fixture; only a document with flags stored as text ("yes", 1) could have differed, and the rule now reads those the same way as every other rule.

## Owner decisions (8 Dec 2026)

Q1 Operatives follows `canManageOperatives` (no feature drops off). Q2 Managers admins only. Q3 Wholesalers super admin, else staff with the toggle in effect. Q4 Sub Contractors on its own, not under Wholesalers. Q5 Help everyone but operatives. Q6 Sub Contractors waits for the profile.

## Done when

- [ ] Synced to 1.119.0 (`scripts/sync-rulebook-from-web.sh`), `RulebookParityTests` green
- [ ] Wrapper added, fixture test green
- [ ] Every row in sections 2 and 3 calls the wrapper; no `isOperativeMode()` / `hasAdminAccess()` left in a tab condition
- [ ] Role preview presets (admin, manager, operative) show the same tabs as web's menu for the same person
