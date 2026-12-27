/**
 * iOS parity source: Views/DailyOverviewView.swift
 * Spec: docs/ios-parity/sections/22-daily-overview.md
 */

'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronLeftIcon, ChevronRightIcon, CalendarDaysIcon, FolderIcon, SunIcon, WrenchScrewdriverIcon } from '@heroicons/react/24/solid'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { useOrganizationDayKey } from '@/lib/warnings/useOrganizationDayKey'
import { useBookingHistoryFrom } from '@/lib/stores/useBookingHistory'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { canOpenJobScheduling, canViewDailyOverview } from '@/lib/permissions'
import { dateFromDayKey, dayKey, londonMidnight } from '@/lib/ios-parity/londonTime'
import { formatWarningHours } from '@/lib/warnings/clashIntervals'
import {
  dailyOverviewMayPublish,
  dailyOverviewStandardHoursLabel,
  formatClockMinutes,
  LEAVE_COVER_WARNING_TITLE,
  type JOB_SCHEDULE_LEGEND,
  type ScheduleCellTone,
} from '@/lib/canonical'
import { Card, Chip, DataTable, EmptyState, IconTile, Note, PageBand, PageShell, PuButton, StatRow, WarnIcon, type PuTone } from '@/components/ui/page'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { plainErrorMessage } from '@/lib/errors/plainError'
import { watchSubcontractorBookings } from '@/lib/weekly-report/loadSubcontractorBookings'
import type { SubcontractorBookingRow } from '@/lib/weekly-report/weeklyReportData'
import {
  initialsFrom,
  shiftOverviewDay,
  type OverviewPersonRow,
  type OverviewPlaceRow,
} from '@/lib/daily-overview/buildDailyOverview'
import { BookLabourFlowScreen } from '@/components/book-labour/BookLabourFlowScreen'
import {
  DailyOverviewBookingSheet,
  managerBookingToTarget,
  type OverviewBookingTarget,
} from '@/components/daily-overview/DailyOverviewBookingSheet'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { overviewPersonName as personName } from '@/lib/daily-overview/dailyOverviewToday'
import { useDailyOverviewModel } from '@/lib/daily-overview/useDailyOverviewModel'

