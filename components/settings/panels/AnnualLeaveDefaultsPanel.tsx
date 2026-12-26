'use client'

import { useCallback, useMemo, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import {
  DEFAULT_ANNUAL_LEAVE,
  saveAnnualLeaveSettings,
  type OrgAnnualLeaveDefaults,
} from '@/lib/settings/organizationSettings'
import { useApplyLiveWhenClean, useLiveOrganizationDetails } from '@/components/settings/useLiveOrganizationSettings'
import { bankHolidaySelectionFromStored } from '@/lib/orgSetup/orgSetupSettings'
import {
  annualLeaveDaysPerYearCheck,
  bankHolidayRegionLabel,
  bankHolidayRegionsForCountry,
  leaveYearEndMonth,
  leaveYearStartMonth,
  parseMaxCarryOverDays,
  SUGGESTED_MAX_CARRY_OVER_DAYS,
} from '@/lib/canonical'
import { settingsHeader } from '@/lib/settings/settingsHeader'
import { settingsSaveBarHint } from '@/lib/settings/settingsDirty'
import {
  SettingsFormBody,
  useSettingsBaseline,
  useSettingsDirty,
  useSettingsLeave,
} from '@/components/settings/SettingsDirty'
import {
  PanelHeader,
  SectionLabel,
  SettingsCard,
  Input,
  Select,
  FormField,
  SaveButton,
  SuccessBanner,
  ErrorBanner,
  ToggleRow,
  Callout,
  SaveBar,
} from '@/components/settings/primitives'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function leaveYearSummary(startMonth: number, endMonth: number): string {
  const start = MONTHS[startMonth - 1] ?? '—'
  const end = MONTHS[endMonth - 1] ?? '—'
  return `1 ${start} – end of ${end}`
}

type LeaveForm = Pick<OrgAnnualLeaveDefaults, 'startMonth' | 'endMonth' | 'carriesOver'> & { daysText: string; maxCarryText: string; bankHolidayRegion: string }

/** The settings the form showed when it was opened (its snapshot), as Save compares them. */
function openedDefaults(snapshot: string | null): { defaults: OrgAnnualLeaveDefaults; bankHolidayRegionId: string } | null {
  if (!snapshot) return null
  const { daysText, startMonth, endMonth, carriesOver, maxCarryText, bankHolidayRegion } = JSON.parse(snapshot) as LeaveForm
  const daysPerYear = annualLeaveDaysPerYearCheck(daysText).days
  if (daysPerYear == null) return null
  return {
    defaults: { daysPerYear, startMonth, endMonth, carriesOver, maxCarryOverDays: carriesOver ? parseMaxCarryOverDays(maxCarryText.replace(',', '.')) : null },
    bankHolidayRegionId: bankHolidaySelectionFromStored(bankHolidayRegion),
  }
}

export function AnnualLeaveDefaultsPanel({ onBack }: { onBack: () => void }) {
  const { organization, user } = useAuthStore()
  const requestLeave = useSettingsLeave()
  const header = settingsHeader('annual-leave-defaults')

  const [daysText, setDaysText] = useState(String(DEFAULT_ANNUAL_LEAVE.daysPerYear))
  const [startMonth, setStartMonth] = useState(DEFAULT_ANNUAL_LEAVE.startMonth)
  const [endMonth, setEndMonth] = useState(DEFAULT_ANNUAL_LEAVE.endMonth)
  const [carriesOver, setCarriesOver] = useState(DEFAULT_ANNUAL_LEAVE.carriesOver)
  // Rulebook 1.13.0 §4.4 (Q4): blank = no cap; the field suggests SUGGESTED_MAX_CARRY_OVER_DAYS.
  const [maxCarryText, setMaxCarryText] = useState('')
  const [bankHolidayRegion, setBankHolidayRegion] = useState('GB-ENG-WLS')
  const { state: loadState, opened, markLoaded, markFailed, isDirty } = useSettingsBaseline<string>()

  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const snapshot = JSON.stringify({ daysText, startMonth, endMonth, carriesOver, maxCarryText, bankHolidayRegion })
  const dirty = isDirty(snapshot)
  useSettingsDirty(dirty)

  const live = useLiveOrganizationDetails()
  const source = useMemo(() => {
    const details = live.details
    if (!details) return null
    const defaults = details.annualLeaveDefaults
    const days = defaults.daysPerYear
    return {
      daysText: Number.isInteger(days) ? String(days) : days.toFixed(1),
      startMonth: defaults.startMonth,
      endMonth: defaults.endMonth,
      carriesOver: defaults.carriesOver,
      maxCarryText: defaults.maxCarryOverDays == null ? '' : String(defaults.maxCarryOverDays),
      bankHolidayRegion: bankHolidaySelectionFromStored(details.bankHolidayRegionId || details.countryCode),
    }
  }, [live.details])
  const apply = useCallback(
    (next: NonNullable<typeof source>) => {
      setDaysText(next.daysText)
      setStartMonth(next.startMonth)
      setEndMonth(next.endMonth)
      setCarriesOver(next.carriesOver)
      setMaxCarryText(next.maxCarryText)
      setBankHolidayRegion(next.bankHolidayRegion)
      markLoaded(JSON.stringify(next))
    },
    [markLoaded]
  )
  useApplyLiveWhenClean({ source, status: live.status, dirty, apply, onFailed: markFailed })
  const regionChoices = bankHolidayRegionsForCountry(live.details?.countryCode || 'GB')

  async function save() {
    if (!organization?.id) return
    const typed = annualLeaveDaysPerYearCheck(daysText)
    if (typed.days == null) {
      setError(typed.message)
      return
    }
    setSaving(true)
    setError('')
    try {
      const defaults: OrgAnnualLeaveDefaults = {
        daysPerYear: typed.days,
        startMonth,
        endMonth,
        carriesOver,
        maxCarryOverDays: carriesOver ? parseMaxCarryOverDays(maxCarryText.replace(',', '.')) : null,
      }
      await saveAnnualLeaveSettings(
        organization.id,
        defaults,
        // Rulebook 1.121.5: the picked region as listed, so "United Kingdom (all nations)" is saved as GB.
        bankHolidaySelectionFromStored(bankHolidayRegion),
        user?.id,
        openedDefaults(opened)
      )
      markLoaded(snapshot)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 3000)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save annual leave defaults.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PanelHeader
        title={header.title}
        description="The allowance, leave year and bank holidays new users start with."
        iconPath={header.iconPath}
        hue={header.hue}
        onBack={() => requestLeave(onBack)}
      />

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} />
        </div>
      )}
      {saved && (
        <div className="mb-4">
          <SuccessBanner message="Annual leave defaults saved" />
        </div>
      )}

      <SettingsFormBody state={loadState}>
      <Callout title="Applies to new users only">
        These settings apply only when adding new manager/operative users. Existing users keep their current annual leave
        values unless an admin/manager edits their profile.
      </Callout>

      <SectionLabel label="Allowance" description="Applied when adding new manager / operative users." />
      <SettingsCard>
        <div className="flex items-center justify-between gap-4 p-5">
          <div className="min-w-0">
            <div className="text-[14.5px] font-semibold text-(--ink)">Days per year</div>
            <div className="mt-0.5 text-[13px] text-(--ink3)">Half days are allowed, e.g. 25.5</div>
          </div>
          <label className="flex shrink-0 items-center rounded-xl bg-(--card) pr-3 shadow-[inset_0_0_0_1.5px_var(--line2)] focus-within:shadow-[inset_0_0_0_1.5px_var(--blue),0_0_0_3px_var(--blue-t)]">
            <input
              value={daysText}
              inputMode="decimal"
              placeholder="e.g. 25"
              aria-label="Days per year"
              onChange={(e) => setDaysText(e.target.value)}
              className="w-[72px] bg-transparent py-2 pl-3 text-right text-[15px] font-bold tabular-nums text-(--ink) outline-hidden"
            />
            <span className="pl-1.5 text-[13.5px] font-semibold text-(--ink3)">days</span>
          </label>
        </div>
      </SettingsCard>

      <SectionLabel
        label="Company leave year"
        description="Runs from the first day of the start month through the last day of the end month (e.g. April → March)."
      />
      <SettingsCard>
        <div className="space-y-4 p-5">
          <div className="[display:grid] grid-cols-[1fr_auto_1fr] items-end gap-3">
            <FormField label="Starts">
              <Select
                value={String(startMonth)}
                onChange={(e) => {
                  // 1.12.0 §4.4: the year is 12 months, so the end follows the start (`leaveYearEndMonth`).
                  const next = parseInt(e.target.value, 10)
                  setStartMonth(next)
                  setEndMonth(leaveYearEndMonth(next))
                }}
              >
                {MONTHS.map((month, index) => (
                  <option key={month} value={index + 1}>
                    {month}
                  </option>
                ))}
              </Select>
            </FormField>
            <span className="pb-2.5 text-(--ink3)" aria-hidden>
              →
            </span>
            <FormField label="Ends">
              <Select
                value={String(endMonth)}
                onChange={(e) => {
                  // Picking the end month moves the start to the month after it (12 months either way).
                  const next = parseInt(e.target.value, 10)
                  setEndMonth(next)
                  setStartMonth(leaveYearStartMonth(next))
                }}
              >
                {MONTHS.map((month, index) => (
                  <option key={month} value={index + 1}>
                    {month}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <p className="inline-flex rounded-lg bg-(--soft2) px-2.5 py-1 text-[12.5px] font-semibold text-(--ink2)">
            Leave year: {leaveYearSummary(startMonth, endMonth)}
          </p>
        </div>
        <div className="p-5">
          <ToggleRow
            title="Carry unused days into next leave year"
            description="Unused allowance from the previous leave year is added to this year's balance (after booked and pending time in that year)."
            checked={carriesOver}
            onChange={setCarriesOver}
          />
          {carriesOver ? (
            <div className="mt-4 max-w-xs">
              <FormField
                label="Most days carried over"
                hint={`Leave blank for no limit. ${SUGGESTED_MAX_CARRY_OVER_DAYS} is a common limit.`}
              >
                <Input
                  inputMode="decimal"
                  value={maxCarryText}
                  placeholder={String(SUGGESTED_MAX_CARRY_OVER_DAYS)}
                  onChange={(e) => setMaxCarryText(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}
        </div>
      </SettingsCard>

      <SectionLabel
        label="Bank holiday region"
        description="Bank holidays shown in annual leave and scheduling follow this region. It should match where your organisation is based."
      />
      <SettingsCard>
        <div className="space-y-3 p-5">
          <FormField label="Region" hint="Syncs with the iOS app and applies organisation-wide.">
            <Select value={bankHolidayRegion} onChange={(e) => setBankHolidayRegion(e.target.value)}>
              {/* Only the company country's regions (rulebook §4.4); the country is set in Company details. */}
              {!regionChoices.some((region) => region.id === bankHolidayRegion) && (
                <option value={bankHolidayRegion}>{bankHolidayRegionLabel(bankHolidayRegion)}</option>
              )}
              {regionChoices.map((region) => (
                <option key={region.id} value={region.id}>
                  {region.title}
                </option>
              ))}
            </Select>
          </FormField>
          <p className="inline-flex rounded-lg bg-(--soft2) px-2.5 py-1 text-[12.5px] text-(--ink2)">
            Currently set to&nbsp;<strong className="font-semibold text-(--ink)">{bankHolidayRegionLabel(bankHolidayRegion)}</strong>
          </p>
        </div>
      </SettingsCard>

      </SettingsFormBody>

      <SaveBar dirty={dirty} hint={settingsSaveBarHint(loadState)}>
        <SaveButton saving={saving} saved={saved} dirty={dirty} onClick={save} />
      </SaveBar>
    </div>
  )
}
