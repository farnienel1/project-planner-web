'use client'

/**
 * Rulebook 1.29.0 §25: Timesheets → Overtime, Expenses & Price Work. Every figure, state, permission and write shape
 * comes from `@/lib/canonical` (payeOvertime.ts, payePayrun.ts); this screen only passes inputs and shows results.
 *
 * Routes (one path, query params): `scope` mine | users; `user` (Users'); `section` overtime | expenses | priceWork;
 * `range` current | past | custom; `start` / `end` day keys.
 */
import { retryOwnPayRead, useOwnPayUser } from '@/lib/pay/useOwnPayUser'
import type { PayProfilesStatus } from '@/lib/pay/payProfileOverlay'
import { retryPayProfiles, usePayStatusOf } from '@/lib/pay/usePayProfilesStatus'
import {
  OWN_PAY_FAILED_MESSAGE,
  OWN_PAY_LOADING_MESSAGE,
  PAY_DETAILS_NOT_LOADED_LABEL,
  PERSON_PAY_LOADING_MESSAGE,
  PayStatusNotice,
  personPayFailedMessage,
} from '@/components/pay/PayStatusNotice'
import { typeNotChosen } from '@/lib/pay/organizationPayUser'
import { withOwnPay } from '@/lib/pay/ownPayRecord'
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  employmentTypeChangeUnread,
  BOOKING_TIME_STEP_MINUTES,
  overtimeEditableUntil,
  overtimeLineOutcomeLabel,
  payePaydayBanner,
  OVERTIME_BOOKING_UNREADABLE_MESSAGE,
  OVERTIME_NOT_THEIR_BOOKING_MESSAGE,
  isAdminOutsideOperativeMode,
  hasActiveLineManager,
  overtimeBookingFingerprint,
  overtimeFingerprintsMatch,
  overtimeBookingIsTheirs,
  overtimeChoiceAfter,
  overtimeChoiceDecision,
  overtimeChoiceView,
  overtimeGenerateReady,
  overtimeLineChoice,
  overtimeLineDetailText,
  overtimeNotificationRange,
  overtimePartLines,
  overtimePendingRequests,
  overtimeRequestLineText,
  overtimeRequestPartLines,
  overtimeReturnReady,
  overtimeSubmitLines,
  overtimeSubmitReady,
  OVERTIME_DELETE_WARNING,
  OVERTIME_GENERATE_REPORT_LABEL,
  OVERTIME_HUB_LABEL,
  OVERTIME_MINE_LABEL,
  OVERTIME_MULTIPLIER_STEPS,
  OVERTIME_NO_LINES_MESSAGE,
  OVERTIME_REPORT_OUT_OF_DATE_LABEL,
  OVERTIME_RETURN_LABEL,
  OVERTIME_SEND_FOR_APPROVAL_LABEL,
  OVERTIME_USERS_LABEL,
  PAYE_PAYDAY_NOT_SET_MESSAGE,
  canDecideOvertimeRequest,
  canEditOwnBookingOvertime,
  formatPayePayrunDay,
  organizationOvertimeMultiplier,
  overtimeCogPreview,
  overtimeCogStart,
  overtimeHubAccess,
  overtimeLinesTotal,
  overtimeStrikeOutcome,
  overtimeUserSubjects,
  payeCustomRange,
  payePastPayruns,
  payePayrunPeriod,
  payeOvertimeLines,
  payePayrunLabel,
  type OvertimeBookingInput,
  type OvertimeButtonLook,
  type OvertimeChoice,
  type OvertimeChoiceEvent,
  type OvertimeDecision,
  type OvertimeLine,
  overtimeRequestTitle,
  PAYE_PAGES_COPY,
  payePayrunPaidText,
  payeRangeText,
  savedReportTimeText,
  type OvertimeReportCheck,
  type OvertimeRequestLine,
  type OvertimeRequestRecord,
  EMPLOYMENT_TYPE_NOT_SET_LABEL,
} from '@/lib/canonical'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useOrganizationDocument, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { webJobAccessViewer } from '@/lib/access/readPlan'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { timesheetsTeamHref, TIMESHEETS_HUB_PATH } from '@/lib/timesheets/timesheetRoutes'
import {
  OvertimeApprovalRefused,
  applyDirectOvertime,
  returnOvertimeRequest,
  listenOvertimeRequests,
  saveOvertimeReport,
  sendOvertimeRequest,
  withdrawOvertimeRequest,
} from '@/lib/overtime/overtimeData'
import { earlyReportQuestion, overtimeReportGenerator, type EarlyReportQuestion } from '@/lib/overtime/reportGenerate'
import { usePersonOvertime, type PersonOvertimeInput, type SavedReport } from '@/components/overtime/usePersonOvertime'
import { Modal } from '@/components/ui'
import { CustomRangeForm, ListTile, NavBar, OVERTIME_PATH, Tile, isPaye, orgLogo, overtimeHref, personName, selfEmployedText } from '@/components/overtime/overtimeUi'
import { BriefcaseIcon, ChevronRightIcon, ClockIcon, MagnifyingGlassIcon, ReceiptPercentIcon, UserGroupIcon } from '@heroicons/react/24/solid'
import { Card, Chip, DataTable, EmptyState, IconTile, Note, PageShell, SegmentedTabs, initialsOf } from '@/components/ui/page'
import { PayeClaimsSection } from '@/components/overtime/PayeClaimsScreen'

import { namedSlotLabel } from '@/lib/scheduling/paidHours'
import { downloadPdf } from '@/lib/pdf/downloadPdf'
import { PDF_LOAD_FAILED_MESSAGE, loadExportModule } from '@/lib/pdf/loadExportModule'

// The PDF builders (pdf-lib) load only when a PDF is made.
const OVERTIME_PDF_FAILED_MESSAGE = PDF_LOAD_FAILED_MESSAGE
const buildOvertimeReportPdf: typeof import('@/lib/overtime/overtimeReportPdf').buildOvertimeReportPdf = (...args) =>
  loadExportModule(() => import('@/lib/overtime/overtimeReportPdf')).then((module) => module.buildOvertimeReportPdf(...args))

export { OVERTIME_PATH, overtimeHref }
import type { Project, User } from '@/types'
import { feedback } from '@/lib/feedbackSounds/feedback'

