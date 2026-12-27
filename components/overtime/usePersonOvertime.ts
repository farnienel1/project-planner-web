'use client'

/**
 * Rulebook 1.194.2 §25: one person's live overtime (bookings on every id they go by, requests, reviews) and their saved
 * reports, for the page of one range and for "Saved overtime reports" under Past PAYE payruns. Whether a saved report
 * still matches the bookings is `overtimeReportCheck`, asked here only, so both lists and the PDF give one answer.
 */
import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useMemo, useState } from 'react'
import {
  overtimePersonIds,
  overtimeReportCheck,
  personIdSet,
  type OvertimeBookingInput,
  type OvertimeReadState,
  type OvertimeReportCheck,
  type OvertimeReportReads,
  type OvertimeRequestRecord,
  type OvertimeReviewRecord,
  type parseOvertimeReportDocument,
} from '@/lib/canonical'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import {
  listenOvertimeReports,
  listenOvertimeRequests,
  listenOvertimeReviews,
  listenPersonOvertimeBookings,
} from '@/lib/overtime/overtimeData'
import { savedReportReads } from '@/lib/overtime/savedReportReads'
import type { Project, User } from '@/types'

export type SavedReport = ReturnType<typeof parseOvertimeReportDocument>

/** How long a saved report's download waits for the bookings before the page says they could not be checked. */
const READ_WAIT_MS = 10_000

export type PersonOvertimeInput = {
  organizationId: string
  orgDoc: Record<string, unknown> | null
  orgLoaded: boolean
  timeZone: string
  logoUrl: string | null
  subject: User
  users: User[]
  operatives: ReturnType<typeof useOperativeStore.getState>['operatives']
  jobs: Project[]
}

