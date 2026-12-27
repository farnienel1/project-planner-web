'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrgUserStore, useRosterDocuments } from '@/lib/stores/siteAuditStore'
import {
  excludedCurrentPeopleCount,
  excludedIdsAfterToggle,
  excludedUsersPickerRows,
  filterExcludedUsersPickerRows,
  type ExcludedUsersPickerRow,
} from '@/lib/settings/excludedUsersPicker'
import { useOrganizationDocument, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import {
  DEFAULT_WARNING_DETECTION,
  clampClashLookaheadDays,
  copyWarningDetection,
  saveWarningDetection,
  warningDetectionFromOrganizationData,
  type OrgWarningDetectionSettings,
} from '@/lib/settings/organizationSettings'
import {
  activePaymentRunSummary,
  effectivePayrollTimePolicy,
  formatPaymentRunDay,
  parseWeekendCoverage,
  resolveWeekendCoverageDay,
  type WeekendCoverage,
} from '@/lib/canonical'
import { formatNumberOfDaysScanSummary, warningLookaheadFallbackNotice } from '@/lib/warnings/warningLookahead'
import { useOrganizationDayKey } from '@/lib/warnings/useOrganizationDayKey'
import {
  initialWarningSettingsSaveState,
  stepWarningSettingsSave,
  type WarningSettingsSaveEvent,
  type WarningSettingsSaveState,
} from '@/lib/settings/warningSettingsSave'
import { personDisplayName } from '@/lib/settings/orgHubUtils'
import {
  PanelHeader,
  SectionLabel,
  SettingsCard,
  Toggle,
  SaveButton,
  SuccessBanner,
  SaveBar,
} from '@/components/settings/primitives'
import { useSettingsDirty, useSettingsLeave } from '@/components/settings/SettingsDirty'
import { settingsDraftIsDirty } from '@/lib/settings/settingsDirty'

function ModeOption({
  selected,
  label,
  description,
  onClick,
}: {
  selected: boolean
  label: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
        selected ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:bg-slate-50'
      }`}
    >
      <span
        className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${
          selected ? 'border-blue-600' : 'border-slate-300'
        }`}
      >
        {selected && <span className="h-2 w-2 rounded-full bg-blue-600" />}
      </span>
      <span>
        <span className={`block text-sm font-semibold ${selected ? 'text-blue-700' : 'text-slate-900'}`}>{label}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{description}</span>
      </span>
    </button>
  )
}

function SeverityRow({ title, description, tone }: { title: string; description: string; tone: 'red' | 'amber' | 'blue' }) {
  const map = {
    red: { dot: 'bg-red-500', bg: 'bg-red-50 border-red-200', title: 'text-red-700', text: 'text-red-600' },
    amber: { dot: 'bg-amber-500', bg: 'bg-amber-50 border-amber-200', title: 'text-amber-700', text: 'text-amber-600' },
    blue: { dot: 'bg-blue-500', bg: 'bg-blue-50 border-blue-200', title: 'text-blue-700', text: 'text-blue-600' },
  }[tone]
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border p-3 ${map.bg}`}>
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${map.dot}`} />
      <div>
        <div className={`text-xs font-bold ${map.title}`}>{title}</div>
        <div className={`mt-0.5 text-xs ${map.text}`}>{description}</div>
      </div>
    </div>
  )
}

function InvoicingSchedulePanel({
  invoicing,
  timeZone,
  now,
}: {
  invoicing: unknown
  timeZone: string
  now: Date
}) {
  const summary = activePaymentRunSummary(
    invoicing && typeof invoicing === 'object' && !Array.isArray(invoicing)
      ? (invoicing as Record<string, unknown>)
      : null,
    now,
    timeZone
  )
  if (summary.notConfigured) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
        <p className="font-semibold">Set up payment runs to use this option</p>
        <p className="mt-1">
          Invoicing period scans the active payment run, and this company has no payment runs saved yet.
        </p>
        <Link
          href="/dashboard/settings/payment-runs"
          className="mt-2 inline-block font-semibold text-amber-900 underline underline-offset-2"
        >
          Open payment runs settings
        </Link>
      </div>
    )
  }
  const rows: Array<{ label: string; value: string }> = [
    { label: 'Period starts', value: formatPaymentRunDay(summary.start) },
    { label: 'Period ends', value: formatPaymentRunDay(summary.end) },
    { label: 'Pay date', value: summary.payDate ? formatPaymentRunDay(summary.payDate) : 'No payment day set' },
  ]
  return (
    <div className="space-y-2.5">
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <div className="bg-slate-50 px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Your invoicing schedule
        </div>
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between border-t border-slate-100 px-3.5 py-2.5 text-sm">
            <span className="text-slate-500">{row.label}</span>
            <span className="font-medium text-slate-900">{row.value}</span>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
        <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">Active payment-run period</div>
        <div className="mt-1 text-sm font-semibold text-emerald-900">{summary.label}</div>
        <p className="mt-1 text-xs text-emerald-800">
          From the payment runs settings. While today is in this period, warnings include every day from period start
          through period end — past, present and future.
        </p>
        <Link
          href="/dashboard/settings/payment-runs"
          className="mt-2 inline-block text-xs font-semibold text-emerald-900 underline underline-offset-2"
        >
          Change payment runs
        </Link>
      </div>
    </div>
  )
}

