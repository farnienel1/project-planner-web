'use client'

import { useCallback, useMemo, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { activePaymentRunSummary, formatPaymentRunDay } from '@/lib/canonical'
import { useApplyLiveWhenClean, useLiveOrganizationDetails } from '@/components/settings/useLiveOrganizationSettings'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import {
  DEFAULT_INVOICING,
  DEFAULT_PAYMENT_RUN_DATE_RANGES,
  WEEKDAY_OPTIONS,
  capitalizeDay,
  paymentRunShowsMonthCoverage,
  saveInvoicingSettings,
  type OrgInvoicingSettings,
} from '@/lib/settings/organizationSettings'
import { settingsSaveBarHint } from '@/lib/settings/settingsDirty'
import {
  SettingsFormBody,
  useSettingsBaseline,
  useSettingsDirty,
  useSettingsLeave,
} from '@/components/settings/SettingsDirty'
import {
  DAY_OF_MONTH_OPTIONS,
  paymentRunSettingsAfterModeChange,
  validateInvoicingSettings,
} from '@/lib/settings/invoicingValidation'
import { ordinalDay, settingsHeader } from '@/lib/settings/settingsHeader'
import {
  PanelHeader,
  SectionLabel,
  SettingsCard,
  Select,
  Textarea,
  FormField,
  SaveButton,
  SuccessBanner,
  ErrorBanner,
  ChoiceCard,
  Segmented,
  SaveBar,
} from '@/components/settings/primitives'
import { TimesheetSubmissionSection } from '@/components/settings/TimesheetSubmissionSection'
import { PayePaydayCard } from '@/components/settings/PayePaydayCard'
import { LineManagerReminderSection } from '@/components/settings/LineManagerReminderSection'
import { hasAdminAccess } from '@/lib/permissions'
import {
  syncedTimesheetSubmission,
  withPaymentDateAt,
  withRecurringPaymentDay,
} from '@/lib/settings/timesheetSubmissionDraft'

type DateMode = OrgInvoicingSettings['paymentDateMode']

/** Days 1–31 coloured by run, so gaps and overlaps are obvious before saving. */
function MonthCoverage({ ranges }: { ranges: Array<{ startDay: number; endDay: number }> }) {
  const inRun = (index: number, day: number) => {
    const range = ranges[index]
    return !!range && range.startDay > 0 && range.endDay > 0 && day >= range.startDay && day <= range.endDay
  }
  const days = DAY_OF_MONTH_OPTIONS.map((day) => {
    const one = inRun(0, day)
    const two = inRun(1, day)
    return { day, state: one && two ? 'overlap' : one ? 'one' : two ? 'two' : 'gap' }
  })
  const gaps = days.filter((d) => d.state === 'gap').length
  const overlaps = days.filter((d) => d.state === 'overlap').length
  const cell: Record<string, string> = {
    one: 'bg-(--blue) text-white',
    two: 'bg-(--ops) text-white',
    overlap: 'bg-(--red) text-white',
    gap: 'bg-(--card) text-(--ink3) shadow-[inset_0_0_0_1.5px_var(--line2)] bg-[repeating-linear-gradient(135deg,var(--soft2)_0_3px,transparent_3px_6px)]',
  }
  return (
    <div>
      <div className="[display:grid] grid-cols-16 gap-1 sm:grid-cols-31" aria-hidden>
        {days.map(({ day, state }) => (
          <span key={day} className={`grid h-7 place-items-center rounded-[5px] text-[10.5px] font-bold tabular-nums ${cell[state]}`}>
            {day}
          </span>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-(--ink2)">
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2.5 w-2.5 rounded-xs bg-(--blue)" /> Run 1
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-2.5 w-2.5 rounded-xs bg-(--ops)" /> Run 2
        </span>
        {gaps === 0 && overlaps === 0 ? (
          <span className="font-semibold text-(--green)">✓ Every day covered once</span>
        ) : (
          <span className="font-semibold text-(--red)">
            {[gaps ? `${gaps} day${gaps === 1 ? '' : 's'} not covered` : '', overlaps ? `${overlaps} day${overlaps === 1 ? '' : 's'} in both runs` : '']
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </div>
    </div>
  )
}

function DaySelect({ value, onChange, placeholder, label }: { value: string; onChange: (value: number) => void; placeholder: string; label: string }) {
  return (
    <Select value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))}>
      <option value="">{placeholder}</option>
      {DAY_OF_MONTH_OPTIONS.map((day) => (
        <option key={day} value={day}>
          {ordinalDay(day)}
        </option>
      ))}
    </Select>
  )
}

function WeekdaySelect({ value, onChange, label, prefix = '' }: { value: string; onChange: (value: string) => void; label: string; prefix?: string }) {
  return (
    <Select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {WEEKDAY_OPTIONS.map((day) => (
        <option key={day} value={day}>
          {prefix}
          {capitalizeDay(day)}
        </option>
      ))}
    </Select>
  )
}

export function PaymentRunsPanel({ onBack }: { onBack: () => void }) {
  const { organization, user } = useAuthStore()
  const requestLeave = useSettingsLeave()
  const header = settingsHeader('payment-runs')
  const [draft, setDraft] = useState<OrgInvoicingSettings>(DEFAULT_INVOICING)
  const { state: loadState, markLoaded, markFailed, isDirty } = useSettingsBaseline<OrgInvoicingSettings>()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  // Rulebook 1.32.0 §4.5: the PAYE payday pick is part of this screen's draft and saved by its Save.
  const [paydayPick, setPaydayPick] = useState<number | null>(null)
  const dirty = isDirty(draft) || paydayPick != null
  useSettingsDirty(dirty)

  const live = useLiveOrganizationDetails()
  const timeZone = useOrganizationTimeZone()
  const source = useMemo(() => {
    const invoicing = live.details?.invoicing
    if (!invoicing) return null
    return { ...invoicing, timesheetSubmission: syncedTimesheetSubmission(invoicing) }
  }, [live.details])
  const apply = useCallback(
    (next: OrgInvoicingSettings) => {
      setDraft(next)
      markLoaded(next)
    },
    [markLoaded]
  )
  useApplyLiveWhenClean({ source, status: live.status, dirty, apply, onFailed: markFailed })

  function patch(partial: Partial<OrgInvoicingSettings>) {
    setDraft((current) => ({ ...current, ...partial }))
  }

  function setPaymentRunMode(mode: OrgInvoicingSettings['paymentRunMode']) {
    if (mode === draft.paymentRunMode) return
    // Rulebook 1.146.0: `draft` keeps the reminders while editing; `source` and Save rebuild them for the mode.
    setDraft((current) => paymentRunSettingsAfterModeChange(current, mode).draft)
  }

  const ranges =
    draft.paymentRunDateRanges.length >= 2
      ? draft.paymentRunDateRanges
      : DEFAULT_PAYMENT_RUN_DATE_RANGES

  function setRange(index: number, key: 'startDay' | 'endDay', value: number) {
    const next = ranges.map((range) => ({ ...range }))
    next[index] = { ...next[index], [key]: value }
    patch({ paymentRunDateRanges: next })
  }

  function setPaymentDate(index: number, day: number) {
    patch(withPaymentDateAt(draft, index, day))
  }

  async function save() {
    if (!organization?.id) return
    setError('')
    const validationError = validateInvoicingSettings(draft)
    if (validationError) {
      setError(validationError)
      return
    }
    setSaving(true)
    try {
      await saveInvoicingSettings(
        organization.id,
        {
          ...draft,
          timesheetSubmission: syncedTimesheetSubmission(draft),
        },
        user?.id,
        paydayPick
      )
      setPaydayPick(null)
      const savedDraft = {
        ...draft,
        timesheetSubmission: syncedTimesheetSubmission(draft),
      }
      setDraft(savedDraft)
      markLoaded(savedDraft)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 3000)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save payment run settings.')
    } finally {
      setSaving(false)
    }
  }

  const runMode = draft.paymentRunMode
  const dateMode = draft.paymentDateMode
  const showMonthCoverage = paymentRunShowsMonthCoverage(draft)

  const paidOn = (index: number) => {
    const day = Number(draft.paymentDates[index]) || 0
    return day ? `paid on the ${ordinalDay(day)}` : 'pay date not set'
  }
  const summary =
    runMode === 'date_ranges'
      ? ranges.map((range, index) => {
          const span = range.startDay && range.endDay ? `${ordinalDay(range.startDay)}–${ordinalDay(range.endDay)}` : 'not set'
          return `Run ${index + 1}: work from the ${span}, ${dateMode === 'specific_dates' ? paidOn(index) : 'pay date not set'}`
        })
      : [
          `Weekly in arrears: work ${capitalizeDay(draft.recurringRunStartDay)} to ${capitalizeDay(draft.recurringRunEndDay)}`,
          dateMode === 'recurring_date'
            ? `Paid on the ${capitalizeDay(draft.recurringPaymentDay)} after the week ends`
            : `Paid on ${draft.paymentDates.filter((d) => Number(d) > 0).map((d) => `the ${ordinalDay(Number(d))}`).join(' and ') || 'dates not set'}`,
        ]
  // The run containing today (organisation zone) and its pay date, from the draft being edited.
  const activeRun = activePaymentRunSummary(draft, new Date(), timeZone)

  return (
    <div className="mx-auto max-w-3xl">
      <PanelHeader
        title={header.title}
        description="When each pay period runs, when people are paid, and when timesheets are due."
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
          <SuccessBanner message="Payment run settings saved" />
        </div>
      )}

      <SettingsFormBody state={loadState}>
      <div className="card p-4">
        <div className="text-[12px] font-semibold text-(--ink3)">At a glance</div>
        <ul className="mt-1.5 space-y-1">
          {summary.map((line) => (
            <li key={line} className="flex gap-2 text-[14px] text-(--ink)">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-(--blue)" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
        {!activeRun.notConfigured ? (
          <p className="mt-2 text-[13px] font-semibold text-(--ink)">
            Current run: {formatPaymentRunDay(activeRun.start)} – {formatPaymentRunDay(activeRun.end)} ·{' '}
            {activeRun.payDate ? `Paid on ${formatPaymentRunDay(activeRun.payDate)}` : 'pay date not set'}
          </p>
        ) : null}
        <p className="mt-2 text-[12.5px] text-(--ink3)">
          Set your pay periods first, then the pay day. Warnings can use the end of the pay period for detection.
        </p>
      </div>

      <SectionLabel step={1} label="How you run pay" description="Pick how your pay periods are set up." />
      <div role="radiogroup" aria-label="Payment runs" className="[display:grid] gap-2.5 sm:grid-cols-2">
        <ChoiceCard
          selected={runMode === 'date_ranges'}
          title="Set payment run date ranges"
          description="Two runs a month on fixed days of the month."
          example="e.g. 1st–15th and 16th–31st"
          onClick={() => setPaymentRunMode('date_ranges')}
        />
        <ChoiceCard
          selected={runMode === 'recurring_timeframe'}
          title="Choose recurring timeframe"
          description="A weekly run, paid in arrears for the previous week."
          example="e.g. Monday to Sunday, paid Friday"
          onClick={() => setPaymentRunMode('recurring_timeframe')}
        />
      </div>

      <SectionLabel
        step={2}
        label="Pay periods"
        description={
          runMode === 'date_ranges'
            ? 'Both runs together must cover days 1–31 with no gaps or overlaps, e.g. run 1: 1–15, run 2: 16–31. Run 1 ends by the 27th; run 2 ending on the 31st means the last day of each month.'
            : 'The working week each payment covers.'
        }
      />
      <SettingsCard>
        {runMode === 'date_ranges' ? (
          <>
            {ranges.map((range, index) => (
              <div key={index} className="[display:grid] grid-cols-[auto_1fr_1fr] items-end gap-3 p-5">
                <span
                  className={`mb-1.5 grid h-7 min-w-[52px] place-items-center rounded-md px-2 text-[12px] font-bold text-(--card) ${
                    index === 0 ? 'bg-(--blue)' : 'bg-(--ops)'
                  }`}
                >
                  Run {index + 1}
                </span>
                <FormField label="Start day">
                  <DaySelect
                    label={`Payment run ${index + 1} start day`}
                    placeholder="Select"
                    value={String(range.startDay || '')}
                    onChange={(value) => setRange(index, 'startDay', value)}
                  />
                </FormField>
                <FormField label="End day">
                  <DaySelect
                    label={`Payment run ${index + 1} end day`}
                    placeholder="Select"
                    value={String(range.endDay || '')}
                    onChange={(value) => setRange(index, 'endDay', value)}
                  />
                </FormField>
              </div>
            ))}
            {showMonthCoverage ? (
              <div className="bg-(--soft) p-5">
                <MonthCoverage ranges={ranges} />
              </div>
            ) : null}
          </>
        ) : (
          <div className="space-y-3 p-5">
            <div className="[display:grid] grid-cols-[1fr_auto_1fr] items-end gap-3">
              <FormField label="Start day">
                <WeekdaySelect label="Start day" value={draft.recurringRunStartDay} onChange={(value) => patch({ recurringRunStartDay: value })} />
              </FormField>
              <span className="pb-2.5 text-(--ink3)" aria-hidden>
                →
              </span>
              <FormField label="End day">
                <WeekdaySelect label="End day" value={draft.recurringRunEndDay} onChange={(value) => patch({ recurringRunEndDay: value })} />
              </FormField>
            </div>
            <p className="inline-flex rounded-lg bg-(--soft2) px-2.5 py-1 text-[12.5px] font-semibold text-(--ink2)">
              In arrears: work {capitalizeDay(draft.recurringRunStartDay)} to {capitalizeDay(draft.recurringRunEndDay)}, paid after the week ends
            </p>
          </div>
        )}
      </SettingsCard>

      <SectionLabel step={3} label="Pay day" description="When operatives are paid for each run." />
      <SettingsCard>
        <div className="space-y-4 p-5">
          <Segmented<DateMode>
            ariaLabel="Payment day / dates"
            value={dateMode}
            onChange={(mode) => patch({ paymentDateMode: mode })}
            options={[
              { value: 'specific_dates', label: 'Set payment date/s', disabled: runMode === 'recurring_timeframe' },
              { value: 'recurring_date', label: 'Recurring payment date', disabled: runMode === 'date_ranges' },
            ]}
          />
          {dateMode === 'specific_dates' ? (
            <div className="[display:grid] gap-3 sm:grid-cols-2">
              {ranges.map((_, index) => (
                <FormField key={index} label={`Payment date ${index + 1}`}>
                  <DaySelect
                    label={`Payment date ${index + 1}`}
                    placeholder="Select day"
                    value={String(draft.paymentDates[index] || '')}
                    onChange={(value) => setPaymentDate(index, value)}
                  />
                </FormField>
              ))}
            </div>
          ) : (
            <FormField label="Recurring payment date">
              <WeekdaySelect
                label="Recurring payment date"
                prefix="Every "
                value={draft.recurringPaymentDay}
                onChange={(value) => patch(withRecurringPaymentDay(draft, value))}
              />
            </FormField>
          )}
        </div>
      </SettingsCard>

      <TimesheetSubmissionSection draft={draft} onChange={patch} step={4} />

      {/* Rulebook 1.78.0: the line-manager sign-off reminder, saved by this screen's Save. */}
      <LineManagerReminderSection draft={draft} onChange={patch} step={5} />

      <SectionLabel
        step={6}
        label="Note to operatives"
        description="Shown on operative timesheet pages. Add anything specific, e.g. submit price work by Thursday."
      />
      <SettingsCard>
        <div className="p-5">
          <Textarea
            value={draft.noteToUsers}
            onChange={(e) => patch({ noteToUsers: e.target.value })}
            rows={5}
            aria-label="Note to operatives"
            placeholder="Explain how payment runs and timesheet requirements work…"
          />
        </div>
      </SettingsCard>

      </SettingsFormBody>

      {/* Rulebook 1.32.0 §4.5: the PAYE payday, saved by this screen's Save. */}
      <PayePaydayCard canEdit={hasAdminAccess(user)} step={7} picked={paydayPick} onPick={setPaydayPick} />

      <SaveBar dirty={dirty} hint={settingsSaveBarHint(loadState)}>
        <SaveButton saving={saving} saved={saved} dirty={dirty} onClick={save} />
      </SaveBar>
    </div>
  )
}