export function usePersonOvertime(input: PersonOvertimeInput) {
  const { organizationId, orgDoc, orgLoaded, timeZone, logoUrl, subject, users, operatives, jobs } = input
  const roster = useMemo(() => rulebookRoster(users), [users])
  const subjectPerson = useMemo(() => rulebookPerson(subject, users), [subject, users])
  const userIds = useMemo(() => personIdSet(subjectPerson, roster), [subjectPerson, roster])
  // Rulebook 1.32.0 `overtimePersonIds`: every id the person goes by, plus every operatives row on their email (not one).
  const operativeIds = useMemo(() => overtimePersonIds({ person: subjectPerson, roster, operatives }), [subjectPerson, roster, operatives])
  const [bookings, setBookings] = useState<OvertimeBookingInput[]>([])
  const [reviews, setReviews] = useState<OvertimeReviewRecord[]>([])
  const [requests, setRequests] = useState<OvertimeRequestRecord[]>([])
  /** The saved reports and how far they have come, for the person and company they were asked for. */
  const [savedReports, setSavedReports] = useState<{ key: string; rows: SavedReport[]; state: OvertimeReadState } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  // What has been read, each for the listeners it came from: the answer of earlier listeners never counts for new ones.
  const [bookingReads, setBookingReads] = useState<{ key: string; reads: Pick<OvertimeReportReads, 'bookings' | 'managerSiteBookings'> } | null>(null)
  const [requestRead, setRequestRead] = useState<{ key: string; state: OvertimeReadState } | null>(null)
  const [reviewRead, setReviewRead] = useState<{ key: string; state: OvertimeReadState } | null>(null)
  const [waitedFor, setWaitedFor] = useState('')

  const onError = (e: Error) => setLoadError(plainErrorMessage(e, 'unknown error'))
  const idsKey = operativeIds.join('|')
  const subjectIsOperative = subjectPerson.operativeMode === true && subjectPerson.isAdmin !== true
  const personKey = `${organizationId}/${subject.id}`
  const bookingsKey = `${personKey}/${idsKey}/${subjectIsOperative}/${timeZone}/${jobs.length}`
  useEffect(
    () =>
      listenPersonOvertimeBookings({
        organizationId,
        operativeIds,
        // An operative's manager site bookings are from when they were a manager (rulebook 1.183.0).
        userIds,
        isOperative: subjectIsOperative,
        timeZone,
        jobs,
        onChange: setBookings,
        onError,
        onReads: (reads) => setBookingReads({ key: bookingsKey, reads }),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [organizationId, idsKey, subjectIsOperative, timeZone, jobs.length]
  )
  useEffect(
    () => listenOvertimeReviews(organizationId, subject.id, setReviews, onError, (state) => setReviewRead({ key: `${organizationId}/${subject.id}`, state })),
    [organizationId, subject.id]
  )
  useEffect(
    () => listenOvertimeRequests(organizationId, subject.id, setRequests, onError, (state) => setRequestRead({ key: `${organizationId}/${subject.id}`, state })),
    [organizationId, subject.id]
  )
  useEffect(() => {
    const key = `${organizationId}/${subject.id}`
    const nothingYet = { key, rows: [], state: 'reading' as const }
    const stop = listenOvertimeReports(
      organizationId,
      subject.id,
      (rows) => setSavedReports((now) => ({ ...(now?.key === key ? now : nothingYet), rows })),
      (state) => setSavedReports((now) => ({ ...(now?.key === key && state !== 'failed' ? now : nothingYet), state }))
    )
    return () => {
      stop()
      setSavedReports(null)
    }
  }, [organizationId, subject.id, attempt])
  // Once per person (and per "Try again"), never again when their ids or the jobs arrive.
  useEffect(() => {
    const timer = setTimeout(() => setWaitedFor(personKey), READ_WAIT_MS)
    return () => clearTimeout(timer)
  }, [personKey, attempt])

  const operativesLoadedOrgId = useOperativeStore((state) => state.operativesLoadedOrgId)
  const operativesError = useOperativeStore((state) => state.error)
  const rosterServerOrgId = useOrgUserStore((state) => state.rosterServerOrgId)
  const rosterError = useOrgUserStore((state) => state.error)
  const own = bookingReads?.key === bookingsKey ? bookingReads.reads : undefined
  const reads = savedReportReads({
    organizationId,
    workingHours: { read: orgDoc != null, over: orgLoaded },
    operatives: { loadedOrgId: operativesLoadedOrgId, error: operativesError },
    roster: { loadedOrgId: rosterServerOrgId, error: rosterError },
    bookings: own?.bookings,
    managerSiteBookings: own?.managerSiteBookings,
    requests: requestRead?.key === personKey ? requestRead.state : undefined,
    reviews: reviewRead?.key === personKey ? reviewRead.state : undefined,
    waited: waitedFor === personKey,
  })

  const ownReports = savedReports?.key === personKey ? savedReports : null
  const reports = ownReports?.rows ?? []
  /** `overtimeGenerateReady`: only the server's answer for this person in this company is "read". A later answer still counts. */
  const reportsState: OvertimeReadState = ownReports && ownReports.state !== 'reading' ? ownReports.state : waitedFor === personKey ? 'failed' : 'reading'
  const readReportsAgain = () => {
    setWaitedFor('')
    setAttempt((n) => n + 1)
  }

  /** `overtimeReportCheck` for one saved report, over that report's own range. */
  const checkReport = (report: Parameters<typeof overtimeReportCheck>[0]['report']): OvertimeReportCheck =>
    overtimeReportCheck({ report, reads, personIds: operativeIds, bookings, reviews, requests, organization: orgDoc, timeZone })

  /** What every report PDF is made with: the working hours of the company once read, its zone and the out-of-date answer. */
  const reportPdfOptions = (report: Parameters<typeof overtimeReportCheck>[0]['report']) => ({
    logoUrl,
    organization: orgDoc,
    timeZone,
    outOfDate: checkReport(report) === 'outOfDate',
  })

  return { roster, subjectPerson, operativeIds, bookings, reviews, requests, reports, reportsFailed: ownReports?.state === 'failed', reportsState, readReportsAgain, loadError, checkReport, reportPdfOptions }
}
