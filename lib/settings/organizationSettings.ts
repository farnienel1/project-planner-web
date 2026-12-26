import { doc, getDoc, getDocFromServer, runTransaction } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { serverTimestamp } from 'firebase/firestore'
import { companyDetailsValidationError, documentWriteFields, payePaydayWriteFields, settingsWithMyChanges, weekdayPaidHours, writeMetadataFields } from '@/lib/canonical'
import { savePartialDocument } from '@/lib/firebase/partialWrite'
import { syncedTimesheetSubmission } from '@/lib/settings/timesheetSubmissionDraft'
import { type NotificationPreferences } from '@/lib/settings/notificationPreferences'
import { dayKey } from '@/lib/ios-parity/londonTime'
import {
  annualLeaveDefaultsWriteFields,
  companyDetailsWriteFields,
  enabledScheduleLocations,
  organizationCurrencyWriteFields,
  organizationTimeZone,
  parseCompanyDetails,
  payrollTimePolicyApplyNowWriteFields,
  payrollTimePolicyCancelScheduleWriteFields,
  payrollTimePolicyForDayFromState,
  payrollTimePolicySaveConflict,
  payrollTimePolicyScheduleWriteFields,
  payrollTimePolicyTimeline,
  parsePayrollTimePolicyState,
  type PayrollTimePolicyState,
  paymentRunHistoryAfterChange,
  scheduleOptionsWriteFields,
  type CompanyDetailsInput,
  type PayrollTimePolicyScheduledChange,
} from '@/lib/canonical'
import { type DocumentData } from 'firebase/firestore'
import {
  DEFAULT_ANNUAL_LEAVE,
  DEFAULT_INVOICING,
  DEFAULT_MY_SCHEDULE,
  DEFAULT_PAYROLL_POLICY,
  DEFAULT_PAYMENT_RUN_DATE_RANGES,
  DEFAULT_WARNING_DETECTION,
  clampClashLookaheadDays,
  copyWarningDetection,
  coalesceOrganizationName,
  displayOrganizationName,
  excludedUnbookedUserIds,
  invoicingToFirestore,
  myScheduleOptionsToFirestore,
  organizationNameToFirestore,
  organizationNameWriteFields,
  parseAnnualLeaveDefaults,
  parseInvoicing,
  materialCutOffToFirestore,
  resolveMaterialCutOffClock,
  parseMyScheduleOptions,
  parseOrganizationName,
  parsePayrollPolicy,
  parseWarningDetection,
  payrollPolicyToFirestore,
  resolveWarningDetectionRaw,
  validateInvoicingSettings,
  warningDetectionEquals,
  warningDetectionFirestoreFields,
  warningDetectionLooksLikeFactoryDefault,
  warningDetectionToFirestore,
  type MyScheduleOptions,
  type OrgAnnualLeaveDefaults,
  type OrgInvoicingSettings,
  type MaterialCutOffSettings,
  type OrgPayrollTimePolicy,
  type OrgWarningDetectionSettings,
  type PaymentRunDateRange,
  type TimesheetSubmissionSettings,
  type WeekendPayrollSettings,
} from '@/lib/canonical/organizationSettings'

export type {
  MaterialCutOffSettings,
  MyScheduleOptions,
  OrgAnnualLeaveDefaults,
  OrgInvoicingSettings,
  OrgPayrollTimePolicy,
  OrgWarningDetectionSettings,
  PaymentRunDateRange,
  TimesheetSubmissionSettings,
  WeekendPayrollSettings,
}

export {
  DEFAULT_ANNUAL_LEAVE,
  DEFAULT_INVOICING,
  DEFAULT_MY_SCHEDULE,
  DEFAULT_PAYROLL_POLICY,
  DEFAULT_PAYMENT_RUN_DATE_RANGES,
  DEFAULT_WARNING_DETECTION,
  clampClashLookaheadDays,
  copyWarningDetection,
  excludedUnbookedUserIds,
  coalesceOrganizationName,
  displayOrganizationName,
  invoicingToFirestore,
  myScheduleOptionsToFirestore,
  organizationNameToFirestore,
  organizationNameWriteFields,
  parseAnnualLeaveDefaults,
  parseInvoicing,
  parseMyScheduleOptions,
  parseOrganizationName,
  parsePayrollPolicy,
  parseWarningDetection,
  payrollPolicyToFirestore,
  resolveWarningDetectionRaw,
  warningDetectionEquals,
  warningDetectionFirestoreFields,
  warningDetectionLooksLikeFactoryDefault,
  warningDetectionToFirestore,
}