export function OvertimeScreen() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const scope = params.get('scope')
  const userParam = params.get('user')
  const section = params.get('section')
  const range = params.get('range')
  const start = params.get('start')
  const end = params.get('end')
  // Rulebook 1.33.0: an overtime notice opens the request's payrun (`request`, `at`; `overtimeNotificationRange`).
  const requestParam = params.get('request')
  const atParam = params.get('at')
  const { user, organization } = useAuthStore()
  const { users, loadUsers } = useOrgUserStore()
  const { operatives, managers, loadOperatives } = useOperativeStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const { data: orgDoc, loaded: orgLoaded } = useOrganizationDocument()
  const timeZone = useOrganizationTimeZone()
  const todayKey = dayKeyInZone(new Date(), timeZone)

  useEffect(() => {
    if (!organization?.id) return
    loadUsers(organization.id)
    loadOperatives(organization.id)
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
  }, [organization?.id, loadUsers, loadOperatives, loadProjects, loadSmallWorks])

  const roster = useMemo(() => rulebookRoster(users), [users])
  // Pay strip: the viewer's own employment type is pay data — from their own pay profile (`useOwnPayUser`).
  const ownPay = useOwnPayUser()
  // Review #342 item 7: each person's employment type is pay data — known only once their pay was read.
  const readPayStatusOf = usePayStatusOf(organization?.id)
  // As User Timesheets: a change of employment type whose day is on no calendar leaves their type unknown.
  const payStatusOf = useCallback((row: User) => (employmentTypeChangeUnread(row) ? 'failed' : readPayStatusOf(row)), [readPayStatusOf])
  const viewer = useMemo(
    () => (user ? rulebookPerson(withOwnPay(users.find((row) => row.id === user.id) || user, ownPay), users) : null),
    [user, users, ownPay]
  )
  const access = overtimeHubAccess({ viewer, roster })
  const subjectIds = useMemo(() => (viewer ? overtimeUserSubjects(viewer, roster) : []), [viewer, roster])
  // Rulebook 1.32.0 §4.5: the PAYE payday banner while none is set (admins are told where to set it).
  const paydayBanner = payePaydayBanner({ organization: orgDoc, loaded: orgLoaded, viewerIsAdmin: Boolean(viewer && isAdminOutsideOperativeMode(viewer)) })

  if (!user || !organization) return null
  const here = { scope, user: userParam, section, range }

  if (!scope) {
    return (
      <PageShell>
        <NavBar eyebrow="Timesheets" title={OVERTIME_HUB_LABEL} back={{ label: 'Timesheets', href: TIMESHEETS_HUB_PATH }} />
        {paydayBanner ? <Note tone="amber">{paydayBanner}</Note> : null}
        {!access.showButton ? <Note tone="info">This section is for PAYE staff, admins and line managers.</Note> : null}
        <div className="pu-gridAuto">
          {access.mine ? <Tile tone="amber" icon={<ClockIcon />} title={OVERTIME_MINE_LABEL} subtitle="Your overtime, expenses and price work as PAYE." onClick={() => router.push(overtimeHref({ scope: 'mine' }))} /> : null}
          {access.users ? (
            <Tile
              tone="purple"
              icon={<UserGroupIcon />}
              title={OVERTIME_USERS_LABEL}
              subtitle={access.mine ? 'The people you manage.' : 'Everyone you can see. Read-only except approvals.'}
              onClick={() => router.push(overtimeHref({ scope: 'users' }))}
            />
          ) : null}
        </div>
      </PageShell>
    )
  }

  const mine = scope === 'mine'
  if (!mine && !access.users) {
    return <PageShell><Note tone="info">Users&apos; overtime is for admins and line managers.</Note></PageShell>
  }
  // Review #342 item 3: never decide "is for PAYE staff" from the stripped record while own pay is loading or failed.
  if (mine && ownPay.status !== 'ready') {
    return (
      <PageShell>
        <PayStatusNotice status={ownPay.status} loadingMessage={OWN_PAY_LOADING_MESSAGE} failedMessage={OWN_PAY_FAILED_MESSAGE} onRetry={retryOwnPayRead} />
      </PageShell>
    )
  }
  if (mine && !access.mine) {
    return <PageShell><Note tone="info">My Overtime, Expenses &amp; Price Work is for PAYE staff.</Note></PageShell>
  }

  if (!mine && !userParam) {
    return (
      <PageShell>
        <NavBar title={OVERTIME_USERS_LABEL} back={{ label: OVERTIME_HUB_LABEL, href: overtimeHref({}) }} />
        <UsersList
          users={users.filter((row) => subjectIds.includes(row.id))}
          payStatusOf={payStatusOf}
          onOpen={(id) => router.push(overtimeHref({ scope: 'users', user: id }))} />
      </PageShell>
    )
  }

  const subject = mine ? withOwnPay(users.find((row) => row.id === user.id) || user, ownPay) : users.find((row) => row.id === userParam)
  if (!subject || (!mine && !subjectIds.includes(subject.id))) {
    return <PageShell><Note tone="info">{users.length === 0 ? 'Loading…' : 'This person is not one you can see here.'}</Note></PageShell>
  }
  // Review #342 item 7: someone else's overtime, price work and expenses depend on their employment type — while
  // their pay is loading or could not be read, say so (with Retry) instead of the stripped record's answer.
  const subjectPayStatus = mine ? 'ready' : payStatusOf(subject)
  if (subjectPayStatus !== 'ready') {
    return (
      <PageShell>
        <PayStatusNotice
          status={subjectPayStatus}
          loadingMessage={PERSON_PAY_LOADING_MESSAGE}
          failedMessage={personPayFailedMessage(personName(subject))}
          onRetry={() => retryPayProfiles(organization.id, 'ready')}
        />
      </PageShell>
    )
  }
  const baseTitle = mine ? OVERTIME_MINE_LABEL : personName(subject)
  const upHref = mine ? overtimeHref({}) : overtimeHref({ scope: 'users' })

  if (!section) {
    return (
      <PageShell>
        <NavBar
          eyebrow={mine ? OVERTIME_HUB_LABEL : OVERTIME_USERS_LABEL}
          title={
            mine ? (
              baseTitle
            ) : (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <IconTile tone="blue" round>{initialsOf(baseTitle)}</IconTile>
                {baseTitle}
              </span>
            )
          }
          back={{ label: mine ? OVERTIME_HUB_LABEL : OVERTIME_USERS_LABEL, href: upHref }}
        />
        <div className="pu-grid3">
          <Tile tone="amber" icon={<ClockIcon />} title="Overtime" onClick={() => router.push(overtimeHref({ ...here, section: 'overtime' }))} />
          <Tile tone="green" icon={<ReceiptPercentIcon />} title="Expenses" onClick={() => router.push(overtimeHref({ ...here, section: 'expenses' }))} />
          <Tile tone="purple" icon={<BriefcaseIcon />} title="Price work" onClick={() => router.push(overtimeHref({ ...here, section: 'priceWork' }))} />
        </div>
      </PageShell>
    )
  }

  const sectionBack = { label: baseTitle, href: overtimeHref({ scope, user: userParam }) }
  if (section === 'expenses' || section === 'priceWork') {
    // Rulebook 1.30.0 §26: PAYE price work and expenses (self-employed: their timesheet entries, read-only).
    return (
      <PayeClaimsSection
        kind={section === 'expenses' ? 'expense' : 'priceWork'}
        mine={mine}
        subject={subject}
        viewerUser={user}
        users={users}
        organizationId={organization.id}
        orgDoc={orgDoc}
        orgLoaded={orgLoaded}
        companyName={String(orgDoc?.name ?? organization.name ?? '')}
        timeZone={timeZone}
        todayKey={todayKey}
        here={{ scope, user: userParam, section }}
        range={range}
        start={start}
        end={end}
        sectionBack={sectionBack}
      />
    )
  }
  if (section !== 'overtime') return <PageShell><Note tone="info">Unknown section.</Note></PageShell>

  if (!mine && !isPaye(subject)) {
    return (
      <PageShell>
        <NavBar title="Overtime" back={sectionBack} />
        <Note tone="info">
          {selfEmployedText(organization?.id, subject)}: their overtime is on their timesheet.{' '}
          <a className="pu-link" href={timesheetsTeamHref({ user: subject.id })}>Open User Timesheets</a>
        </Note>
      </PageShell>
    )
  }

  const overtimeBack = { label: 'Overtime', href: overtimeHref({ scope, user: userParam, section: 'overtime' }) }
  const current = payePayrunPeriod(orgDoc, todayKey)

  if (!range && (requestParam || atParam)) {
    return (
      <OvertimeLinkResolver
        organizationId={organization.id}
        subjectId={subject.id}
        orgDoc={orgDoc}
        orgLoaded={orgLoaded}
        todayKey={todayKey}
        requestId={requestParam}
        dayKey={atParam}
        onResolve={(target) => router.replace(overtimeHref({ ...here, ...target }))}
      />
    )
  }

  if (!range) {
    return (
      <PageShell>
        <NavBar title="Overtime" back={sectionBack}>
          <Note tone="dark">{!orgLoaded ? 'Loading…' : current ? payePayrunLabel(current) : PAYE_PAYDAY_NOT_SET_MESSAGE}</Note>
        </NavBar>
        <div className="pu-grid3">
          <Tile tone="blue" title={PAYE_PAGES_COPY.currentPayrun} disabled={!current} onClick={() => router.push(overtimeHref({ ...here, range: 'current' }))} />
          <Tile tone="slate" title={PAYE_PAGES_COPY.pastPayruns} disabled={!current && payePastPayruns(orgDoc, todayKey).length === 0} onClick={() => router.push(overtimeHref({ ...here, range: 'past' }))} />
          <Tile tone="purple" title={PAYE_PAGES_COPY.customRange} onClick={() => router.push(overtimeHref({ ...here, range: 'custom' }))} />
        </div>
        <PendingRequests
          organizationId={organization.id}
          subjectId={subject.id}
          onOpen={(request) => router.push(overtimeHref({ ...here, range: 'custom', start: request.rangeStart, end: request.rangeEnd }))}
        />
      </PageShell>
    )
  }

  if (range === 'past' && !(start && end)) {
    const past = payePastPayruns(orgDoc, todayKey)
    return (
      <PageShell>
        <NavBar title={PAYE_PAGES_COPY.pastPayruns} back={overtimeBack} />
        {past.length === 0 ? <Note tone="info">{current ? PAYE_PAGES_COPY.noPastPayruns : PAYE_PAYDAY_NOT_SET_MESSAGE}</Note> : null}
        {past.length > 0 ? (
          <Card>
            <div className="pu-list">
              {past.map((run) => (
                <ListTile
                  key={run.start}
                  title={payeRangeText(run)}
                  subtitle={payePayrunPaidText(run.payDate)}
                  onClick={() => router.push(overtimeHref({ ...here, start: run.start, end: run.end }))}
                />
              ))}
            </div>
          </Card>
        ) : null}
        <SavedReports
          organizationId={organization.id}
          orgDoc={orgDoc}
          orgLoaded={orgLoaded}
          timeZone={timeZone}
          logoUrl={orgLogo(orgDoc)}
          subject={subject}
          users={users}
          operatives={operatives}
          jobs={[...projects, ...smallWorks]}
        />
      </PageShell>
    )
  }

  if (range === 'custom' && !(start && end)) {
    return (
      <PageShell>
        <NavBar title={PAYE_PAGES_COPY.customRange} back={overtimeBack} />
        <CustomRangeForm page="overtime" onView={(a, b) => router.push(overtimeHref({ ...here, start: a, end: b }))} />
      </PageShell>
    )
  }

  const window = range === 'current' ? (current ? { start: current.start, end: current.end } : null) : payeCustomRange(start, end)
  if (!window) {
    return (
      <PageShell>
        <NavBar title="Overtime" back={overtimeBack} />
        <Note tone="amber">{PAYE_PAYDAY_NOT_SET_MESSAGE}</Note>
      </PageShell>
    )
  }

  return (
    <PageShell key={pathname}>
      <NavBar
        title={`Overtime · ${payeRangeText(window)}`}
        back={range === 'past' ? { label: PAYE_PAGES_COPY.pastPayruns, href: overtimeHref({ ...here, range: 'past' }) } : overtimeBack}
      />
      <OvertimeLines
        organizationId={organization.id}
        companyName={String(orgDoc?.name ?? organization.name ?? '')}
        logoUrl={orgLogo(orgDoc)}
        orgDoc={orgDoc}
        orgLoaded={orgLoaded}
        timeZone={timeZone}
        todayKey={todayKey}
        viewerUser={user}
        subject={subject}
        mode={mine ? 'mine' : 'review'}
        range={window}
        users={users}
        operatives={operatives}
        managers={managers}
        jobs={[...projects, ...smallWorks]}
      />
    </PageShell>
  )
}