export function DailyOverviewScreen() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, organization } = useAuthStore()
  const { bookings, loadBookings, loading: bookingsLoading, error: bookingsError } = useBookingStore()
  const { managerSiteBookings, loadManagerSiteBookings, loading: managerLoading } = useManagerScheduleStore()
  const { loadOperatives } = useOperativeStore()
  const { users, userIdAliases, loadUsers } = useOrgUserStore()
  const { loadProjects, loadSmallWorks } = useProjectStore()
  const { loadBookings: loadHolidays } = useHolidayStore()
  const { subcontractors, loadSubcontractors } = useSubcontractorStore()
  const [subcontractorBookings, setSubcontractorBookings] = useState<SubcontractorBookingRow[]>([])
  const [subcontractorBookingsError, setSubcontractorBookingsError] = useState<string | null>(null)
  const [day, setDay] = useState(() => londonMidnight(new Date(), organizationZoneOr()))
  // Today moves on at the organisation's midnight and when the tab is focused again. A viewer who was on
  // the old today follows to the new one; a viewer on another day stays there.
  const orgTimeZone = useOrganizationTimeZone()
  const todayKey = useOrganizationDayKey(orgTimeZone)
  const today = useMemo(() => new Date(), [todayKey]) // eslint-disable-line react-hooks/exhaustive-deps -- new instant per organisation day
  const lastTodayKey = useRef(todayKey)
  useEffect(() => {
    const previous = lastTodayKey.current
    lastTodayKey.current = todayKey
    if (previous === todayKey) return
    setDay((current) => (dayKey(current) === previous ? londonMidnight(new Date(), organizationZoneOr()) : current))
  }, [todayKey])
  // A past day reaches before the launch booking download.
  useBookingHistoryFrom(organization?.id, day)
  // A booking page keeps the day it was opened for: the page behind it moves on at midnight, what is being booked does not.
  const [bookLabourDate, setBookLabourDate] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ row: OverviewBookingTarget; day: Date } | null>(null)
  const setEditingRow = (row: OverviewBookingTarget) => setEditing({ row, day })

  // A `?date=` in the address opens that day (render-time, whenever the search params change).
  const [prevSearchParams, setPrevSearchParams] = useState<typeof searchParams | null>(null)
  if (prevSearchParams !== searchParams) {
    setPrevSearchParams(searchParams)
    const raw = searchParams.get('date')
    if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      setDay(dateFromDayKey(raw))
    }
  }

  useEffect(() => {
    if (!organization?.id) return
    loadBookings(organization.id)
    loadManagerSiteBookings(organization.id)
    loadOperatives(organization.id)
    loadUsers(organization.id)
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
    loadHolidays(organization.id)
    loadSubcontractors(organization.id)
  }, [
    organization?.id,
    loadBookings,
    loadManagerSiteBookings,
    loadOperatives,
    loadUsers,
    loadProjects,
    loadSmallWorks,
    loadHolidays,
    loadSubcontractors,
  ])


  // Rulebook 1.9.0 §1: subcontractor bookings are live while Daily Overview is open.
  // A new organisation starts with no subcontractor bookings (render-time reset, not an effect).
  const [prevSubcontractorOrgId, setPrevSubcontractorOrgId] = useState(organization?.id)
  if (prevSubcontractorOrgId !== organization?.id) {
    setPrevSubcontractorOrgId(organization?.id)
    if (organization?.id) {
      setSubcontractorBookings([])
      setSubcontractorBookingsError(null)
    }
  }
  useEffect(() => {
    if (!organization?.id) return
    return watchSubcontractorBookings(
      organization.id,
      (rows) => {
        setSubcontractorBookings(rows)
        setSubcontractorBookingsError(null)
      },
      // The rows shown stay: a list that could not be read is not "none booked".
      (error) => setSubcontractorBookingsError(plainErrorMessage(error, 'Failed to load bookings'))
    )
  }, [organization?.id])

  // Owner decision 5 (5 Nov 2026): one Daily Overview set-up shared with Home (`useDailyOverviewModel`): the live
  // organisation settings for the day shown and `buildDailyOverview`, unchanged.
  const { model: builtModel, settings, settingsLoaded, bankHolidaysLoaded } = useDailyOverviewModel({
    day,
    today,
    timeZone: orgTimeZone,
    subcontractorBookings,
    subcontractors,
  })
  const model = builtModel!
  const payrollPolicy = settings.payrollPolicy

  // Owner decision 8 Dec 2026 ("Any admin or manager"): Book labour from Daily Overview is rulebook §2
  // `canScheduleOperatives` (`canOpenJobScheduling`: no user yet reads false), the rule Book labour itself checks and
  // iOS `DailyOverviewView` uses. Before, web read admin access or the stored manager flag, which hid the button from a
  // manager-level person without the stored `manager` flag and showed it to an operative carrying that flag.
  const canBook = canOpenJobScheduling(user)
  const dateParam = dayKey(day)
  // Owner decision 23 Nov (item 31): on a set-window weekend day the figure is the window's hours (wording only).
  const standardHoursLabel = dailyOverviewStandardHoursLabel({
    // Review of #418: the working-hours state, so the label of a past or future weekend uses the rule in effect that
    // day (the policy alone is the fallback while the state is not read yet).
    policyOrState: settings.payrollPolicyState ?? payrollPolicy,
    dayKey: dayKey(day, orgTimeZone),
    timeZone: orgTimeZone,
    loaded: settingsLoaded,
  })
  // Review of #551 (item 1): unbooked people wait for the region's bank holidays too (a failed fetch is loaded with none).
  const mayPublish =
    dailyOverviewMayPublish({
      bookingsLoading,
      bookingCount: bookings.length,
      managerLoading,
      managerBookingCount: managerSiteBookings.length,
    }) && bankHolidaysLoaded
  const firstPaint = !mayPublish && bookings.length === 0 && managerSiteBookings.length === 0

  useEffect(() => {
    if (user && !canViewDailyOverview(user)) router.replace('/dashboard')
  }, [router, user])

  if (user && !canViewDailyOverview(user)) return null

  const legendTotal = Math.max(1, model.officeCount + model.wfhCount + model.onSiteCount + model.unbookedCount)
  const share = (count: number) => `${(100 * count) / legendTotal}%`
  const overtimeValue =
    // Rulebook 1.120.0 §6 (owner decision 8 Dec, item 3): the rulebook's "12h OT × 1.5 = 18h" (`overtimeText`, made
    // with `overtimeTotalText`). Several rates on one day: the clock hours only (no single rate to show), as iOS.
    model.overtimeText ??
    (model.overtimeWorkedHours > 0 ? `${model.overtimeWorkedHoursText}h OT` : '0h OT')
  // `name`: the row's own name ("Unknown person" when the person has none), so the sheet says who it is about.
  const openManagerBooking = (booking: ManagerSiteBooking, name?: string) =>
    setEditingRow(managerBookingToTarget(booking, name || personName(booking.userId, users, userIdAliases)))

  return (
    <>
    <PageShell>
      <PageBand
        eyebrowIsHeading
        eyebrow={firstPaint ? 'Daily overview' : `Daily overview · ${model.dayLabel}`}
        title={
          firstPaint
            ? undefined
            : `${model.labourHoursText}h booked`
        }
        titleSuffix={firstPaint ? undefined : `· ${model.peopleCount === 1 ? '1 person' : `${model.peopleCount} people`}`}
        subtitle="Who is where, and who still needs booking"
        actions={
          <div className="pu-datenav">
            <button type="button" aria-label="Previous day" onClick={() => setDay(shiftOverviewDay(day, -1))}>
              <ChevronLeftIcon width={18} height={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={model.isToday ? 'pu-datenav-today on' : 'pu-datenav-today'}
              onClick={() => setDay(londonMidnight(new Date(), organizationZoneOr()))}
            >
              <span>{model.isToday ? 'Today' : 'Back to today'}</span>
              {/* Reserves the width of the longer label so the arrows never move. */}
              <span aria-hidden="true">{model.isToday ? 'Back to today' : 'Today'}</span>
            </button>
            <button type="button" aria-label="Next day" onClick={() => setDay(shiftOverviewDay(day, 1))}>
              <ChevronRightIcon width={18} height={18} aria-hidden="true" />
            </button>
            <input
              type="date"
              value={dateParam}
              aria-label="View by date"
              onChange={(e) => {
                if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setDay(dateFromDayKey(e.target.value))
              }}
            />
          </div>
        }
      >
        {firstPaint ? null : (
          <>
            <StatRow
              items={[
                {
                  value: model.standardWorkedHoursText,
                  label: standardHoursLabel.label,
                  hint: standardHoursLabel.hint,
                },
                { value: overtimeValue, label: 'Overtime', tone: 'amber' },
                { value: model.jobsCount, label: model.jobsCount === 1 ? 'Job active' : 'Jobs active' },
                {
                  value: mayPublish ? model.unbookedCount : '…',
                  label: 'Unbooked',
                  tone: mayPublish && model.unbookedCount > 0 ? 'red' : undefined,
                },
              ]}
            />
            <div className="pu-glass">
              <div className="pu-glass-head">
                <b>Where the team is</b>
                <span style={{ flex: 1 }} />
                <span>
                  {model.bookedPeopleCount} booked · {mayPublish ? model.unbookedCount : '…'} unbooked
                </span>
              </div>
              <div className="pu-track" aria-hidden="true">
                {model.onSiteCount > 0 ? <i style={{ width: share(model.onSiteCount), background: TEAM_COLOURS.onSite }} /> : null}
                {model.officeCount > 0 ? <i style={{ width: share(model.officeCount), background: TEAM_COLOURS.office }} /> : null}
                {model.wfhCount > 0 ? <i style={{ width: share(model.wfhCount), background: TEAM_COLOURS.wfh }} /> : null}
                {mayPublish && model.unbookedCount > 0 ? (
                  <i style={{ width: share(model.unbookedCount), background: 'var(--pu-unbooked-stripe)' }} />
                ) : null}
              </div>
              <div className="pu-legend">
                <span>
                  <i style={{ background: TEAM_COLOURS.office }} />
                  {model.officeCount} Office
                </span>
                <span>
                  <i style={{ background: TEAM_COLOURS.wfh }} />
                  {model.wfhCount} WFH
                </span>
                <span>
                  <i style={{ background: TEAM_COLOURS.onSite }} />
                  {model.onSiteCount} On site
                </span>
                <span>
                  <i style={{ background: 'var(--pu-unbooked-stripe)' }} />
                  {mayPublish ? model.unbookedCount : '…'} Unbooked
                </span>
              </div>
            </div>
          </>
        )}
      </PageBand>

      {bookingsError || subcontractorBookingsError ? (
        <Note tone="red" role="alert">
          {bookingsError || subcontractorBookingsError}
        </Note>
      ) : null}

      {firstPaint ? (
        <Card>
          <EmptyState title="Loading daily overview…" />
        </Card>
      ) : (
        <div className="pu-grid2">
          <Card title="By project">
            {model.projectCards.length > 0 ? (
              model.projectCards.map(({ project, people, peopleCount, bookedText, isSmallWorks }) => (
                <div key={project.id}>
                  <div className="pu-proj">
                    <IconTile tone={isSmallWorks ? 'amber' : 'green'} size="sm">
                      {isSmallWorks ? <WrenchScrewdriverIcon /> : <FolderIcon />}
                    </IconTile>
                    <span>
                      <b>
                        <Chip tone="blue">{project.jobNumber}</Chip> {project.siteName}
                      </b>
                      <small>
                        {peopleCount} {peopleCount === 1 ? 'person' : 'people'} · {bookedText}
                      </small>
                    </span>
                    <Link
                      href={isSmallWorks ? `/dashboard/small-works/${project.id}` : `/dashboard/projects/${project.id}`}
                      className="pu-btn sm"
                    >
                      {isSmallWorks ? 'Open small works' : 'Open project'}
                    </Link>
                  </div>
                  {people.length > 0 ? (
                    <DataTable
                      columns={[
                        { key: 'person', label: 'Person' },
                        { key: 'booking', label: 'Booking' },
                        { key: 'type', label: 'Type' },
                        { key: 'hours', label: 'Hours', align: 'right' },
                        { key: 'change', label: 'Change', srOnly: true },
                      ]}
                    >
                      {people.map((row) => (
                        <PersonRow
                          key={row.personKey}
                          row={row}
                          onOpen={
                            row.kind === 'subcontractor'
                              ? undefined
                              : () => {
                                  const bookingId = row.bookingId || row.id.replace(/^(op|mgr)-/i, '')
                                  if (!bookingId) return
                                  setEditingRow({ ...row, bookingId })
                                }
                          }
                        />
                      ))}
                    </DataTable>
                  ) : (
                    <p className="pu-muted pu-pad">No named people on this job today.</p>
                  )}
                </div>
              ))
            ) : model.empty ? (
              <EmptyState
                tile={
                  <IconTile tone="blue" size="lg">
                    <CalendarDaysIcon />
                  </IconTile>
                }
                title="Nothing booked yet"
                description="No one is booked onto a job for this day."
              >
                {canBook ? (
                  <PuButton variant="primary" onClick={() => setBookLabourDate(dateParam)}>
                    Book labour
                  </PuButton>
                ) : null}
              </EmptyState>
            ) : null}
          </Card>

          <div className="pu-col">
            {mayPublish && model.unbookedNames.length > 0 ? (
              <Card
                tone="red"
                title="Unbooked labour"
                icon={
                  <IconTile tone="red" size="sm">
                    <WarnIcon />
                  </IconTile>
                }
                actions={<Chip tone="red">{model.unbookedNames.length}</Chip>}
              >
                <div className="pu-list">
                  {model.unbookedNames.map((name) => (
                    <div key={name} className="pu-item">
                      <IconTile tone="slate" size="sm">
                        {initialsFrom(name)}
                      </IconTile>
                      <span className="grow">
                        <b>{name}</b>
                      </span>
                      <Chip tone="red">Unbooked</Chip>
                    </div>
                  ))}
                </div>
                {canBook ? (
                  <div className="pu-card-b">
                    <PuButton variant="primary" block onClick={() => setBookLabourDate(dateParam)}>
                      Book labour
                    </PuButton>
                  </div>
                ) : null}
              </Card>
            ) : null}

            {mayPublish && model.leaveCoverRows.length > 0 ? (
              <Card
                title={LEAVE_COVER_WARNING_TITLE}
                icon={
                  <IconTile tone="amber" size="sm">
                    <WarnIcon />
                  </IconTile>
                }
                actions={<Chip tone="amber">{model.leaveCoverRows.length}</Chip>}
              >
                <div className="pu-list">
                  {model.leaveCoverRows.map((row) => (
                    <div key={row.id} className="pu-item">
                      <IconTile tone="slate" size="sm">
                        {initialsFrom(row.personName)}
                      </IconTile>
                      <span className="grow">
                        <b>{row.personName}</b>
                        <span className="pu-sub">
                          {row.leaveLabel} annual leave · Not booked:{' '}
                          {row.missing
                            .map((interval) => `${formatClockMinutes(interval.start)}–${formatClockMinutes(interval.end)}`)
                            .join(', ')}
                        </span>
                      </span>
                      <Chip tone="amber">−{formatWarningHours(row.missingHours)}h</Chip>
                    </div>
                  ))}
                </div>
                {canBook ? (
                  <div className="pu-card-b">
                    <PuButton variant="primary" block onClick={() => setBookLabourDate(dateParam)}>
                      Book labour
                    </PuButton>
                  </div>
                ) : null}
              </Card>
            ) : null}

            {model.holidays.length > 0 ? (
              <Card title="Annual leave">
                <div className="pu-list">
                  {/* Rulebook 1.121.3 §6: the rulebook's rows (`leaveRows`: `overviewHolidayName`, and `leaveHalfDayLabel`
                      under the day's working hours, as the iPhone). */}
                  {model.leaveRows.map((row) => (
                    <div key={row.id} className="pu-item">
                      <IconTile tone="amber" size="sm">
                        <SunIcon />
                      </IconTile>
                      <span className="grow">
                        <b>{row.personName}</b>
                        <span className="pu-sub">Annual leave · {row.slotLabel}</span>
                      </span>
                      <Chip tone="brown">Off</Chip>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {model.officeBookings.length > 0 || model.wfhBookings.length > 0 || model.customGroups.length > 0 ? (
              <OtherBlock
                groups={model.otherGroups}
                people={
                  new Set(
                    [...model.officeBookings, ...model.wfhBookings, ...model.customGroups.flatMap((g) => g.bookings)].map(
                      (b) => b.userId
                    )
                  ).size
                }
                onOpen={openManagerBooking}
              />
            ) : null}

            {model.siteSurveyBookings.length > 0 ? (
              <Card title="Site survey">
                <PlaceList rows={model.siteSurveyRows} onOpen={openManagerBooking} />
              </Card>
            ) : null}
          </div>
        </div>
      )}
    </PageShell>
    {bookLabourDate ? (
      <div className="fixed inset-0 z-80 overflow-y-auto bg-(--bg)">
        <div className="mx-auto max-w-2xl px-4 py-6 lg:px-10 lg:py-8">
          <BookLabourFlowScreen date={bookLabourDate} from="daily-overview" onClose={() => setBookLabourDate(null)} />
        </div>
      </div>
    ) : null}
    {editing ? (
      <DailyOverviewBookingSheet row={editing.row} day={editing.day} onClose={() => setEditing(null)} />
    ) : null}
    </>
  )
}

/** Display colours of the "Where the team is" bar (`app/pages-ui.css` tokens). */
const TEAM_COLOURS = { onSite: 'var(--pu-team-onsite)', office: 'var(--pu-team-office)', wfh: 'var(--pu-team-wfh)' } as const

/** The scheduling week's own words for a tile kind (`JOB_SCHEDULE_LEGEND`, rulebook 1.37.0). */
const CELL_LABELS: Record<ScheduleCellTone, { label: (typeof JOB_SCHEDULE_LEGEND)[number]; tone: PuTone }> = {
  standard: { label: 'Standard', tone: 'blue' },
  split: { label: 'Std + OT', tone: 'blue' },
  otOnly: { label: 'OT only', tone: 'amber' },
  halfDay: { label: 'Half day', tone: 'slate' },
}

/** Rulebook 1.120.0 §6 (item 8): the overtime colour comes from the row's `overtimeColour` flag. */
function chipTone(row: OverviewPersonRow, tone: PuTone): PuTone {
  return row.overtimeColour ? 'amber' : tone
}

function PersonRow({ row, onOpen }: { row: OverviewPersonRow; onOpen?: () => void }) {
  const kind = CELL_LABELS[row.cell.tone]
  const barTotal = row.cell.standardHours + row.cell.overtimeHours
  const stdWidth = barTotal > 0 ? (100 * row.cell.standardHours) / barTotal : 0
  const otWidth = barTotal > 0 ? (100 * row.cell.overtimeHours) / barTotal : 0
  return (
    <tr className={onOpen ? 'click' : undefined} onClick={onOpen}>
      <td>
        <div className="pu-who">
          <IconTile tone="blue" size="sm" round>
            {row.initials}
          </IconTile>
          <span>
            <b>{row.name}</b>
          </span>
        </div>
      </td>
      <td>
        {/* Rulebook 1.120.0 §6 (owner decision 8 Dec, item 2): the row's times in the iPhone's words (`subtitle`). */}
        <span style={{ display: 'block', fontWeight: 600 }}>{row.subtitle}</span>
      </td>
      <td>
        <Chip tone={chipTone(row, kind.tone)}>{kind.label}</Chip>
      </td>
      <td className="num">
        <span className="pu-hrs">
          <span className="pu-hbar" aria-hidden="true">
            {stdWidth > 0 ? <i className="std" style={{ width: `${stdWidth}%` }} /> : null}
            {otWidth > 0 ? <i className="ot" style={{ width: `${otWidth}%` }} /> : null}
          </span>
          {row.pillText}
        </span>
      </td>
      <td className="actions">
        {onOpen ? (
          <PuButton
            size="sm"
            aria-label={`Change booking for ${row.name}`}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onOpen()
            }}
          >
            Change
          </PuButton>
        ) : null}
      </td>
    </tr>
  )
}

/**
 * One "Other" / "Site survey" row, read like a job's row (owner report 17 Nov): the name on its own line, the shift
 * and its times on two lines (`bookingTimesParts`), the tile kind (`scheduleCellKind`, `JOB_SCHEDULE_LEGEND` words),
 * the standard / overtime bar and the hours pill (`bookingHoursLabel`). The whole row opens the booking, as before.
 */
function PlaceRow({ row, onOpen }: { row: OverviewPlaceRow; onOpen?: (booking: ManagerSiteBooking, name?: string) => void }) {
  const kind = CELL_LABELS[row.cell.tone]
  const barTotal = row.cell.standardHours + row.cell.overtimeHours
  const stdWidth = barTotal > 0 ? (100 * row.cell.standardHours) / barTotal : 0
  const otWidth = barTotal > 0 ? (100 * row.cell.overtimeHours) / barTotal : 0
  const inner = (
    <>
      <IconTile tone="blue" size="sm" round>
        {row.initials}
      </IconTile>
      <span className="pu-place-main">
        <b className="pu-place-name">{row.name}</b>
        {/* Rulebook 1.120.0 §6 (item 2): the iPhone's words (`subtitle`). */}
        <span className="pu-place-when">
          <span className="pu-place-shift">{row.subtitle}</span>
        </span>
      </span>
      <span className="pu-place-side">
        <span className="pu-hrs">
          <span className="pu-hbar" aria-hidden="true">
            {stdWidth > 0 ? <i className="std" style={{ width: `${stdWidth}%` }} /> : null}
            {otWidth > 0 ? <i className="ot" style={{ width: `${otWidth}%` }} /> : null}
          </span>
          {row.pillText}
        </span>
        <span className="pu-place-actions">
          <Chip tone={chipTone(row, kind.tone)}>{kind.label}</Chip>
          {onOpen ? (
            <span className="pu-btn sm" aria-hidden="true">
              Change
            </span>
          ) : null}
        </span>
      </span>
    </>
  )
  return onOpen ? (
    <button
      type="button"
      className="pu-item pu-place"
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onOpen(row.booking, row.name)
      }}
      aria-label={`Change booking for ${row.name}: ${row.subtitle}, ${kind.label}, ${row.pillText}`}
    >
      {inner}
    </button>
  ) : (
    <div className="pu-item pu-place">{inner}</div>
  )
}

function PlaceList({ rows, onOpen }: { rows: OverviewPlaceRow[]; onOpen?: (booking: ManagerSiteBooking, name?: string) => void }) {
  return (
    <div className="pu-list">
      {rows.map((row) => (
        <PlaceRow key={row.id} row={row} onOpen={onOpen} />
      ))}
    </div>
  )
}

function OtherBlock({
  groups,
  people,
  onOpen,
}: {
  groups: { kind: string; name: string; rows: OverviewPlaceRow[] }[]
  /** Distinct people with an Office, Working from home or custom-place booking (the card's count, unchanged). */
  people: number
  onOpen?: (booking: ManagerSiteBooking, name?: string) => void
}) {
  return (
    <Card title="Other" count={`${people} person${people === 1 ? '' : 's'}`}>
      {groups.map((group) => (
        // Keyed by kind and name: a custom place may be called "Office" (review of #387).
        <div key={`${group.kind}:${group.name}`}>
          <p className="pu-label pu-pad" style={{ paddingBottom: 0 }}>
            {group.name}
          </p>
          <PlaceList rows={group.rows} onOpen={onOpen} />
        </div>
      ))}
    </Card>
  )
}