export type OrganizationDetails = {
  id: string
  name: string
  countryCode?: string
  currency?: string
  currencyCode?: string
  bankHolidayRegionId?: string
  documentAbbreviation?: string
  officeAddressLine1?: string
  officeAddressLine2?: string
  officeCity?: string
  officeCounty?: string
  officePostcode?: string
  creatorUserId?: string
  companyLogoURL?: string
  officeAddress?: {
    addressLine1?: string
    addressLine2?: string
    town?: string
    county?: string
    postcode?: string
  }
  /**
   * Working hours in effect today (organisation zone). A scheduled change whose day has arrived is
   * already promoted here (`payrollTimePolicyTimeline`), so "today" screens read this directly.
   */
  payrollTimePolicy: OrgPayrollTimePolicy
  payrollTimePolicyPrior?: OrgPayrollTimePolicy | null
  payrollTimePolicyEffectiveFrom?: string | null
  /** A future working-hours change still pending (`{ policy, effectiveFrom }`). */
  payrollTimePolicyScheduled?: PayrollTimePolicyScheduledChange | null
  /**
   * Rulebook 1.19.0: the whole working-hours state promoted to today (`payrollTimePolicyTimeline`: history, prior,
   * current and the pending change). Every screen that prices or labels a day other than today passes this on, so each
   * day uses the rules in effect on it (`payrollTimePolicyForDayFromState`).
   */
  payrollTimePolicyState: PayrollTimePolicyState
  annualLeaveDefaults: OrgAnnualLeaveDefaults
  warningDetection: OrgWarningDetectionSettings
  invoicing: OrgInvoicingSettings
  myScheduleOptions: MyScheduleOptions
  /** Company-wide material cut-off. Organisation map is the only clock. */
  materialCutOff: MaterialCutOffSettings
}

/**
 * Working hours in effect on `day` (canonical `effectivePayrollTimePolicy`): a scheduled change from
 * its day on, the prior rules before `effectiveFrom`, otherwise the current rules.
 */
export function orgPayrollPolicyForDay(
  day: Date,
  current: OrgPayrollTimePolicy,
  prior?: OrgPayrollTimePolicy | null,
  effectiveFrom?: string | null,
  timeZone?: string,
  scheduled?: PayrollTimePolicyScheduledChange | null,
  /** 1.19.0: the full state (history first). When given, the loose fields above are not used. */
  state?: PayrollTimePolicyState | null
): OrgPayrollTimePolicy {
  return payrollTimePolicyForDayFromState(
    state ?? { current, prior: prior ?? null, effectiveFrom: effectiveFrom ?? null, scheduled: scheduled ?? null },
    dayKey(day, timeZone)
  )
}

export function asSettingsRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/** Today's organisation-zone day key for an organisation document. */
export function organizationTodayKey(data: Record<string, unknown> | null | undefined, now: Date = new Date()): string {
  const country = typeof data?.countryCode === 'string' ? data.countryCode : null
  return dayKey(now, organizationTimeZone(country))
}

/**
 * Parse an `organizations/{orgId}` document (from `getDoc` or the live `useOrganizationDocument`
 * listener). Pure — every settings screen reads through this so the live and one-off paths match.
 */