/** Rulebook 1.33.0: turns an overtime notice's request id / day into the payrun to open (`overtimeNotificationRange`). */
function OvertimeLinkResolver(props: {
  organizationId: string
  subjectId: string
  orgDoc: Record<string, unknown> | null
  orgLoaded: boolean
  todayKey: string
  requestId: string | null
  dayKey: string | null
  onResolve: (target: { range: string; start?: string; end?: string }) => void
}) {
  const [requests, setRequests] = useState<OvertimeRequestRecord[] | null>(null)
  const { organizationId, subjectId, orgDoc, orgLoaded, todayKey, requestId, dayKey, onResolve } = props
  useEffect(() => listenOvertimeRequests(organizationId, subjectId, setRequests, () => setRequests([])), [organizationId, subjectId])
  useEffect(() => {
    if (!orgLoaded || requests == null) return
    const request = requestId ? requests.find((row) => row.id.toLowerCase() === requestId.toLowerCase()) : undefined
    const target = overtimeNotificationRange({
      organization: orgDoc ?? {},
      todayKey,
      rangeStart: request?.rangeStart ?? null,
      rangeEnd: request?.rangeEnd ?? null,
      dayKey,
    })
    if (!target) onResolve({ range: '' })
    else if (target.range === 'current') onResolve({ range: 'current' })
    else onResolve({ range: target.range, start: target.start, end: target.end })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgLoaded, requests, requestId, dayKey, todayKey])
  return <p className="pu-muted">Opening overtime…</p>
}

