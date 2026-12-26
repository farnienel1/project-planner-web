/**
 * Forced app update (rulebook §18, 1.12.0). `platformConfig/app` holds the oldest build each platform may run:
 *
 *   platformConfig/app { minimumIosBuild: number, minimumWebVersion?: string, minimumAndroidBuild?: number }
 *
 * Anyone may read it (the security rules allow it signed out, so the gate runs before sign-in); only the platform
 * owner writes it. An app reads that one document and calls `appUpdateRequired` with its own running build; when it is
 * true the app shows only the update screen. A missing document, a missing field or a value that is not a number (iOS,
 * Android) / not a dotted version (web) never blocks anyone. 1.129.0: Android (`minimumAndroidBuild`, its `versionCode`)
 * is compared exactly as iOS.
 */

export const PLATFORM_CONFIG_APP_PATH = 'platformConfig/app'

/** The words of the update screen, the same on the iPhone and Android (P148). The store button's words are each phone's own. */
export const APP_UPDATE_REQUIRED_TITLE = 'Update required'
export const APP_UPDATE_REQUIRED_MESSAGE = 'This version of Project Planner is no longer supported. Update the app to keep using it.'

export type AppUpdatePlatform = 'ios' | 'web' | 'android'

export type AppUpdateConfig = {
  /** iOS `CFBundleVersion` (a whole number). Builds below it must update. */
  minimumIosBuild?: unknown
  /** Web release version, dotted numbers (e.g. "1.12.0"). Versions below it must reload. */
  minimumWebVersion?: unknown
  /** Android `versionCode` (a whole number). Builds below it must update (1.129.0). */
  minimumAndroidBuild?: unknown
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(value)) return Number(value)
  return null
}

function versionParts(value: unknown): number[] | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return [value]
  if (typeof value !== 'string') return null
  const raw = value.trim().replace(/^v/i, '')
  if (!/^\d+(\.\d+)*$/.test(raw)) return null
  return raw.split('.').map(Number)
}

/** -1 when `a` is older than `b`, 0 when equal, 1 when newer (missing parts count as 0). */
export function compareAppVersions(a: number[], b: number[]): number {
  const length = Math.max(a.length, b.length)
  for (let i = 0; i < length; i += 1) {
    const left = a[i] ?? 0
    const right = b[i] ?? 0
    if (left !== right) return left < right ? -1 : 1
  }
  return 0
}

/**
 * True when the running build is older than the minimum `platformConfig/app` sets for its platform. iOS compares
 * `runningBuild` (its build number) with `minimumIosBuild`; Android (1.129.0) its `versionCode` with
 * `minimumAndroidBuild`, the same way; web compares `runningBuild` (its version) with
 * `minimumWebVersion`. Missing config, a missing or non-number minimum, an unreadable running build, or another
 * platform → false (never blocks).
 */
export function appUpdateRequired(
  running: { platform?: unknown; runningBuild?: unknown } | null | undefined,
  config: AppUpdateConfig | Record<string, unknown> | null | undefined
): boolean {
  if (!config || typeof config !== 'object') return false
  const platform = String(running?.platform ?? '').trim().toLowerCase()
  if (platform === 'ios') {
    const minimum = finiteNumber((config as AppUpdateConfig).minimumIosBuild)
    const build = finiteNumber(running?.runningBuild)
    return minimum != null && build != null && build < minimum
  }
  if (platform === 'android') {
    const minimum = finiteNumber((config as AppUpdateConfig).minimumAndroidBuild)
    const build = finiteNumber(running?.runningBuild)
    return minimum != null && build != null && build < minimum
  }
  if (platform === 'web') {
    const minimum = versionParts((config as AppUpdateConfig).minimumWebVersion)
    const version = versionParts(running?.runningBuild)
    return minimum != null && version != null && compareAppVersions(version, minimum) < 0
  }
  return false
}

// MARK: - Security switches (rulebook §18, 1.26.0)