export function organizationDetailsFromData(
  id: string,
  data: Record<string, unknown>,
  now: Date = new Date()
): OrganizationDetails {
  const settings = asSettingsRecord(data.settings) ?? {}
  const warningRaw = resolveWarningDetectionRaw(data.warningDetection, settings.warningDetection)
  const company = parseCompanyDetails(data)
  const timeZone = organizationTimeZone(company.countryCode)
  const payroll = payrollTimePolicyTimeline(
    parsePayrollTimePolicyState(data, timeZone),
    dayKey(now, timeZone),
    timeZone
  )
  return {
    id,
    name: parseOrganizationName(data),
    countryCode: data.countryCode as string | undefined,
    currency: (data.currencyCode as string | undefined) || (data.currency as string | undefined),
    currencyCode: (data.currencyCode as string | undefined) || (settings.currencyCode as string | undefined),
    bankHolidayRegionId: company.bankHolidayRegionId,
    documentAbbreviation: company.documentAbbreviation || undefined,
    officeAddressLine1: company.officeAddressLine1 || undefined,
    officeAddressLine2: company.officeAddressLine2 || undefined,
    officeCity: company.officeCity || undefined,
    officeCounty: company.officeCounty || undefined,
    officePostcode: company.officePostcode || undefined,
    creatorUserId: data.creatorUserId as string | undefined,
    companyLogoURL: company.companyLogoURL || undefined,
    officeAddress: data.officeAddress as OrganizationDetails['officeAddress'],
    payrollTimePolicy: payroll.current,
    payrollTimePolicyPrior: payroll.prior,
    payrollTimePolicyEffectiveFrom: payroll.effectiveFrom,
    payrollTimePolicyScheduled: payroll.scheduled,
    payrollTimePolicyState: payroll,
    annualLeaveDefaults: parseAnnualLeaveDefaults(data.annualLeaveDefaults as Record<string, unknown> | undefined),
    warningDetection: parseWarningDetection(warningRaw),
    invoicing: parseInvoicing(data.invoicing as Record<string, unknown> | undefined),
    myScheduleOptions: parseMyScheduleOptions(settings),
    // The one cut-off clock (`resolveMaterialCutOffClock`): the older `settings.notificationPreferences` is not it.
    materialCutOff: resolveMaterialCutOffClock({ organizationSettings: settings }),
  }
}

export async function loadOrganizationDetails(
  organizationId: string,
  options?: { fromServer?: boolean; allowCacheFallback?: boolean }
): Promise<OrganizationDetails | null> {
  const ref = doc(db, 'organizations', organizationId)
  const snap = options?.fromServer
    ? options.allowCacheFallback === false
      ? await getDocFromServer(ref)
      : await getDocFromServer(ref).catch(() => getDoc(ref))
    : await getDoc(ref)
  if (!snap.exists()) return null
  return organizationDetailsFromData(snap.id, snap.data())
}

function settingsWriteMetadata(userId?: string): Record<string, unknown> {
  return { ...(writeMetadataFields(userId, 'web') ?? {}), updatedAt: serverTimestamp() }
}

function storedAt(data: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => asSettingsRecord(value)?.[key], data)
}

/**
 * One settings page's save (point 44). `build` gets the organisation as it is stored now, in the transaction that writes,
 * and gives the page's fields (dotted keys; null takes one off); only those that differ from what is stored are written.
 */
async function saveOrganizationFields(
  organizationId: string,
  userId: string | undefined,
  build: (data: DocumentData) => Record<string, unknown>
): Promise<void> {
  await savePartialDocument(
    doc(db, 'organizations', organizationId),
    {},
    (stored) => {
      const data = stored ?? {}
      const next = build(data)
      return documentWriteFields(Object.fromEntries(Object.keys(next).map((key) => [key, storedAt(data, key)])), next)
    },
    { userId, missing: 'refuse', atomic: true }
  )
}

/**
 * Organisation `settings.materialCutOff` only — never copied into `users/{uid}.notificationPreferences`.
 * `opened`, here and below: the settings the page showed before anything was changed on it. Each returns what now stands.
 */
export async function saveMaterialCutOffSettings(
  organizationId: string,
  prefs: NotificationPreferences,
  userId?: string,
  opened?: NotificationPreferences | null
): Promise<NotificationPreferences> {
  let saved = prefs
  await saveOrganizationFields(organizationId, userId, (data) => {
    saved = settingsWithMyChanges({ opened, stored: organizationDetailsFromData(organizationId, data).materialCutOff, draft: prefs })
    return { 'settings.materialCutOff': materialCutOffToFirestore(saved) }
  })
  return saved
}

/**
 * Rulebook 1.19.0: every working-hours write runs in a transaction. The organisation document is read inside it, the
 * save is refused when the working hours changed since `baseOrgDoc` (the document the screen showed —
 * `payrollTimePolicySaveConflict`, `PAYROLL_POLICY_STALE_SAVE_MESSAGE`), and the canonical write fields are computed
 * from the fresh document, so two admins can never silently replace or cancel each other's change.
 */
async function writePayrollPolicyFields(
  organizationId: string,
  baseOrgDoc: Record<string, unknown> | null | undefined,
  userId: string | undefined,
  build: (data: DocumentData, todayKey: string, timeZone: string) => Record<string, unknown> | null
): Promise<void> {
  const ref = doc(db, 'organizations', organizationId)
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref)
    if (!snap.exists()) throw new Error('Organisation not found.')
    const data = snap.data()
    const timeZone = organizationTimeZone(typeof data.countryCode === 'string' ? data.countryCode : null)
    if (baseOrgDoc) {
      const conflict = payrollTimePolicySaveConflict(baseOrgDoc, data, timeZone)
      if (conflict) throw new Error(conflict)
    }
    const fields = build(data, dayKey(new Date(), timeZone), timeZone)
    if (!fields) throw new Error('Choose a date after today for the scheduled change.')
    transaction.update(ref, { ...fields, ...settingsWriteMetadata(userId) })
  })
}