/** Pending overtime requests of the person, each opening its range (the request push lands here). */
function PendingRequests({ organizationId, subjectId, onOpen }: { organizationId: string; subjectId: string; onOpen: (request: OvertimeRequestRecord) => void }) {
  const [requests, setRequests] = useState<OvertimeRequestRecord[]>([])
  useEffect(() => listenOvertimeRequests(organizationId, subjectId, setRequests, () => setRequests([])), [organizationId, subjectId])
  const pending = overtimePendingRequests(requests)
  if (pending.length === 0) return null
  return (
    <Card title={PAYE_PAGES_COPY.waitingForApproval} count={pending.length}>
      <div className="pu-list">
        {pending.map((request) => (
          <ListTile
            key={request.id}
            title={overtimeRequestTitle({ start: request.rangeStart, end: request.rangeEnd })}
            subtitle={`${request.lines.length} line(s)`}
            onClick={() => onOpen(request)}
          />
        ))}
      </div>
    </Card>
  )
}

function UsersList({
  users,
  onOpen,
  payStatusOf,
}: {
  users: User[]
  onOpen: (id: string) => void
  payStatusOf: (row: User) => PayProfilesStatus
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'paye' | 'self'>('all')
  // Review #342 item 7: a person whose pay is not known is in neither the PAYE nor the self-employed filter.
  // Nor is one whose type nobody has chosen here (`typeNotChosen`): their chip reads "Not set".
  const organizationId = useAuthStore((state) => state.organization?.id)
  const notChosen = (row: User) => typeNotChosen(organizationId, row)
  const rows = users
    .filter((row) => (filter === 'all' ? true : payStatusOf(row) !== 'ready' ? false : filter === 'paye' ? isPaye(row) : !isPaye(row) && !notChosen(row)))
    .filter((row) => personName(row).toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => personName(a).localeCompare(personName(b)))
  return (
    <Card>
      <div className="pu-toolbar">
        <label className="pu-field">
          <MagnifyingGlassIcon width={16} height={16} aria-hidden="true" />
          <input placeholder="Search people" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search people" />
        </label>
        <SegmentedTabs
          ariaLabel="Employment type"
          items={[
            { id: 'all', label: 'Everyone' },
            { id: 'paye', label: 'PAYE' },
            { id: 'self', label: 'Self-employed' },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </div>
      {rows.length === 0 ? <EmptyState title="Nobody to show." /> : null}
      {rows.length > 0 ? (
        <DataTable
          columns={[
            { key: 'person', label: 'Person' },
            { key: 'type', label: 'Employment type' },
            { key: 'open', label: 'Open', srOnly: true },
          ]}
        >
          {rows.map((row) => (
            <tr key={row.id} className="click" onClick={() => onOpen(row.id)}>
              <td>
                <span className="pu-who">
                  <IconTile tone={payStatusOf(row) !== 'ready' ? 'slate' : isPaye(row) ? 'slate' : 'amber'} size="sm" round>
                    {initialsOf(personName(row))}
                  </IconTile>
                  <span>
                    <button
                      type="button"
                      className="pu-rowbtn"
                      onClick={(event) => {
                        event.stopPropagation()
                        onOpen(row.id)
                      }}
                    >
                      <b>{personName(row)}</b>
                    </button>
                  </span>
                </span>
              </td>
              <td>
                {payStatusOf(row) === 'ready' ? (
                  <Chip tone={isPaye(row) || notChosen(row) ? 'slate' : 'amber'}>
                    {isPaye(row) ? 'PAYE' : notChosen(row) ? EMPLOYMENT_TYPE_NOT_SET_LABEL : 'Self-employed'}
                  </Chip>
                ) : payStatusOf(row) === 'loading' ? (
                  <Chip tone="slate">Loading…</Chip>
                ) : (
                  <Chip tone="red">{PAY_DETAILS_NOT_LOADED_LABEL}</Chip>
                )}
              </td>
              <td className="actions">
                <ChevronRightIcon width={16} height={16} aria-hidden="true" style={{ color: 'var(--pu-muted)' }} />
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </Card>
  )
}

/** "24 Nov 2026, 14:05 · Download PDF"; while the bookings are being read the download waits ("Checking for changes…"). */
function savedReportLine(report: SavedReport, check: OvertimeReportCheck, timeZone: string): string {
  const made = savedReportTimeText({ generatedAtMs: report.generatedAtMs, timeZone }) || PAYE_PAGES_COPY.savedReportSaving
  return `${made} · ${check === 'checking' ? PAYE_PAGES_COPY.savedReportChecking : 'Download PDF'}`
}

function OutOfDatePill({ check }: { check: OvertimeReportCheck }) {
  return check === 'outOfDate' ? <span className="pill" data-hue="warn">{OVERTIME_REPORT_OUT_OF_DATE_LABEL}</span> : null
}

function SavedReports(props: PersonOvertimeInput) {
  const { reports, reportsFailed, checkReport, reportPdfOptions } = usePersonOvertime(props)
  const [pdfError, setPdfError] = useState<string | null>(null)
  if (reportsFailed) return <Note tone="red">{PAYE_PAGES_COPY.savedReportsFailed}</Note>
  if (reports.length === 0) return null
  const rows = reports.map((report) => ({ report, check: checkReport(report) }))
  return (
    <Card title={PAYE_PAGES_COPY.savedOvertimeReports} count={reports.length}>
      {rows.some((row) => row.check === 'unread') ? <Note tone="amber">{PAYE_PAGES_COPY.savedReportsUnchecked}</Note> : null}
      {pdfError ? <p role="alert" className="banner" data-hue="warn">{pdfError}</p> : null}
      <div className="pu-list">
      {rows.map(({ report, check }) => (
        <button
          key={report.id}
          type="button"
          className="pu-item"
          disabled={check === 'checking'}
          onClick={() => {
            setPdfError(null)
            void buildOvertimeReportPdf(report, reportPdfOptions(report))
              .then((bytes) => downloadPdf(bytes, `overtime-${report.rangeStart}-${report.rangeEnd}.pdf`))
              .catch(() => setPdfError(OVERTIME_PDF_FAILED_MESSAGE))
          }}
        >
          <span className="grow">
            <b>
              {payeRangeText({ start: report.rangeStart, end: report.rangeEnd })}
            </b>{' '}
            <OutOfDatePill check={check} />
            <span className="pu-sub">
              {report.totals.overtimeHours}h overtime · {savedReportLine(report, check, props.timeZone)}
            </span>
          </span>
        </button>
      ))}
      </div>
    </Card>
  )
}

function lookClass(look: OvertimeButtonLook, hue: 'green' | 'red' | 'blue'): CSSProperties {
  if (look === 'filled') return { background: `var(--${hue}, ${hue === 'green' ? '#16a34a' : hue === 'red' ? '#dc2626' : '#2563eb'})`, color: '#fff' }
  if (look === 'grey') return { opacity: 0.45 }
  return {}
}

/** ✕ ✓ ⚙ for one line, drawn from `overtimeChoiceView` (rulebook 1.33.0). */
function ChoiceButtons(props: {
  view: ReturnType<typeof overtimeChoiceView>
  disabled: boolean
  role: 'person' | 'decider'
  onCross: () => void
  onTick: () => void
  onCog: () => void
}) {
  const { view } = props
  return (
    <span className="row" style={{ gap: 6, marginLeft: 'auto' }}>
      <button
        type="button"
        className="pu-btn sm"
        style={lookClass(view.cross, 'red')}
        aria-pressed={view.cross === 'filled'}
        aria-label={props.role === 'person' ? "I didn't work these overtime hours" : 'Decline this line'}
        disabled={props.disabled}
        onClick={props.onCross}
      >
        ✕
      </button>
      <button
        type="button"
        className="pu-btn sm"
        style={lookClass(view.tick, 'green')}
        aria-pressed={view.tick === 'filled'}
        aria-label={props.role === 'person' ? 'Confirm this line' : 'Approve this line'}
        disabled={props.disabled}
        onClick={props.onTick}
      >
        ✓
      </button>
      <button
        type="button"
        className="pu-btn sm"
        style={lookClass(view.cog, 'blue')}
        aria-pressed={view.cog === 'filled'}
        aria-label="Change start, finish or rate"
        disabled={props.disabled}
        onClick={props.onCog}
      >
        ⚙
      </button>
    </span>
  )
}

function stateHue(state: OvertimeLine['state']): string {
  if (state === 'returnedApproved' || state === 'returnedChanged' || state === 'confirmed') return 'green'
  if (state === 'returnedDeclined' || state === 'deleted' || state === 'cancelled') return 'red'
  if (state === 'needsReview' || state === 'reopened' || state === 'changedSinceRequest') return 'warn'
  return 'blue'
}

function OvertimeLines(props: PersonOvertimeInput & {
  companyName: string
  todayKey: string
  viewerUser: User
  mode: 'mine' | 'review'
  range: { start: string; end: string }
  managers: ReturnType<typeof useOperativeStore.getState>['managers']
}) {
  const { organizationId, orgDoc, timeZone, subject, users, range } = props
  const organization = useMemo(() => orgDoc ?? {}, [orgDoc])
  const { roster, subjectPerson, operativeIds, bookings, reviews, requests, reports, reportsState, readReportsAgain, loadError, checkReport, reportPdfOptions } = usePersonOvertime(props)
  // Rulebook 1.32.0 (option 2): ✓ ✕ ⚙ up to the end of the current PAYE payrun.
  const editableUntilKey = useMemo(() => overtimeEditableUntil(orgDoc ?? {}, props.todayKey), [orgDoc, props.todayKey])
  const hasLineManager = useMemo(() => hasActiveLineManager(subjectPerson as never, roster as never), [subjectPerson, roster])
  const names = useMemo(() => Object.fromEntries(users.map((row) => [row.id, personName(row)])), [users])
  const jobRows = useMemo(() => props.jobs.map((job) => ({ id: job.id, jobNumber: job.jobNumber, jobName: job.siteName })), [props.jobs])
  // Rulebook 1.33.0 (Q-A7): the person's ✓ ✕ ⚙ before sending, and the decider's before returning, stay on this screen.
  const [choices, setChoices] = useState<Record<string, OvertimeChoice>>({})
  const [deciderChoices, setDeciderChoices] = useState<Record<string, OvertimeChoice>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [cog, setCog] = useState<{ booking: OvertimeBookingInput; target: 'choice' | 'direct' | 'decision'; requestLine?: OvertimeRequestLine } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<{ summary: string; run: () => void } | null>(null)
  // 1.194.2: "This period hasn't ended yet" (`overtimeReportEarlyWarning`), before a report made while its range runs.
  const [generator] = useState(overtimeReportGenerator)
  const [asked, setAsked] = useState<EarlyReportQuestion | null>(null)
  const reportAbout = `${subject.id}/${range.start}/${range.end}`
  // Left open past midnight, "Current PAYE payrun" can become the next one: the question about the old one closes.
  const early = earlyReportQuestion(asked, reportAbout)

  const lines = useMemo(
    () => payeOvertimeLines({ personIds: operativeIds, bookings, organization, timeZone, range, reviews, requests, names, jobs: jobRows }),
    [operativeIds, bookings, organization, timeZone, range, reviews, requests, names, jobRows]
  )
  const bookingById = useMemo(() => new Map(bookings.map((row) => [row.id.toLowerCase(), row])), [bookings])
  const pending = overtimePendingRequests(requests, range)
  const rangeReports = reports.filter((row) => row.rangeStart === range.start && row.rangeEnd === range.end)
  const viewerAccess = webJobAccessViewer(props.viewerUser)
  const jobFor = (id: string | null) => props.jobs.find((job) => id && job.id.toLowerCase() === id.toLowerCase()) ?? null

  const editMode = (line: OvertimeLine) => {
    if (props.mode !== 'mine' || line.state === 'cancelled' || line.state === 'deleted') return 'none' as const
    const job = jobFor(line.jobId)
    return canEditOwnBookingOvertime({
      viewer: viewerAccess,
      isPaye: true,
      booking:
        line.collection === 'managerSiteBookings'
          ? { collection: 'managerSiteBookings', userId: subject.id, locationType: line.jobId ? 'project' : 'office', locationId: line.jobId, dayKey: line.dayKey }
          : { collection: 'bookings', projectId: line.jobId, dayKey: line.dayKey },
      job: job as unknown as Record<string, unknown> | null,
      managers: props.managers as never,
      todayKey: props.todayKey,
      editableUntilKey,
      // 1.32.0: a request when the person has a line manager; direct when none or the Super Admin.
      person: subjectPerson,
      roster,
    })
  }
  const requestLines = lines.filter((line) => editMode(line) === 'request')
  const anyRequestLines = requestLines.length > 0
  // Rulebook 1.33.0 button readiness: Send for approval and Generate overtime report.
  const submit = overtimeSubmitReady({ lines: requestLines, choices })
  const generate = overtimeGenerateReady({ lines, hasLineManager, choices, reports: rangeReports, reportsState })

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setMessage(null)
    try {
      await work()
    } catch (e) {
      setMessage(e instanceof OvertimeApprovalRefused || e instanceof Error ? e.message : 'Something went wrong.')
      feedback('actionRefused')
    } finally {
      setBusy(false)
    }
  }

  const direct = (booking: OvertimeBookingInput, action: OvertimeDecision) =>
    run(async () => {
      const ok = await applyDirectOvertime({ organizationId, booking, action, organization, timeZone, person: subject, users, job: jobFor(booking.jobId ?? null) })
      if (!ok) setMessage('That change is not allowed on this booking.')
      feedback(ok ? 'timesheetSaved' : 'actionRefused')
    })

  /** The person's red X: warn before an all-overtime booking is removed (`OVERTIME_DELETE_WARNING`). */
  const strike = (booking: OvertimeBookingInput, apply: () => void) => {
    const outcome = overtimeStrikeOutcome({ booking, organization, timeZone })
    if (outcome.kind === 'notAllowed') return setMessage(outcome.message)
    if (outcome.kind === 'none') return setMessage('Nothing on this booking is outside the working day.')
    if (outcome.kind === 'delete') return setConfirmDelete({ summary: outcome.warning.summary, run: apply })
    apply()
  }

  const choose = (line: OvertimeLine, event: OvertimeChoiceEvent) =>
    setChoices((current) => ({ ...current, [line.bookingId]: overtimeChoiceAfter(overtimeLineChoice(line, current), event) }))

  const onTick = (line: OvertimeLine, booking: OvertimeBookingInput) => {
    const mode = editMode(line)
    if (mode === 'direct') void direct(booking, { action: 'approve' })
    else if (mode === 'request') choose(line, { kind: 'tick' })
  }
  const onCross = (line: OvertimeLine, booking: OvertimeBookingInput) => {
    const mode = editMode(line)
    if (mode === 'direct') strike(booking, () => void direct(booking, { action: 'strike' }))
    else if (mode === 'request') {
      const current = overtimeLineChoice(line, choices)
      // Clearing a ✕ needs no warning; setting one on an all-overtime day does.
      if (current?.mark === 'cross') choose(line, { kind: 'cross' })
      else strike(booking, () => choose(line, { kind: 'cross' }))
    }
  }

  const sendForApproval = () =>
    run(async () => {
      const built = overtimeSubmitLines({ lines: requestLines, choices, bookings, organization, timeZone, personIds: operativeIds })
      if (built.lines.length === 0) {
        setMessage(submit.message ?? OVERTIME_NO_LINES_MESSAGE)
        return
      }
      await sendOvertimeRequest({ organizationId, requester: subject, users, rangeStart: range.start, rangeEnd: range.end, lines: built.lines, existing: requests, personIds: operativeIds, bookings })
      setChoices({})
      setMessage('Sent for approval.')
      // Owner decision 2: "Send for approval" plays the sent sound.
      feedback('overtimeSent')
    })

  const generateReport = () =>
    run(async () => {
      const saved = await saveOvertimeReport({ organizationId, person: subject, companyName: props.companyName, rangeStart: range.start, rangeEnd: range.end, lines })
      const bytes = await buildOvertimeReportPdf(saved, reportPdfOptions(saved))
      downloadPdf(bytes, `overtime-${range.start}-${range.end}.pdf`)
      setMessage('Report saved and downloaded. Send it to payroll yourself.')
      feedback('timesheetSaved')
    })

  const canDecide = props.mode === 'review' && canDecideOvertimeRequest(rulebookPerson(props.viewerUser, users), subjectPerson, roster)

  return (
    <div className="stack" style={{ gap: 12 }}>
      {loadError ? <Note tone="amber">Some overtime data could not be loaded: {loadError}</Note> : null}
      {lines.length === 0 ? <Card><EmptyState tile={<IconTile tone="amber" size="lg"><ClockIcon /></IconTile>} title={OVERTIME_NO_LINES_MESSAGE} /></Card> : null}
      {lines.map((line) => {
        const booking = bookingById.get(line.bookingId.toLowerCase())
        const mode = editMode(line)
        const choice = mode === 'request' ? overtimeLineChoice(line, choices) : null
        const view = booking && choice ? overtimeChoiceView({ choice, booking, organization, timeZone, role: 'person' }) : null
        const locked = line.state === 'waiting'
        const struck = line.state === 'cancelled' || line.state === 'deleted' || line.state === 'returnedDeclined'
        return (
          <div key={`${line.collection}/${line.bookingId}`} className="pu-card pu-pad" style={{ opacity: line.state === 'cancelled' || line.state === 'deleted' ? 0.6 : 1 }}>
            <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <b style={{ textDecoration: line.state === 'cancelled' || line.state === 'deleted' ? 'line-through' : 'none' }}>{line.title}</b>
                <div className="pu-sub">
                  {overtimeLineDetailText(line, namedSlotLabel(line.timeSlot))}
                </div>
                {overtimePartLines(line.figures).map((part) => (
                  <div key={part} className="small" style={{ textDecoration: view?.figureStruck || struck ? 'line-through' : 'none' }}>{part}</div>
                ))}
              </div>
              <div style={{ textAlign: 'right' }}>
                {line.figures ? (
                  <div style={{ textDecoration: view?.figureStruck || struck ? 'line-through' : 'none', color: struck || view?.figureStruck ? 'var(--red)' : undefined }}>
                    {line.figures.text}
                  </div>
                ) : (
                  <div style={{ textDecoration: 'line-through' }}>0h</div>
                )}
                {view?.newFigure ? <div><b>{view.newFigure}</b></div> : null}
              </div>
            </div>
            <div className="row" style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
              <span className="pill" data-hue={stateHue(line.state)}>{line.stateLabel}</span>
              {view?.label && !locked && line.state !== 'returnedApproved' && line.state !== 'returnedChanged' && line.state !== 'returnedDeclined' ? (
                <span className="pill">{view.label} (not sent)</span>
              ) : null}
              {view?.label && !locked && (line.state === 'returnedApproved' || line.state === 'returnedChanged' || line.state === 'returnedDeclined') && submit.bookingIds.includes(line.bookingId) ? (
                <span className="pill">{view.label} (not sent)</span>
              ) : null}
              {booking && mode === 'direct' ? (
                <ChoiceButtons
                  view={overtimeChoiceView({ choice: null, booking, organization, timeZone, role: 'person' })}
                  disabled={busy}
                  role="person"
                  onCross={() => onCross(line, booking)}
                  onTick={() => onTick(line, booking)}
                  onCog={() => setCog({ booking, target: 'direct' })}
                />
              ) : null}
              {booking && mode === 'request' && view ? (
                <ChoiceButtons
                  view={view}
                  disabled={busy || locked}
                  role="person"
                  onCross={() => onCross(line, booking)}
                  onTick={() => onTick(line, booking)}
                  onCog={() => setCog({ booking, target: 'choice' })}
                />
              ) : null}
            </div>
          </div>
        )
      })}
      {lines.length > 0 ? <p className="small"><b>Total overtime: {overtimeLinesTotal(lines)}h</b></p> : null}

      {props.mode === 'review'
        ? pending.map((request) => (
            <RequestReview
              key={request.id}
              request={request}
              bookingById={bookingById}
              organization={organization}
              timeZone={timeZone}
              canDecide={canDecide}
              choices={deciderChoices}
              setChoices={setDeciderChoices}
              busy={busy}
              requesterIds={operativeIds}
              onCog={(booking, requestLine) => setCog({ booking, target: 'decision', requestLine })}
              onReturn={(decisions) =>
                run(async () => {
                  const result = await returnOvertimeRequest({
                    organizationId,
                    requestId: request.id,
                    decisions,
                    organization,
                    timeZone,
                    decider: props.viewerUser,
                    requester: subject,
                    users,
                    requesterIds: operativeIds,
                  })
                  setDeciderChoices({})
                  // Rulebook 1.33.0 `overtimeReturnMessage`: "Returned 5 lines. …".
                  setMessage(result.message)
                  // Owner decision 2: "Return overtime" plays the approved sound.
                  feedback('overtimeReturned')
                })
              }
            />
          ))
        : null}

      {props.mode === 'mine' ? (
        <div className="stack" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            {anyRequestLines ? (
              <button
                type="button"
                className="pu-btn primary"
                style={submit.ready ? { background: 'var(--green, #16a34a)' } : undefined}
                disabled={busy || !submit.ready}
                onClick={() => void sendForApproval()}
              >
                {OVERTIME_SEND_FOR_APPROVAL_LABEL}
              </button>
            ) : null}
            <button
              type="button"
              className="pu-btn primary"
              style={generate.ready ? { background: 'var(--green, #16a34a)' } : undefined}
              disabled={busy || !generate.ready}
              onClick={() => setAsked(generator.press({ about: reportAbout, rangeEnd: range.end, todayKey: dayKeyInZone(new Date(), timeZone) }, generateReport))}
            >
              {OVERTIME_GENERATE_REPORT_LABEL}
            </button>
            {pending.map((request) => (
              <button key={request.id} type="button" className="pu-btn" disabled={busy} onClick={() => void run(() => withdrawOvertimeRequest(organizationId, request))}>
                Withdraw request ({formatPayePayrunDay(request.rangeStart)} – {formatPayePayrunDay(request.rangeEnd)})
              </button>
            ))}
          </div>
          {anyRequestLines && !submit.ready && submit.message && lines.length > 0 ? <p className="pu-sub">{submit.message}</p> : null}
          {!generate.ready && generate.message && lines.length > 0 ? <p className="pu-sub">{generate.message}</p> : null}
          {generate.retry ? (
            <button type="button" className="pu-btn" onClick={readReportsAgain}>
              Try again
            </button>
          ) : null}
        </div>
      ) : null}
      {message ? <p className="small">{message}</p> : null}

      {rangeReports.length > 0 ? (
        <div className="stack" style={{ gap: 8 }}>
          <p className="pu-label">{PAYE_PAGES_COPY.savedReportsForRange}</p>
          {rangeReports.some((report) => checkReport(report) === 'unread') ? <Note tone="amber">{PAYE_PAGES_COPY.savedReportsUnchecked}</Note> : null}
          {rangeReports.map((report) => {
            const check = checkReport(report)
            return (
              <button
                key={report.id}
                type="button"
                className="pu-card pu-pad pu-clickcard"
                style={{ border: 0, textAlign: 'left' }}
                disabled={check === 'checking'}
                onClick={() => {
                  setMessage(null)
                  void buildOvertimeReportPdf(report, reportPdfOptions(report))
                    .then((bytes) => downloadPdf(bytes, `overtime-${report.rangeStart}-${report.rangeEnd}.pdf`))
                    .catch(() => setMessage(OVERTIME_PDF_FAILED_MESSAGE))
                }}
              >
                <b>{report.totals.overtimeHours}h overtime</b>{' '}
                <OutOfDatePill check={check} />
                <div className="pu-sub">{savedReportLine(report, check, timeZone)}</div>
              </button>
            )
          })}
        </div>
      ) : null}

      {cog ? (
        <CogDialog
          booking={cog.booking}
          requestLine={cog.requestLine}
          organization={organization}
          timeZone={timeZone}
          onClose={() => setCog(null)}
          onSave={(edit) => {
            const target = cog.target
            const { booking, requestLine } = cog
            setCog(null)
            if (target === 'direct') void direct(booking, { action: 'edit', ...edit })
            else if (target === 'choice') {
              const line = lines.find((row) => row.bookingId.toLowerCase() === booking.id.toLowerCase())
              if (line) choose(line, { kind: 'cog', booking, ...edit })
            } else {
              setDeciderChoices((d) => ({ ...d, [booking.id]: overtimeChoiceAfter(d[booking.id], { kind: 'cog', booking, requestLine, ...edit }) }))
            }
          }}
        />
      ) : null}
      {early ? (
        <Modal
          open
          title={early.title}
          onClose={() => setAsked(null)}
          footer={
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="pu-btn" onClick={() => setAsked(null)}>
                {early.cancel}
              </button>
              <button
                type="button"
                className="pu-btn primary"
                disabled={busy || !generate.ready}
                onClick={() => {
                  setAsked(null)
                  void generator.anyway(generateReport)
                }}
              >
                {early.confirm}
              </button>
            </div>
          }
        >
          <p>{early.message}</p>
        </Modal>
      ) : null}
      {confirmDelete ? (
        <Modal
          open
          title={OVERTIME_DELETE_WARNING.title}
          onClose={() => setConfirmDelete(null)}
          footer={
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="pu-btn" onClick={() => setConfirmDelete(null)}>
                {OVERTIME_DELETE_WARNING.back}
              </button>
              <button
                type="button"
                className="pu-btn danger"
                onClick={() => {
                  const next = confirmDelete.run
                  setConfirmDelete(null)
                  next()
                }}
              >
                {OVERTIME_DELETE_WARNING.confirm}
              </button>
            </div>
          }
        >
          <p className="small"><b>{confirmDelete.summary}</b></p>
          <p>{OVERTIME_DELETE_WARNING.body}</p>
          <p className="pu-sub">{OVERTIME_DELETE_WARNING.footnote}</p>
        </Modal>
      ) : null}
    </div>
  )
}

function RequestReview(props: {
  request: OvertimeRequestRecord
  bookingById: Map<string, OvertimeBookingInput>
  organization: unknown
  timeZone: string
  canDecide: boolean
  choices: Record<string, OvertimeChoice>
  setChoices: (update: (d: Record<string, OvertimeChoice>) => Record<string, OvertimeChoice>) => void
  busy: boolean
  onCog: (booking: OvertimeBookingInput, requestLine: OvertimeRequestLine) => void
  onReturn: (decisions: Record<string, OvertimeDecision>) => void
  requesterIds: ReadonlyArray<string>
}) {
  const { request, choices } = props
  const done = new Set([...request.appliedBookingIds, ...request.droppedBookingIds].map((id) => id.toLowerCase()))
  // Bookings this screen cannot read, or that are not theirs, are left out of the Return (named) and never block it.
  const skip = request.lines
    .filter((line) => {
      const booking = props.bookingById.get(line.bookingId.toLowerCase())
      return !booking || !overtimeBookingIsTheirs(booking, props.requesterIds)
    })
    .map((line) => line.bookingId)
  const decisions: Record<string, OvertimeDecision> = {}
  for (const line of request.lines) {
    const decision = overtimeChoiceDecision(choices[line.bookingId])
    if (decision) decisions[line.bookingId] = decision
  }
  // Rulebook 1.33.0: Return overtime is green only once every waiting line is decided.
  const ready = overtimeReturnReady({ request, decisions, skipBookingIds: skip })
  const choose = (bookingId: string, event: OvertimeChoiceEvent) =>
    props.setChoices((d) => ({ ...d, [bookingId]: overtimeChoiceAfter(d[bookingId], event) }))
  return (
    <div className="pu-card pu-pad stack" style={{ gap: 10 }}>
      <b>
        {overtimeRequestTitle({ start: request.rangeStart, end: request.rangeEnd })}
      </b>
      {request.lines.map((line) => {
        if (done.has(line.bookingId.toLowerCase())) return null
        const booking = props.bookingById.get(line.bookingId.toLowerCase())
        const theirs = booking ? overtimeBookingIsTheirs(booking, props.requesterIds) : false
        const view = booking ? overtimeChoiceView({ choice: choices[line.bookingId], booking, organization: props.organization, timeZone: props.timeZone, role: 'decider' }) : null
        const stale = booking ? !overtimeFingerprintsMatch(overtimeBookingFingerprint(booking), line.fingerprint) : false
        return (
          <div key={line.bookingId} className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <div className="grow small" style={{ minWidth: 0 }}>
              {formatPayePayrunDay(line.dayKey)} · {overtimeRequestLineText(line)}
              {view?.label ? <span className="pill" data-hue={view.cross === 'filled' ? 'red' : view.tick === 'filled' ? 'green' : 'warn'} style={{ marginLeft: 6 }}>{view.label}</span> : null}
              {view?.newFigure && view.cog === 'filled' ? <span className="pu-muted"> · <s>{view.oldFigure}</s> → <b>{view.newFigure}</b></span> : null}
              {!booking ? <span className="pu-muted"> · {OVERTIME_BOOKING_UNREADABLE_MESSAGE}</span> : null}
              {booking && !theirs ? <span className="pu-muted"> · {OVERTIME_NOT_THEIR_BOOKING_MESSAGE}</span> : null}
              {stale && theirs ? <span className="pill" data-hue="warn" style={{ marginLeft: 6 }}>{overtimeLineOutcomeLabel('stale')}</span> : null}
              {theirs ? overtimeRequestPartLines({ line, booking, organization: props.organization, timeZone: props.timeZone }).map((part) => <div key={part}>{part}</div>) : null}
            </div>
            {props.canDecide && booking && theirs && view ? (
              <ChoiceButtons
                view={view}
                disabled={props.busy}
                role="decider"
                onCross={() => choose(line.bookingId, { kind: 'cross' })}
                onTick={() => choose(line.bookingId, { kind: 'tick' })}
                onCog={() => props.onCog(booking, line)}
              />
            ) : null}
          </div>
        )
      })}
      {props.canDecide ? (
        <>
          {!ready.ready && ready.message ? <p className="pu-sub">{ready.message}</p> : null}
          <button
            type="button"
            className="pu-btn primary"
            style={ready.ready ? { background: 'var(--green, #16a34a)' } : undefined}
            disabled={!ready.ready || props.busy}
            onClick={() => props.onReturn(decisions)}
          >
            {OVERTIME_RETURN_LABEL}
          </button>
        </>
      ) : (
        <p className="pu-sub">Waiting for their line manager or an admin.</p>
      )}
    </div>
  )
}

function CogDialog(props: {
  booking: OvertimeBookingInput
  /** The request line being decided: the dialog opens at the times and the rate the person asked for. */
  requestLine?: OvertimeRequestLine
  organization: unknown
  timeZone: string
  onClose: () => void
  onSave: (edit: { start: string; end: string; multiplier: number | null }) => void
}) {
  const from = overtimeCogStart({ booking: props.booking, requestLine: props.requestLine })
  const [start, setStart] = useState(from.start)
  const [end, setEnd] = useState(from.end)
  const [multiplier, setMultiplier] = useState<number | null>(from.multiplier)
  const preview = overtimeCogPreview({ booking: props.booking, requestLine: props.requestLine, organization: props.organization, timeZone: props.timeZone, start, end, multiplier })
  const orgRate = organizationOvertimeMultiplier(props.organization, props.booking.dayKey, props.timeZone)
  return (
    <Modal
      open
      title="Change hours or overtime rate"
      subtitle={`${formatPayePayrunDay(props.booking.dayKey)} · ${[props.booking.jobNumber, props.booking.jobName].filter(Boolean).join(' ')}`}
      onClose={props.onClose}
      footer={
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="pu-btn" onClick={props.onClose}>
            Cancel
          </button>
          <button type="button" className="pu-btn primary" disabled={Boolean(preview.error) || !preview.changed} onClick={() => props.onSave({ start, end, multiplier })}>
            Save
          </button>
        </div>
      }
    >
      <div className="stack" style={{ gap: 10 }}>
        <label className="small">
          Start
          <input className="pu-inp" type="time" step={BOOKING_TIME_STEP_MINUTES * 60} value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="small">
          Finish
          <input className="pu-inp" type="time" step={BOOKING_TIME_STEP_MINUTES * 60} value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label className="small">
          Overtime rate
          <select className="pu-inp" value={multiplier == null ? 'org' : String(multiplier)} onChange={(e) => setMultiplier(e.target.value === 'org' ? null : Number(e.target.value))}>
            <option value="org">Organisation (×{orgRate})</option>
            {OVERTIME_MULTIPLIER_STEPS.map((step) => (
              <option key={step} value={String(step)}>
                Custom ×{step}
              </option>
            ))}
          </select>
        </label>
        {preview.error ? <p className="small" style={{ color: 'var(--red)' }}>{preview.error}</p> : null}
        <div className="small">
          <div style={{ textDecoration: preview.changed ? 'line-through' : 'none' }}>{preview.beforeText}</div>
          {preview.changed ? <div><b>{preview.afterText}</b></div> : null}
        </div>
      </div>
    </Modal>
  )
}