export function WarningsPanel({ onBack }: { onBack: () => void }) {
  const { organization, user } = useAuthStore()
  const { users, claimedEmails, loadUsers, rosterHiddenIds: hiddenIds } = useOrgUserStore()
  const rosterDocuments = useRosterDocuments(organization?.id)
  const requestLeave = useSettingsLeave()
  // The live organisation document is the only source. A draft is kept only while it has unsaved edits.
  const { data: orgData, loaded: orgLoaded } = useOrganizationDocument()
  const timeZone = useOrganizationTimeZone()
  const todayKey = useOrganizationDayKey(timeZone)
  const now = useMemo(() => new Date(), [todayKey]) // eslint-disable-line react-hooks/exhaustive-deps -- re-read "now" each organisation day
  const serverDetection = useMemo(
    () => (orgLoaded ? warningDetectionFromOrganizationData(orgData as Record<string, unknown> | null) : null),
    [orgData, orgLoaded]
  )

  const [draft, setDraft] = useState<OrgWarningDetectionSettings>(() =>
    copyWarningDetection(DEFAULT_WARNING_DETECTION)
  )
  const [flow, setFlow] = useState<WarningSettingsSaveState>(initialWarningSettingsSaveState)
  // Last loaded or saved values; Save is only blue while the draft differs from these.
  const [baseline, setBaseline] = useState<OrgWarningDetectionSettings>(() =>
    copyWarningDetection(DEFAULT_WARNING_DETECTION)
  )
  const [error, setError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [search, setSearch] = useState('')
  const draftRef = useRef(draft)
  const flowRef = useRef(flow)
  const onBackRef = useRef(onBack)
  const flowDirty = flow.phase === 'dirty' || flow.phase === 'saving' || flow.phase === 'error'
  // The handlers read the latest values through these refs; they are synced after each render commits (layout effect,
  // so before any later effect or event), never written during render.
  useLayoutEffect(() => {
    draftRef.current = draft
    flowRef.current = flow
    onBackRef.current = onBack
  })
  const saving = flow.phase === 'saving'
  const saved = flow.phase === 'saved'
  const canSave = (flow.phase === 'dirty' || flow.phase === 'error') && settingsDraftIsDirty(baseline, draft)
  useSettingsDirty(canSave)

  useEffect(() => {
    if (organization?.id) loadUsers(organization.id)
  }, [organization?.id, loadUsers])

  // Firebase wins: every snapshot (this tab, another tab, or iOS) replaces a clean draft.
  // Nothing from the browser is ever written back over a server value. Done during render when the snapshot changes
  // (a snapshot that lands while the draft has unsaved edits is skipped, as before).
  const [seenServerDetection, setSeenServerDetection] = useState<typeof serverDetection>(null)
  if (seenServerDetection !== serverDetection) {
    setSeenServerDetection(serverDetection)
    if (serverDetection && !flowDirty) {
      setDraft(copyWarningDetection(serverDetection))
      setBaseline(copyWarningDetection(serverDetection))
    }
  }

  function applySaveFlow(event: WarningSettingsSaveEvent) {
    const step = stepWarningSettingsSave(flowRef.current, event)
    flowRef.current = step.state
    setFlow(step.state)
    return step
  }

  function patch(partial: Partial<OrgWarningDetectionSettings>) {
    applySaveFlow({ type: 'edit' })
    setDraft((current) => {
      const next = { ...current, ...partial }
      // Choosing a number replaces the unusable saved value, so its notice goes.
      if ('clashLookaheadDays' in partial) delete next.clashLookaheadDaysFallback
      return next
    })
  }

  // Rulebook 1.19.0: the saved weekend coverage (parsed defaults when missing) and today's working hours, for the
  // default "Hours to cover" windows.
  const coverage: WeekendCoverage = draft.weekendCoverage ?? parseWeekendCoverage(undefined, draft.includeWeekendsForUnbookedLabour)
  const payrollToday = orgData ? effectivePayrollTimePolicy(orgData, todayKey, timeZone) : null
  const excluded = useMemo(
    () => draft.excludedUserIdsFromUnbookedWarnings ?? [],
    [draft.excludedUserIdsFromUnbookedWarnings]
  )
  // Current people only (rulebook roster: no pending invites, inactive or deleted profiles); a saved exclusion that
  // names nobody current gets its own row so it can be unticked. Nothing is written until Save.
  const pickerRows = useMemo(
    () => excludedUsersPickerRows({ users, rosterDocuments, claimedEmails, excludedIds: excluded, hiddenIds }),
    [users, rosterDocuments, claimedEmails, excluded, hiddenIds]
  )
  const excludedCount = excludedCurrentPeopleCount(pickerRows)
  const filtered = filterExcludedUsersPickerRows(pickerRows, search)

  function toggleExcluded(row: ExcludedUsersPickerRow) {
    patch({ excludedUserIdsFromUnbookedWarnings: excludedIdsAfterToggle(excluded, row) })
  }

  async function persistDraft() {
    if (!organization?.id) {
      setError('Could not save warning settings.')
      applySaveFlow({ type: 'saveFailed' })
      return
    }
    setError('')
    const { clashLookaheadDaysFallback: _notice, ...draftFields } = draftRef.current
    void _notice
    const toSave: OrgWarningDetectionSettings = {
      ...draftFields,
      clashLookaheadDays: clampClashLookaheadDays(draftFields.clashLookaheadDays),
    }
    try {
      const { clashLookaheadDaysFallback: _openedNotice, ...opened } = baseline
      void _openedNotice
      const saved = copyWarningDetection(await saveWarningDetection(organization.id, toSave, user?.id, opened))
      setDraft(saved)
      setBaseline(saved)
      draftRef.current = saved
      applySaveFlow({ type: 'saveSucceeded' })
    } catch (saveError) {
      setError(plainErrorMessage(saveError, 'Could not save warning settings.'))
      applySaveFlow({ type: 'saveFailed' })
    }
  }

  function requestSave() {
    const step = applySaveFlow({ type: 'save' })
    if (step.persist) void persistDraft()
  }

  function handleBack() {
    if (flowRef.current.phase === 'saving') return
    requestLeave(() => onBackRef.current())
  }

  useEffect(() => {
    if (flow.phase !== 'saved') return
    if (flow.leaveWhenSaved) {
      const timer = window.setTimeout(() => {
        const step = applySaveFlow({ type: 'savedShown' })
        if (step.leave) onBackRef.current()
      }, 600)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => applySaveFlow({ type: 'savedDismissed' }), 3000)
    return () => window.clearTimeout(timer)
  }, [flow.phase, flow.leaveWhenSaved])

  const mode = draft.clashLookaheadMode
  const days = clampClashLookaheadDays(draft.clashLookaheadDays)
  const daysSummary = formatNumberOfDaysScanSummary(days, now, timeZone)
  // Shown while the saved value is still the unusable one; editing the stepper replaces it.
  const fallbackNotice =
    mode === 'numberOfDays' && serverDetection?.clashLookaheadMode === 'numberOfDays' && draft.clashLookaheadDaysFallback
      ? warningLookaheadFallbackNotice(draft.clashLookaheadDaysFallback)
      : null

  return (
    <div className="mx-auto max-w-2xl pb-12">
      <PanelHeader title="Warnings" onBack={handleBack} />

      {saved && (
        <div className="mt-4">
          <SuccessBanner message="Warning settings saved" />
        </div>
      )}

      <p className="mt-4 px-1 text-sm text-slate-500">
        Control how and when your team is alerted to scheduling issues.
      </p>

      {!orgLoaded && (
        <p className="mt-4 px-1 text-xs text-slate-400">Loading this company&apos;s warning settings…</p>
      )}

      <SectionLabel label="Detection period" />
      <SettingsCard>
        <div className="space-y-3 p-4">
          <p className="text-xs text-slate-500">
            How far ahead Project Planner scans for clashes, unbooked labour, and material cut-off dates. Warnings
            refresh automatically each day.
          </p>
          <ModeOption
            selected={mode === 'numberOfDays'}
            label="Set number of days"
            description="Scan today through N calendar days, including today. 2 days = today and tomorrow."
            onClick={() => patch({ clashLookaheadMode: 'numberOfDays' })}
          />
          <ModeOption
            selected={mode === 'endOfInvoicingPeriod'}
            label="Invoicing period"
            description="Scans every past, present, and future day in the active payment run."
            onClick={() => patch({ clashLookaheadMode: 'endOfInvoicingPeriod' })}
          />
          <ModeOption
            selected={mode === 'endOfWorkingWeek'}
            label="Full week"
            description="Scans Monday–Friday of this week, including days already past. Weekends stay off unless you include them below."
            onClick={() => patch({ clashLookaheadMode: 'endOfWorkingWeek' })}
          />

          {mode === 'numberOfDays' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-slate-900">Days ahead</div>
                  <div className="text-xs text-slate-500">Includes today · Minimum 1 · Maximum 365</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => patch({ clashLookaheadDays: Math.max(1, days - 1) })}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    aria-label="Decrease days"
                  >
                    −
                  </button>
                  <span className="w-10 text-center text-lg font-bold text-slate-900">{days}</span>
                  <button
                    type="button"
                    onClick={() => patch({ clashLookaheadDays: Math.min(365, days + 1) })}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    aria-label="Increase days"
                  >
                    +
                  </button>
                </div>
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-600">{daysSummary}</p>
              {fallbackNotice && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
                  {fallbackNotice}
                </p>
              )}
            </div>
          )}

          {mode === 'endOfInvoicingPeriod' && (
            <InvoicingSchedulePanel invoicing={orgData?.invoicing} timeZone={timeZone} now={now} />
          )}

          {mode === 'endOfWorkingWeek' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-700">
              Full week scans Monday–Friday, including days already past. A Saturday or Sunday this week is also checked
              for clashes when it has a booking. Turn on weekends below only if unbooked labour should count Saturday or
              Sunday.
            </div>
          )}
        </div>
      </SettingsCard>

      <SectionLabel label="Excluded users" />
      <SettingsCard>
        <div className="space-y-3 p-4">
          <p className="text-xs text-slate-500">
            Some staff (e.g. PAYE employees) don&apos;t need to appear in unbooked labour warnings. Users added here are
            silently skipped. Pending users who have not finished sign-up are never unbooked-labour warnings.
          </p>

          <button
            type="button"
            onClick={() => setPickerOpen((open) => !open)}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm font-medium text-slate-900 hover:bg-slate-100"
          >
            <span>Manage excluded users</span>
            <span className="flex items-center gap-2">
              {excludedCount > 0 && (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">
                  {excludedCount}
                </span>
              )}
              <svg
                className={`h-4 w-4 text-slate-400 transition-transform ${pickerOpen ? 'rotate-90' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
              </svg>
            </span>
          </button>

          {pickerOpen && (
            <div className="rounded-xl border border-slate-200">
              <div className="border-b border-slate-100 p-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search users…"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                />
              </div>
              {filtered.length === 0 ? (
                <p className="p-4 text-sm text-slate-500">No active users to exclude.</p>
              ) : (
                <ul className="max-h-72 overflow-y-auto">
                  {filtered.map((row) => (
                    <li key={row.key}>
                      <button
                        type="button"
                        onClick={() => toggleExcluded(row)}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left hover:bg-slate-50"
                      >
                        <span className="min-w-0">
                          <span
                            className={`block truncate text-sm ${row.kind === 'stored' ? 'italic text-slate-500' : 'text-slate-900'}`}
                          >
                            {row.title}
                          </span>
                          <span className="block truncate text-xs text-slate-500">{row.subtitle}</span>
                        </span>
                        {row.excluded ? (
                          <span className="text-xs font-semibold text-emerald-600">Excluded</span>
                        ) : (
                          <span className="h-5 w-5 shrink-0 rounded-full border-2 border-slate-300" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <p className="text-xs text-slate-400">
            Only exclude users who are permanently not bookable (e.g. office-based PAYE staff). For operatives working
            elsewhere temporarily, use the inactive flag in Manage Users instead.
          </p>
        </div>
      </SettingsCard>

      <SectionLabel label="Warning types" />
      <SettingsCard>
        <div className="divide-y divide-slate-100">
          <div className="flex items-start justify-between gap-4 p-4">
            <div>
              <div className="text-sm font-semibold text-slate-900">Booking clashes</div>
              <p className="mt-1 text-xs text-slate-500">
                Flags when a person is double-booked on the same date. Operative clashes are high-urgency; manager and
                admin overlaps are medium. Each can be approved for the weekly report.
              </p>
            </div>
            <Toggle ariaLabel="Booking clashes" checked={draft.detectClashes} onChange={(value) => patch({ detectClashes: value })} />
          </div>
          <div className="flex items-start justify-between gap-4 p-4">
            <div>
              <div className="text-sm font-semibold text-slate-900">Include weekends in unbooked labour</div>
              <p className="mt-1 text-xs text-slate-500">
                Includes Saturday and Sunday when checking whether operatives are booked for every day in the window.
                Enable only if operatives regularly work weekends.
              </p>
              <p className="mt-1 text-xs italic text-slate-400">
                Does not affect clash detection — clashes follow your working week unless a weekend booking exists.
              </p>
            </div>
            <Toggle
              ariaLabel="Include weekends in unbooked labour"
              checked={draft.includeWeekendsForUnbookedLabour}
              onChange={(value) =>
                patch({
                  includeWeekendsForUnbookedLabour: value,
                  // 1.19.0: turning weekends on starts with both days on (their windows unchanged).
                  ...(value
                    ? {
                        weekendCoverage: {
                          saturday: { ...coverage.saturday, enabled: true },
                          sunday: { ...coverage.sunday, enabled: true },
                        },
                      }
                    : {}),
                })
              }
            />
          </div>
          {draft.includeWeekendsForUnbookedLabour
            ? (['saturday', 'sunday'] as const).map((day) => {
                // Rulebook 1.19.0 §4.6 (`resolveWeekendCoverageDay`): the day's toggle and "Hours to cover" window,
                // defaulting to that day's working-hours set window, else the standard day.
                const resolved = resolveWeekendCoverageDay(coverage, true, payrollToday, day)
                const label = day === 'saturday' ? 'Saturday' : 'Sunday'
                const setDay = (partial: Partial<WeekendCoverage['saturday']>) =>
                  // eslint-disable-next-line react-hooks/refs -- false positive: setDay is only called from this row's onChange handlers, never during render
                  patch({
                    weekendCoverage: {
                      ...coverage,
                      [day]: { ...coverage[day], start: resolved.start, end: resolved.end, ...partial },
                    },
                  })
                return (
                  <div key={day} className="space-y-3 p-4 pl-8">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{label}</div>
                        <p className="mt-1 text-xs text-slate-500">
                          {resolved.enabled
                            ? `Unbooked when bookings do not cover ${resolved.start}–${resolved.end}.`
                            : `${label} is not checked for unbooked labour.`}
                        </p>
                      </div>
                      <Toggle ariaLabel={label} checked={resolved.enabled} onChange={(value) => setDay({ enabled: value })} />
                    </div>
                    {resolved.enabled ? (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-xs font-medium text-slate-500">Hours to cover</span>
                        <input
                          type="time"
                          aria-label={`${label} hours to cover start`}
                          value={resolved.start}
                          onChange={(e) => setDay({ start: e.target.value })}
                          className="rounded-lg border border-slate-200 px-2 py-1 tabular-nums"
                        />
                        <span className="text-slate-400">–</span>
                        <input
                          type="time"
                          aria-label={`${label} hours to cover end`}
                          value={resolved.end}
                          onChange={(e) => setDay({ end: e.target.value })}
                          className="rounded-lg border border-slate-200 px-2 py-1 tabular-nums"
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })
            : null}
        </div>
      </SettingsCard>

      <SectionLabel label="Warning severity guide" />
      <SettingsCard>
        <div className="space-y-2.5 p-4">
          <SeverityRow
            tone="red"
            title="High"
            description="Operative booking clashes and unbooked labour. Approve a clash to note it on the weekly report."
          />
          <SeverityRow
            tone="amber"
            title="Medium"
            description="Manager and admin booking overlaps. Approve if intentional so they appear on the weekly report."
          />
          <SeverityRow
            tone="blue"
            title="Low"
            description="Materials not ordered by the company cut-off time, qualification expiry (including already expired), and unverified accounts."
          />
        </div>
      </SettingsCard>

      <SaveBar dirty={canSave} error={error}>
        <SaveButton saving={saving} saved={saved} dirty={canSave} onClick={requestSave} />
      </SaveBar>
    </div>
  )
}
