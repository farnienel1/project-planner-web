/**
 * The company lists the Weekly report is made from, checked when Generate Report is pressed (rulebook §7,
 * `reportReadsCheck`): each must have been answered by the server. One that has not (refused, offline, still loading) is
 * read again once; when that fails too the report stops. With everything loaded nothing is read, and the rows are the ones
 * the page already shows.
 */
import type { Booking, HolidayBooking, Project } from '@/types'
import { securitySwitchesReady } from '@/lib/access/securitySwitches'
import { bookingCoverageIsArchive } from '@/lib/firebase/orgCollectionMerge'
import { orgCollectionLoaded, reloadOrgCollectionFromServer } from '@/lib/firebase/subscribeOrgCollection'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { bookingsCoveredFromDayKey } from '@/lib/timesheets/timesheetBookingChanges'
import { REPORT_SUBCONTRACTOR_BOOKINGS_KEY } from '@/lib/weekly-report/loadSubcontractorBookings'

export type WeeklyReportLists = {
  /** The labour, manager or sub contractor bookings, or the jobs. */
  bookingsFailed: boolean
  leaveFailed: boolean
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  projects: Project[]
  smallWorks: Project[]
  holidays: HolidayBooking[]
  bookingsCoverFromDayKey: string | null
}

const LEAVE_KEY = 'holidayStore:holidayBookings'

/** Each list's listener, and whether it holds what the report needs: bookings from the first one ever made. */
const LISTS: ReadonlyArray<{ key: string; holdsAll?: (organizationId: string) => boolean }> = [
  { key: 'bookings', holdsAll: (organizationId) => bookingCoverageIsArchive(useBookingStore.getState().coverage, organizationId) },
  { key: 'managerSiteBookings', holdsAll: (organizationId) => bookingCoverageIsArchive(useManagerScheduleStore.getState().coverage, organizationId) },
  { key: REPORT_SUBCONTRACTOR_BOOKINGS_KEY },
  { key: 'projectStore:projects' },
  { key: 'projectStore:smallWorks' },
  { key: LEAVE_KEY },
]

export type ReportListReads = {
  /** The page has started every listener once this answers. */
  started: () => Promise<void>
  loaded: (key: string, organizationId: string) => boolean
  readAgain: (key: string, organizationId: string) => Promise<boolean>
}

const LIVE_READS: ReportListReads = { started: securitySwitchesReady, loaded: orgCollectionLoaded, readAgain: reloadOrgCollectionFromServer }

export async function readReportLists(organizationId: string, reads: ReportListReads = LIVE_READS): Promise<WeeklyReportLists> {
  await reads.started()
  const failed = await Promise.all(
    LISTS.map(async ({ key, holdsAll = () => true }) => {
      const held = () => holdsAll(organizationId)
      if (reads.loaded(key, organizationId) && held()) return null
      return (await reads.readAgain(key, organizationId)) && held() ? null : key
    })
  )
  const { bookings, coverage } = useBookingStore.getState()
  const { managerSiteBookings, coverage: managerCoverage } = useManagerScheduleStore.getState()
  const { projects, smallWorks } = useProjectStore.getState()
  return {
    bookingsFailed: failed.some((key) => key !== null && key !== LEAVE_KEY),
    leaveFailed: failed.includes(LEAVE_KEY),
    bookings,
    managerSiteBookings,
    projects,
    smallWorks,
    holidays: useHolidayStore.getState().bookings,
    bookingsCoverFromDayKey: bookingsCoveredFromDayKey([coverage, managerCoverage], organizationId),
  }
}