/**
 * "Apply from today" (`payrollTimePolicyApplyNowWriteFields`): reads the stored document first so prior rules, the
 * history and a pending iOS-scheduled change are kept; a future scheduled change is not cancelled.
 */
export async function savePayrollPolicy(
  organizationId: string,
  policy: OrgPayrollTimePolicy,
  userId?: string,
  baseOrgDoc?: Record<string, unknown> | null
): Promise<void> {
  await writePayrollPolicyFields(organizationId, baseOrgDoc, userId, (data, todayKey, timeZone) =>
    payrollTimePolicyApplyNowWriteFields({ orgDoc: data, policy, todayKey, timeZone })
  )
}

/** "Schedule from a date" (`payrollTimePolicyScheduleWriteFields`). `effectiveFrom` is an org-zone day key. */
export async function schedulePayrollPolicyChange(
  organizationId: string,
  policy: OrgPayrollTimePolicy,
  effectiveFrom: string,
  userId?: string,
  baseOrgDoc?: Record<string, unknown> | null
): Promise<void> {
  await writePayrollPolicyFields(organizationId, baseOrgDoc, userId, (data, todayKey, timeZone) =>
    payrollTimePolicyScheduleWriteFields({ orgDoc: data, policy, effectiveFrom, todayKey, timeZone })
  )
}

/** Cancel the pending change (`payrollTimePolicyCancelScheduleWriteFields`); history is never removed. */
export async function cancelScheduledPayrollPolicyChange(
  organizationId: string,
  userId?: string,
  baseOrgDoc?: Record<string, unknown> | null
): Promise<void> {
  await writePayrollPolicyFields(organizationId, baseOrgDoc, userId, (data, todayKey, timeZone) =>
    payrollTimePolicyCancelScheduleWriteFields({ orgDoc: data, todayKey, timeZone })
  )
}

/**
 * Annual leave defaults and the bank-holiday region in one update (rulebook §4.4 `annualLeaveDefaultsWriteFields`),
 * so a failure cannot leave one saved without the other. Country stays the company country, so a Scotland or England & Wales
 * choice does not change the time zone.
 */
export async function saveAnnualLeaveSettings(
  organizationId: string,
  defaults: OrgAnnualLeaveDefaults,
  bankHolidayRegionId: string,
  userId?: string,
  opened?: { defaults: OrgAnnualLeaveDefaults; bankHolidayRegionId: string } | null
): Promise<void> {
  await saveOrganizationFields(organizationId, userId, (data) => {
    const stored = parseAnnualLeaveDefaults(data.annualLeaveDefaults as Record<string, unknown> | undefined)
    const region = opened?.bankHolidayRegionId === bankHolidayRegionId ? null : bankHolidayRegionId
    const write = annualLeaveDefaultsWriteFields(settingsWithMyChanges({ opened: opened?.defaults, stored, draft: defaults }), region)
    if (!write.ok) throw new Error(write.message)
    return write.set
  })
}

/**
 * Company details (`companyDetailsWriteFields`) plus the currency (`organizationCurrencyWriteFields`)
 * as one partial update. Blank optional fields and the legacy nested `officeAddress` map are deleted.
 */
export async function saveCompanyDetails(
  organizationId: string,
  input: CompanyDetailsInput,
  currencyCode: string | null,
  userId?: string,
  opened?: { details: CompanyDetailsInput; currencyCode: string | null } | null
): Promise<void> {
  await saveOrganizationFields(organizationId, userId, (data) => {
    const details = opened ? companyDetailsWithMyChanges(opened.details, data, input) : input
    const error = companyDetailsValidationError(details)
    if (error) throw new Error(error)
    const { set, remove } = companyDetailsWriteFields(details)
    const hasCurrency = Boolean(data.currencyCode || data.currency || asSettingsRecord(data.settings)?.currencyCode)
    const currencyStays = !currencyCode || (hasCurrency && currencyCode === opened?.currencyCode)
    return {
      ...Object.fromEntries(remove.map((field) => [field, null])),
      ...set,
      ...(currencyStays ? {} : organizationCurrencyWriteFields(currencyCode)),
    }
  })
}

