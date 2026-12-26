import {
  DEFAULT_ANNUAL_LEAVE,
  DEFAULT_INVOICING,
  DEFAULT_MY_SCHEDULE,
  DEFAULT_PAYMENT_RUN_DATE_RANGES,
  DEFAULT_WARNING_DETECTION,
  invoicingToFirestore,
  myScheduleOptionsToFirestore,
  payrollPolicyToFirestore,
  warningDetectionToFirestore,
  type MyScheduleOptions,
  type OrgAnnualLeaveDefaults,
  type OrgInvoicingSettings,
  type OrgPayrollTimePolicy,
  type OrgWarningDetectionSettings,
} from '@/lib/settings/organizationSettings'
import {
  DEFAULT_BANK_HOLIDAY_REGION_ID as CANONICAL_DEFAULT_BANK_HOLIDAY_REGION_ID,
  annualLeaveDaysPerYearCheck,
  bankHolidayCountries,
  bankHolidayCountryTitle,
  bankHolidayRegionLabel,
  defaultBankHolidayRegionForCountry,
  normalizeBankHolidayRegionId,
  paymentRunSettingsAfterModeChange,
  validatePayrollTimePolicy,
  withDerivedWeekdayPaidHours,
} from '@/lib/canonical'
import {
  CURRENCY_OPTIONS as CANONICAL_CURRENCY_OPTIONS,
  DEFAULT_MATERIAL_CUT_OFF,
  companyDetailsWriteFields,
  normalizeDocumentAbbreviation as canonicalDocumentAbbreviation,
  organizationCurrencyWriteFields,
} from '@/lib/canonical'
import type { NotificationPreferences } from '@/lib/settings/notificationPreferences'
import { newOrganizationPayrollPolicy, organizationTimeZone, payePaydayWriteFields } from '@/lib/canonical'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { COMPANY_LOGO_MAX_BYTES, uploadLimitError } from '@/lib/security/uploadLimits'

export type OrgOfficeAddress = {
  addressLine1: string
  addressLine2: string
  town: string
  county: string
  postcode: string
}

export type OrganisationIdentitySetup = {
  officeAddress: OrgOfficeAddress
  countryCode: string
  countryLabel: string
  currency: string
  /** Local file selected during setup — uploaded after org is created. */
  logoFile: File | null
  /** Set after upload completes. */
  companyLogoURL?: string
}

export type OrganisationFeaturesSetup = {
  payrollTimePolicy: OrgPayrollTimePolicy
  annualLeaveDefaults: OrgAnnualLeaveDefaults
  myScheduleOptions: MyScheduleOptions
  warningDetection: OrgWarningDetectionSettings
  notificationPreferences: NotificationPreferences
  invoicing: OrgInvoicingSettings
  /** Rulebook 1.29.0 §4.5: the optional PAYE payday (1–31) chosen in setup; null when not set. */
  payePayday?: number | null
}

export type OrgSetupSettings = {
  identity: OrganisationIdentitySetup
  features: OrganisationFeaturesSetup
}

/** The canonical organisation currencies (`lib/canonical/money.ts`, same list as iOS), with a picker label. */
export const CURRENCY_OPTIONS: ReadonlyArray<{ code: string; label: string }> = CANONICAL_CURRENCY_OPTIONS.map(
  (option) => ({ code: option.code, label: `${option.code} — ${option.title} (${option.symbol})` })
)

/** Company countries (the canonical bank-holiday country list), with a picker label. */
export const COUNTRY_OPTIONS: ReadonlyArray<{ code: string; label: string }> = bankHolidayCountries().map(
  (country) => ({ code: country.code, label: country.title })
)

export { bankHolidayRegionLabel, bankHolidayCountryTitle }

/** Must match storage.rules company logo write: sized(5 * 1024 * 1024). */
export const LOGO_MAX_BYTES = COMPANY_LOGO_MAX_BYTES

export function createEmptyOfficeAddress(): OrgOfficeAddress {
  return {
    addressLine1: '',
    addressLine2: '',
    town: '',
    county: '',
    postcode: '',
  }
}

export function createDefaultIdentitySetup(): OrganisationIdentitySetup {
  return {
    officeAddress: createEmptyOfficeAddress(),
    countryCode: 'GB',
    countryLabel: 'United Kingdom',
    currency: 'GBP',
    logoFile: null,
  }
}