/**
 * The two security switches on `platformConfig/app` (rulebook §8, §16, §17, §18). Both are read by the security
 * rules (`enforcedReadsOn(orgId)`, `privatePayOn(orgId)`) and, from 1.26.0, by the apps, which plan their reads and
 * pay writes from the same value so they work with the switch on or off:
 *   - `enforcedReads`: the §17 job and booking read scoping (managers without a job toggle read only their jobs and
 *     those jobs' bookings; operatives only their own bookings and their jobs by id);
 *   - `privatePay`: rate history, the `operativeProfiles` mirror and timesheets are read only by pay viewers
 *     (`canViewPersonPay`), and no pay value is written onto `users`, `operatives` or `managers`.
 * Each is on for every organisation when its field is `true`, or for one organisation when that organisation's id
 * is in its list (`enforcedReadsOrganizationIds`, `privatePayOrganizationIds`), so the platform owner can switch one
 * company on first. Ids compare exactly as stored (the rules' `in` is exact). Written by the platform owner only.
 */
export type SecuritySwitch = 'enforcedReads' | 'privatePay'

export const SECURITY_SWITCHES: ReadonlyArray<SecuritySwitch> = ['enforcedReads', 'privatePay']

/** The per-organisation list field of each switch on `platformConfig/app`. */
export const SECURITY_SWITCH_ORGANIZATION_FIELDS: Readonly<Record<SecuritySwitch, string>> = {
  enforcedReads: 'enforcedReadsOrganizationIds',
  privatePay: 'privatePayOrganizationIds',
}

/**
 * Whether `name` is on for `organizationId` under the `platformConfig/app` document as read (`config`). Missing
 * config, a missing field, a value that is not exactly `true`, or an id not in the list → off. The same test as the
 * rules, so an app never plans reads the rules would refuse.
 */
export function securitySwitchOn(
  config: Record<string, unknown> | null | undefined,
  organizationId: string | null | undefined,
  name: SecuritySwitch
): boolean {
  return platformSwitchOn(config, organizationId, name, SECURITY_SWITCH_ORGANIZATION_FIELDS[name])
}

/**
 * One `platformConfig/app` switch: on for every organisation when `field` is exactly `true`, or for one organisation
 * when its id (exactly as stored) is in the list `organizationIdsField`. Missing config, a missing field or anything
 * else → off. Shared by the security switches and the feature switches (`ghostAccounts`).
 */
function platformSwitchOn(
  config: Record<string, unknown> | null | undefined,
  organizationId: string | null | undefined,
  field: string,
  organizationIdsField: string
): boolean {
  if (!config || typeof config !== 'object') return false
  if (config[field] === true) return true
  const id = typeof organizationId === 'string' ? organizationId : ''
  if (!id) return false
  const list = config[organizationIdsField]
  return Array.isArray(list) && list.some((entry) => entry === id)
}

/** Both switches for one organisation (`securitySwitchOn`). */
export function securitySwitches(
  config: Record<string, unknown> | null | undefined,
  organizationId: string | null | undefined
): Record<SecuritySwitch, boolean> {
  return {
    enforcedReads: securitySwitchOn(config, organizationId, 'enforcedReads'),
    privatePay: securitySwitchOn(config, organizationId, 'privatePay'),
  }
}

// MARK: - Ghost accounts switch (rulebook §11, §18, 1.34.0; owner decision 7 Nov "1b")

/**
 * The `platformConfig/app` field that shows the Ghost account toggle on Add user / Add new operative, and its
 * per-organisation list. Owner decision 7 Nov ("1b"): the toggle stays hidden on both apps until the iPhone 1.34
 * update is out and `minimumIosBuild` is raised; the platform owner then sets `ghostAccounts` true (or lists one
 * organisation first). It is a screen switch only: the security rules do not read it, and it never hides, blocks or
 * changes an existing ghost (from the conversion script or created while it was on) — they display, book and work
 * the same whatever it says. Only the create toggle follows it.
 */
export const GHOST_ACCOUNTS_SWITCH_FIELD = 'ghostAccounts'
export const GHOST_ACCOUNTS_ORGANIZATION_IDS_FIELD = 'ghostAccountsOrganizationIds'