const COMPANY_ADDRESS_FIELDS = ['officeAddressLine1', 'officeAddressLine2', 'officeCity', 'officeCounty', 'officePostcode'] as const

/** What this page changed over the company as stored now. The country and its bank-holiday region are one answer. */
function companyDetailsWithMyChanges(opened: CompanyDetailsInput, data: DocumentData, draft: CompanyDetailsInput): CompanyDetailsInput {
  const now = parseCompanyDetails(data)
  const fields = (from: CompanyDetailsInput) => ({
    name: from.name,
    hasOfficeAddress: from.hasOfficeAddress,
    documentAbbreviation: from.documentAbbreviation ?? '',
    ...Object.fromEntries(COMPANY_ADDRESS_FIELDS.map((field) => [field, from[field] ?? ''])),
  })
  const [before, mine] = [fields(opened), fields(draft)] as [Record<string, unknown>, Record<string, unknown>]
  const addressChanged = ['hasOfficeAddress', ...COMPANY_ADDRESS_FIELDS].some((field) => before[field] !== mine[field])
  const placeChanged = opened.countryCode !== draft.countryCode || opened.bankHolidayRegionId !== draft.bankHolidayRegionId
  return {
    ...draft,
    ...settingsWithMyChanges({ opened: fields(opened), stored: fields(now), draft: fields(draft) }),
    // An address edited here is there also when somebody else has just taken the address off.
    ...(now.name ? {} : { name: draft.name }),
    ...(addressChanged ? { hasOfficeAddress: draft.hasOfficeAddress } : {}),
    ...(placeChanged ? {} : { countryCode: now.countryCode, bankHolidayRegionId: undefined, previous: null }),
    ...(addressChanged || placeChanged ? {} : { defaultLatitude: null, defaultLongitude: null }),
  }
}

/**
 * Warning detection from a live `organizations/{orgId}` document (top-level `warningDetection`, with
 * `settings.warningDetection` filling a missing excluded list). The same parse `loadOrganizationDetails` uses.
 */
export function warningDetectionFromOrganizationData(
  data: Record<string, unknown> | null | undefined
): OrgWarningDetectionSettings {
  const settings = asSettingsRecord(data?.settings) ?? {}
  return parseWarningDetection(resolveWarningDetectionRaw(data?.warningDetection, settings.warningDetection))
}

/**
 * Saves only the warning detection keys, as dotted fields, with `updatedBy` / `updatedFrom` / `updatedAt`.
 * Firebase is the only source: no browser copy is written back over a server value.
 */
export async function saveWarningDetection(
  organizationId: string,
  settings: OrgWarningDetectionSettings,
  updatedByUserId?: string,
  opened?: OrgWarningDetectionSettings | null
): Promise<OrgWarningDetectionSettings> {
  let saved = settings
  await saveOrganizationFields(organizationId, updatedByUserId, (data) => {
    const stored = warningDetectionFromOrganizationData(data)
    saved = settingsWithMyChanges({ opened, stored, draft: settings, sets: ['excludedUserIdsFromUnbookedWarnings'] })
    return warningDetectionFirestoreFields(saved)
  })
  return saved
}

