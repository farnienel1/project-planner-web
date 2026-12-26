/**
 * Rulebook 1.194.2 §25: how far the lists behind a saved overtime report's check have come (`overtimeReportCheck`), from
 * what the stores and the person's own listeners say.
 */
import type { OvertimeReadState, OvertimeReportReads } from '@/lib/canonical'

type ListState = { loadedOrgId: string | null | undefined; error: string | null | undefined }

export function savedReportReads(input: {
  organizationId: string
  /** The organisation document: there, or its read is over without one. */
  workingHours: { read: boolean; over: boolean }
  /** `operativesLoadedOrgId`: before that the person's `operatives` rows, and bookings on their ids, are missing. */
  operatives: ListState
  /** `rosterServerOrgId`: the whole user list from the server, never the stored copy. */
  roster: ListState
  bookings: OvertimeReadState | undefined
  managerSiteBookings: OvertimeReadState | undefined
  requests: OvertimeReadState | undefined
  reviews: OvertimeReadState | undefined
  /** The page has waited long enough: what has not answered counts as not read. A later answer still counts. */
  waited: boolean
}): OvertimeReportReads {
  const after = (state: OvertimeReadState | undefined): OvertimeReadState => (state && state !== 'reading' ? state : input.waited ? 'failed' : 'reading')
  const list = ({ loadedOrgId, error }: ListState): OvertimeReadState => (loadedOrgId === input.organizationId ? 'read' : error ? 'failed' : 'reading')
  const people = [list(input.operatives), list(input.roster)]
  return {
    workingHours: after(input.workingHours.read ? 'read' : input.workingHours.over ? 'failed' : 'reading'),
    people: after(people.includes('failed') ? 'failed' : people.includes('reading') ? 'reading' : 'read'),
    bookings: after(input.bookings),
    managerSiteBookings: after(input.managerSiteBookings),
    requests: after(input.requests),
    reviews: after(input.reviews),
  }
}