export function createDefaultFeaturesSetup(): OrganisationFeaturesSetup {
  return {
    // Rulebook 1.49.0 §4.3 (owner answer 15 Nov, 1b): new organisations start with weekend "Counts as" on
    // "Same as Monday–Friday" (`newOrganizationPayrollPolicy`).
    payrollTimePolicy: newOrganizationPayrollPolicy(),
    annualLeaveDefaults: { ...DEFAULT_ANNUAL_LEAVE },
    myScheduleOptions: { ...DEFAULT_MY_SCHEDULE, customItemEnabled: {} },
    warningDetection: { ...DEFAULT_WARNING_DETECTION, excludedUserIdsFromUnbookedWarnings: [] },
    notificationPreferences: { ...DEFAULT_MATERIAL_CUT_OFF },
    invoicing: {
      ...DEFAULT_INVOICING,
      paymentRunDateRanges: DEFAULT_PAYMENT_RUN_DATE_RANGES.map((r) => ({ ...r })),
      paymentDates: [],
    },
  }
}

export function createDefaultOrgSetupSettings(): OrgSetupSettings {
  return {
    identity: createDefaultIdentitySetup(),
    features: createDefaultFeaturesSetup(),
  }
}

export const DEFAULT_BANK_HOLIDAY_REGION_ID = CANONICAL_DEFAULT_BANK_HOLIDAY_REGION_ID

/** iOS stores a 1–3 character document prefix (canonical `normalizeDocumentAbbreviation`). */
export function normalizeDocumentAbbreviation(value: string | null | undefined): string | undefined {
  return canonicalDocumentAbbreviation(value) || undefined
}

/**
 * A stored or picked region id (canonical `normalizeBankHolidayRegionId`; `GB-ENG` reads as `GB-ENG-WLS`).
 * A bare country code (setup's country picker) or nothing gives that country's default region.
 */
export function bankHolidayRegionIdFromSelection(selection: string | null | undefined): string {
  const raw = (selection || '').trim().toUpperCase()
  if (!raw || raw === 'GB' || raw === 'UK') return DEFAULT_BANK_HOLIDAY_REGION_ID
  return normalizeBankHolidayRegionId(raw) || defaultBankHolidayRegionForCountry(raw) || DEFAULT_BANK_HOLIDAY_REGION_ID
}

/**
 * A region menu's value, read from what is stored or written from what was picked: the listed region id
 * (`normalizeBankHolidayRegionId`; `GB-ENG` reads as `GB-ENG-WLS`). Rulebook 1.121.5: a stored or picked bare GB / UK
 * stays `GB`, "United Kingdom (all nations)", instead of turning into England & Wales; nothing or an unlisted value
 * gives the country default (`bankHolidayRegionIdFromSelection`).
 */
export function bankHolidaySelectionFromStored(stored: string | null | undefined): string {
  return normalizeBankHolidayRegionId(stored) || bankHolidayRegionIdFromSelection(stored)
}

export function countryCodeForCompany(selection: string | null | undefined, storedCountry?: string | null): string {
  const stored = (storedCountry || '').trim().toUpperCase()
  if (/^[A-Z]{2}$/.test(stored)) return stored
  const raw = (selection || '').trim().toUpperCase()
  if (raw.startsWith('GB')) return 'GB'
  if (/^[A-Z]{2}$/.test(raw)) return raw
  return 'GB'
}

/**
 * Company fields for a new organisation document (guided setup, a full `setDoc`): the canonical flat
 * shape from `companyDetailsWriteFields` plus currency. No nested `officeAddress` map is written.
 */
export function companyIdentityFirestoreFields(input: {
  addressLine1?: string
  addressLine2?: string
  town?: string
  county?: string
  postcode?: string
  currency?: string
  companyLogoURL?: string | null
  documentAbbreviation?: string | null
  bankHolidayRegionId?: string | null
  countryCode?: string | null
  regionSelection?: string | null
}): Record<string, unknown> {
  const line1 = (input.addressLine1 || '').trim()
  const town = (input.town || '').trim()
  const regionId = bankHolidayRegionIdFromSelection(input.bankHolidayRegionId || input.regionSelection)
  const { set } = companyDetailsWriteFields({
    name: '',
    hasOfficeAddress: Boolean(line1 || town),
    officeAddressLine1: line1,
    officeAddressLine2: input.addressLine2,
    officeCity: town,
    officeCounty: input.county,
    officePostcode: input.postcode,
    countryCode: countryCodeForCompany(input.regionSelection, input.countryCode),
    documentAbbreviation: input.documentAbbreviation,
    companyLogoURL: input.companyLogoURL || undefined,
  })
  const currency = organizationCurrencyWriteFields(input.currency) ?? organizationCurrencyWriteFields('GBP')!
  // A full-document create: the dotted `settings.currencyCode` key belongs in the nested settings map.
  return {
    ...set,
    currency: currency.currency,
    currencyCode: currency.currencyCode,
    bankHolidayRegionId: regionId,
  }
}