export async function saveInvoicingSettings(
  organizationId: string,
  settings: OrgInvoicingSettings,
  userId?: string,
  /** Rulebook 1.32.0 §4.5: the PAYE payday picked on the same screen, saved by the same Save (null: unchanged). */
  payePayday?: number | null,
  opened?: OrgInvoicingSettings | null
): Promise<OrgInvoicingSettings> {
  let saved = settings
  await saveOrganizationFields(organizationId, userId, (data) => {
    const previous = parseInvoicing(asSettingsRecord(data.invoicing) ?? {})
    const stored = { ...previous, timesheetSubmission: syncedTimesheetSubmission(previous) }
    const merged = settingsWithMyChanges({ opened, stored, draft: settings })
    const recordedAtDayKey = organizationTodayKey(data)
    const paymentRunHistory = paymentRunHistoryAfterChange({
      previous: {
        paymentRunMode: previous.paymentRunMode,
        ranges: previous.paymentRunDateRanges,
        recurringRunStartDay: previous.recurringRunStartDay,
        recurringRunEndDay: previous.recurringRunEndDay,
      },
      next: {
        paymentRunMode: merged.paymentRunMode,
        ranges: merged.paymentRunDateRanges,
        recurringRunStartDay: merged.recurringRunStartDay,
        recurringRunEndDay: merged.recurringRunEndDay,
      },
      // Rulebook 1.10.0 (M7): history grows from the stored copy, never the screen's draft, so a run recorded on another
      // device since the screen opened is kept.
      existingHistory: previous.paymentRunHistory ?? [],
      recordedAtDayKey,
    })
    saved = { ...merged, timesheetSubmission: syncedTimesheetSubmission(merged), paymentRunHistory }
    // Two people's dates together may no longer be a run that can be paid.
    const error = opened ? validateInvoicingSettings(saved) : null
    if (error) throw new Error(error)
    // Dotted keys: invoicing fields this screen does not own are left as stored.
    const fields = Object.fromEntries(Object.entries(invoicingToFirestore(saved)).map(([key, value]) => [`invoicing.${key}`, value]))
    // Rulebook 1.32.0 §4.5: `payePaydayWriteFields` from the stored copy (append-only history), one partial update.
    const payday = payePayday == null ? null : payePaydayWriteFields(data, payePayday, recordedAtDayKey)
    return { ...fields, ...(payday ?? {}) }
  })
  return saved
}

/** The list as this page has it, with what somebody else added or took off meanwhile (`scheduleOptionsWriteFields`). */
export async function saveMyScheduleOptions(
  organizationId: string,
  options: MyScheduleOptions,
  userId?: string,
  opened?: MyScheduleOptions | null
): Promise<MyScheduleOptions> {
  let saved = options
  await saveOrganizationFields(organizationId, userId, (data) => {
    const stored = parseMyScheduleOptions(asSettingsRecord(data.settings) ?? {})
    saved = scheduleOptionsWriteFields(settingsWithMyChanges({ opened, stored, draft: options, sets: ['customItems'] }))
    return { 'settings.myScheduleOptions': myScheduleOptionsToFirestore(saved) }
  })
  return saved
}

export function capitalizeDay(day: string): string {
  if (!day) return day
  return day.charAt(0).toUpperCase() + day.slice(1)
}

export const WEEKDAY_OPTIONS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const

export function formatPayrollSubtitle(policy: OrgPayrollTimePolicy): string {
  return `${policy.standardDayStart}–${policy.standardDayEnd} · ${weekdayPaidHours(policy)}h · weekday OT ${policy.weekdayOutsideStandardMultiplier}x`
}

export function formatAnnualLeaveSubtitle(defaults: OrgAnnualLeaveDefaults, months: string[]): string {
  const start = months[defaults.startMonth - 1] ?? 'Jan'
  const end = months[defaults.endMonth - 1] ?? 'Dec'
  return `${defaults.daysPerYear} days · ${start}→${end} · ${defaults.carriesOver ? 'carry over' : 'no carry over'}`
}

export function formatScheduleOptionsSubtitle(options: MyScheduleOptions): string {
  const count =
    Number(options.showOffice) + Number(options.showWorkingFromHome) + Number(options.showSiteSurvey) + options.customItems.length
  return `${count} location option${count === 1 ? '' : 's'} in My Schedule`
}

export type ScheduleLocationPick = {
  id: string
  title: string
  locationType: import('@/lib/scheduling/managerSiteBookingUtils').ManagerLocationType
  customLocationName?: string
}

/** Other locations in Book labour / My Schedule (canonical `enabledScheduleLocations`, honours `customItemEnabled`). */
export function enabledScheduleLocationPicks(options: MyScheduleOptions): ScheduleLocationPick[] {
  return enabledScheduleLocations(options).map((row) => ({ ...row }))
}

/** One-off Other location for this booking only. Not written into organisation defaults. */
export function oneOffCustomLocationPick(name: string): ScheduleLocationPick | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  return {
    id: `custom:${trimmed}`,
    title: trimmed,
    locationType: 'custom',
    customLocationName: trimmed,
  }
}

export function formatInvoicingSubtitle(invoicing: OrgInvoicingSettings): string {
  if (invoicing.paymentRunMode === 'recurring_timeframe') {
    return `Recurring: ${capitalizeDay(invoicing.recurringRunStartDay)}–${capitalizeDay(invoicing.recurringRunEndDay)}`
  }
  const count = invoicing.paymentRunDateRanges.length
  if (count === 0) return 'Payment runs & timesheet periods'
  return `${count} custom payment run period${count === 1 ? '' : 's'}`
}
