/**
 * The company lists the Weekly report is made from, checked when Generate Report is pressed, and those of the Payrun
 * Snapshot, checked when it opens (rulebook §7, `reportReadsCheck`): each must have been answered by the server. One that
 * has not (refused, offline, still loading) is read again once; when that fails too the report stops. With everything
 * loaded nothing is read, and the rows are the ones the page already shows.
 */
import type { Booking, HolidayBooking, Operative, Project, Subcontractor } from '@/types'
import { recordDatesOffCalendar } from '@/lib/canonical'
import { securitySwitchesReady } from '@/lib/access/securitySwitches'
import { bookingCoverageIsArchive } from '@/lib/firebase/orgCollectionMerge'
import { orgCollectionAnswered, orgCollectionLoaded, peekOrgCollectionCache, reloadOrgCollectionFromServer, type OrgCollectionDoc } from '@/lib/firebase/subscribeOrgCollection'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { bookingsCoveredFromDayKey } from '@/lib/timesheets/timesheetBookingChanges'
import { REPORT_SUBCONTRACTOR_BOOKINGS_KEY } from '@/lib/weekly-report/loadSubcontractorBookings'

export type WeeklyReportLists = {
  /** The labour, manager or sub contractor bookings, or the jobs. */
  bookingsFailed: boolean
  leaveFailed: boolean
  operativesFailed: boolean
  /** The sub contractor firms, whose names the bookings do not hold. */
  subcontractorsFailed: boolean
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  projects: Project[]
  smallWorks: Project[]
  holidays: HolidayBooking[]
  operatives: Operative[]
  subcontractors: Subcontractor[]
  bookingsCoverFromDayKey: string | null
}

const LEAVE_KEY = 'holidayStore:holidayBookings'
const OPERATIVES_KEY = 'operativeStore:operatives'
const SUBCONTRACTORS_KEY = 'subcontractorStore:subcontractors'

/** `collection`: the records of this list have a day the figures need, so one on no calendar means the list was not read. */
type ReportList = { key: string; collection?: string; holdsAll?: (organizationId: string) => boolean }

/** Each list's listener, and whether it holds what the report needs: bookings from the first one ever made. */
const WEEKLY_REPORT_LISTS: ReadonlyArray<ReportList> = [
  { key: 'bookings', collection: 'bookings', holdsAll: (organizationId) => bookingCoverageIsArchive(useBookingStore.getState().coverage, organizationId) },
  { key: 'managerSiteBookings', collection: 'managerSiteBookings', holdsAll: (organizationId) => bookingCoverageIsArchive(useManagerScheduleStore.getState().coverage, organizationId) },
  { key: REPORT_SUBCONTRACTOR_BOOKINGS_KEY, collection: 'subcontractorBookings' },
  { key: 'projectStore:projects' },
  { key: 'projectStore:smallWorks' },
  { key: OPERATIVES_KEY },
  { key: SUBCONTRACTORS_KEY },
  { key: LEAVE_KEY, collection: 'holidayBookings' },
]

/** The Snapshot shows no leave and no sub contractors, so those never stop it. */
const SNAPSHOT_LISTS = WEEKLY_REPORT_LISTS.filter(({ key }) => ![LEAVE_KEY, SUBCONTRACTORS_KEY, REPORT_SUBCONTRACTOR_BOOKINGS_KEY].includes(key))

export type ReportListReads = {
  /** The page has started the listeners of these lists, and each has had time for its first answer, once this answers. */
  started: (keys: ReadonlyArray<string>, organizationId: string) => Promise<void>
  loaded: (key: string, organizationId: string) => boolean
  readAgain: (key: string, organizationId: string) => Promise<boolean>
  /** The stored documents the list was made from. */
  documents?: (key: string, organizationId: string) => ReadonlyArray<OrgCollectionDoc> | null
}

const FIRST_ANSWER_MS = 10_000

/** A page that has just opened is still getting its first answers: waited for, so no list is downloaded twice. */
async function firstAnswers(keys: ReadonlyArray<string>, organizationId: string): Promise<void> {
  const until = Date.now() + FIRST_ANSWER_MS
  const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false
  while (Date.now() < until && !offline() && !keys.every((key) => orgCollectionAnswered(key, organizationId))) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

const LIVE_READS: ReportListReads = {
  started: async (keys, organizationId) => {
    await securitySwitchesReady()
    await firstAnswers(keys, organizationId)
  },
  loaded: orgCollectionLoaded,
  readAgain: reloadOrgCollectionFromServer,
  documents: peekOrgCollectionCache,
}

export async function readReportLists(
  organizationId: string,
  reads: ReportListReads = LIVE_READS,
  report: 'weeklyReport' | 'snapshot' = 'weeklyReport'
): Promise<WeeklyReportLists> {
  const lists = report === 'snapshot' ? SNAPSHOT_LISTS : WEEKLY_REPORT_LISTS
  await reads.started(lists.map(({ key }) => key), organizationId)
  const failed = await Promise.all(
    lists.map(async ({ key, collection, holdsAll = () => true }) => {
      const datesRead = () => !collection || !reads.documents?.(key, organizationId)?.some((entry) => recordDatesOffCalendar(collection, entry.data))
      const held = () => holdsAll(organizationId) && datesRead()
      if (reads.loaded(key, organizationId) && held()) return null
      return (await reads.readAgain(key, organizationId)) && held() ? null : key
    })
  )
  const { bookings, coverage } = useBookingStore.getState()
  const { managerSiteBookings, coverage: managerCoverage } = useManagerScheduleStore.getState()
  const { projects, smallWorks } = useProjectStore.getState()
  return {
    bookingsFailed: failed.some((key) => key !== null && ![LEAVE_KEY, OPERATIVES_KEY, SUBCONTRACTORS_KEY].includes(key)),
    leaveFailed: failed.includes(LEAVE_KEY),
    operativesFailed: failed.includes(OPERATIVES_KEY),
    subcontractorsFailed: failed.includes(SUBCONTRACTORS_KEY),
    bookings,
    managerSiteBookings,
    projects,
    smallWorks,
    holidays: useHolidayStore.getState().bookings,
    operatives: useOperativeStore.getState().operatives,
    subcontractors: useSubcontractorStore.getState().subcontractors,
    bookingsCoverFromDayKey: bookingsCoveredFromDayKey([coverage, managerCoverage], organizationId),
  }
}