/**
 * Rulebook 1.23.1 §4.3: the guided setup's working hours pass the same check as Settings → Working hours
 * (`validatePayrollTimePolicy` on the derived policy) — weekday day, break, multipliers, steps and each weekend day's
 * own lunch break. A new company has no saved hours, so nothing is "stored off its step" yet. Null when it is valid.
 */
export function orgSetupWorkingHoursError(features: Pick<OrganisationFeaturesSetup, 'payrollTimePolicy'>): string | null {
  return validatePayrollTimePolicy(withDerivedWeekdayPaidHours(features.payrollTimePolicy), null)
}

/** Point 136: the days of leave a year in the guided setup pass the check of Settings → Annual leave. Null when valid. */
export function orgSetupLeaveDaysError(features: Pick<OrganisationFeaturesSetup, 'annualLeaveDefaults'>): string | null {
  return annualLeaveDaysPerYearCheck(features.annualLeaveDefaults.daysPerYear).message
}

/** What setup saves of its payment runs: what the step shows, not what it kept for the type that was not chosen. */
function setupInvoicingToSave(invoicing: OrgInvoicingSettings): OrgInvoicingSettings {
  const { saved } = paymentRunSettingsAfterModeChange(invoicing, invoicing.paymentRunMode)
  const oneDate = saved.paymentRunMode === 'recurring_timeframe' && saved.paymentDateMode === 'specific_dates'
  return oneDate ? { ...saved, paymentDates: saved.paymentDates.slice(0, 1) } : saved
}

/** Fields written to organizations/{id} from guided setup. */
export function orgSetupSettingsToFirestoreFields(
  settings: OrgSetupSettings,
  creatorUserId: string
): Record<string, unknown> {
  const { identity, features } = settings
  return {
    creatorUserId,
    ...companyIdentityFirestoreFields({
      addressLine1: identity.officeAddress.addressLine1,
      addressLine2: identity.officeAddress.addressLine2,
      town: identity.officeAddress.town,
      county: identity.officeAddress.county,
      postcode: identity.officeAddress.postcode,
      currency: identity.currency,
      companyLogoURL: identity.companyLogoURL,
      countryCode: identity.countryCode,
      regionSelection: identity.countryCode,
    }),
    // Rulebook 1.20.0 §4.3: a new company's weekday paid day is derived (`paidHoursDerived`).
    payrollTimePolicy: payrollPolicyToFirestore(withDerivedWeekdayPaidHours(features.payrollTimePolicy)),
    annualLeaveDefaults: features.annualLeaveDefaults,
    warningDetection: warningDetectionToFirestore(features.warningDetection),
    invoicing: { ...invoicingToFirestore(setupInvoicingToSave(features.invoicing)), ...setupPayePaydayFields(features.payePayday, identity.countryCode) },
    settings: {
      myScheduleOptions: myScheduleOptionsToFirestore(features.myScheduleOptions),
      materialCutOff: features.notificationPreferences,
      currencyCode: identity.currency,
      bankHolidayRegionId: bankHolidayRegionIdFromSelection(identity.countryCode),
    },
  }
}

type NamedFile = { name: string; type?: string; size: number }

export function validateLogoFile(file: NamedFile): string | null {
  return uploadLimitError(file, 'logo')
}

export function isLogoCropCandidate(file: File): boolean {
  const name = file.name.toLowerCase()
  const type = (file.type || '').toLowerCase()
  return (
    type.startsWith('image/') ||
    type === 'application/pdf' ||
    /\.(jpe?g|png|pdf)$/i.test(name)
  )
}

/**
 * Rulebook 1.29.0 §4.5: the PAYE payday picked in setup, as the `invoicing` map fields (`payePayday` and its first
 * history entry from `payePaydayWriteFields`, counting from the payrun that contains today). Empty when not picked.
 */
export function setupPayePaydayFields(day: number | null | undefined, countryCode: string | null | undefined): Record<string, unknown> {
  if (day == null) return {}
  const todayKey = dayKeyInZone(new Date(), organizationTimeZone(countryCode ?? null))
  const fields = payePaydayWriteFields({ invoicing: {} }, day, todayKey)
  if (!fields) return {}
  return { payePayday: fields['invoicing.payePayday'], payePaydayHistory: fields['invoicing.payePaydayHistory'] }
}