/**
 * Whether ghost accounts may be created in `organizationId` under `platformConfig/app` as read (`config`):
 * `ghostAccounts` exactly `true`, or the organisation's id in `ghostAccountsOrganizationIds`. Missing config, a missing
 * field, anything but `true`, or an id not in the list → off (the toggle stays hidden).
 */
export function ghostAccountsEnabled(
  config: Record<string, unknown> | null | undefined,
  organizationId: string | null | undefined
): boolean {
  return platformSwitchOn(config, organizationId, GHOST_ACCOUNTS_SWITCH_FIELD, GHOST_ACCOUNTS_ORGANIZATION_IDS_FIELD)
}

// MARK: - Data check panel switch (rulebook §27, §18, 1.38.0; owner change 11 Nov)

/**
 * The `platformConfig/app` field that shows the Data check panel in Settings → Data health, and its per-organisation
 * list. Owner change 11 Nov: the data check (§27) runs silently on every device — the read-only comparison and the
 * self-heal never stop — but nothing about it is shown in the launch build; its results stay in the device log. The
 * platform owner may show the admin panel by setting `dataCheckPanel` true (or listing one organisation). A screen
 * switch only: the security rules do not read it, and it never turns the check itself on or off.
 */
export const DATA_CHECK_PANEL_SWITCH_FIELD = 'dataCheckPanel'
export const DATA_CHECK_PANEL_ORGANIZATION_IDS_FIELD = 'dataCheckPanelOrganizationIds'

/** `dataCheckPanel` exactly `true`, or the organisation's id in `dataCheckPanelOrganizationIds`; anything else → off. */
export function dataCheckPanelEnabled(
  config: Record<string, unknown> | null | undefined,
  organizationId: string | null | undefined
): boolean {
  return platformSwitchOn(config, organizationId, DATA_CHECK_PANEL_SWITCH_FIELD, DATA_CHECK_PANEL_ORGANIZATION_IDS_FIELD)
}

/** The Data check panel is shown only to an admin, and only while `dataCheckPanelEnabled`. */
export function dataCheckPanelVisible(input: { viewerIsAdmin: boolean; dataCheckPanelEnabled?: boolean | null }): boolean {
  return input.viewerIsAdmin === true && input.dataCheckPanelEnabled === true
}

// MARK: - Operatives read only their own annual leave (rulebook §9, §16, §18; 1.56.0, owner answers 17 Nov)

/**
 * The `platformConfig/app` switch for "operatives read only their own leave" (owner answers 17 Nov: Q2 operatives see
 * only their own leave; Q3 a new hidden switch, changed only by the platform owner; review of #356: it gates the app
 * narrowing too). On for every organisation when `operativeOwnLeave` is exactly `true`, or for one organisation when
 * its id (exactly as stored) is in `operativeOwnLeaveOrganizationIds`; missing → off. While on, both apps plan an
 * operative's own-leave queries (`leaveQueryPlan` with `operativeOwnLeave`), re-planning live when it changes, and the
 * Phase B security rules (a later release) refuse colleagues' leave to them. While off everyone reads every leave
 * record, as before 1.56.0. Rollback is data, never a deploy. Admins and managers read every leave record either way.
 */
export const OPERATIVE_OWN_LEAVE_SWITCH_FIELD = 'operativeOwnLeave'
export const OPERATIVE_OWN_LEAVE_ORGANIZATION_IDS_FIELD = 'operativeOwnLeaveOrganizationIds'

/** `operativeOwnLeave` exactly `true`, or the organisation's id in `operativeOwnLeaveOrganizationIds`; else off. */
export function operativeOwnLeaveEnabled(
  config: Record<string, unknown> | null | undefined,
  organizationId: string | null | undefined
): boolean {
  return platformSwitchOn(
    config,
    organizationId,
    OPERATIVE_OWN_LEAVE_SWITCH_FIELD,
    OPERATIVE_OWN_LEAVE_ORGANIZATION_IDS_FIELD
  )
}
