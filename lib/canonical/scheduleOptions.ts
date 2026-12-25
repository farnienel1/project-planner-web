/**
 * My Schedule / Book labour "other locations" (`organizations/{orgId}.settings.myScheduleOptions`).
 *
 * - `enabledScheduleLocations`: the selectable built-ins (Office, Working from home, Site survey,
 *   each behind its show toggle) then every custom item whose `customItemEnabled[name]` is not false.
 * - `scheduleOptionsWriteFields`: the map a save writes. Names are trimmed, blanks dropped and
 *   duplicates removed case-insensitively (first spelling wins). The list is exactly the one given:
 *   never merged with the stored list, so a deleted item stays deleted.
 * - `selfBookingPlaceSearch`: the search box on the first page of the phones' "Book yourself in".
 */
import type { MyScheduleOptions } from './organizationSettings'
import { phoneText, phoneTextHolds } from './phoneText'

export type ScheduleLocationType = 'office' | 'working_from_home' | 'site_survey' | 'custom'

export type ScheduleLocation = {
  id: string
  title: string
  locationType: ScheduleLocationType
  customLocationName?: string
}

function cleanItems(items: unknown): string[] {
  if (!Array.isArray(items)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const name = typeof raw === 'string' ? raw.trim() : ''
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

function enabledFlag(map: Record<string, boolean> | undefined, name: string): boolean {
  if (!map) return true
  if (typeof map[name] === 'boolean') return map[name]
  const lower = name.toLowerCase()
  for (const [key, value] of Object.entries(map)) {
    if (key.trim().toLowerCase() === lower && typeof value === 'boolean') return value
  }
  return true
}

export function enabledScheduleLocations(options: Partial<MyScheduleOptions> | null | undefined): ScheduleLocation[] {
  const opts = options ?? {}
  const rows: ScheduleLocation[] = []
  if (opts.showOffice !== false) rows.push({ id: 'office', title: 'Office', locationType: 'office' })
  if (opts.showWorkingFromHome !== false) {
    rows.push({ id: 'wfh', title: 'Working from home', locationType: 'working_from_home' })
  }
  if (opts.showSiteSurvey !== false) rows.push({ id: 'survey', title: 'Site survey', locationType: 'site_survey' })
  for (const name of cleanItems(opts.customItems)) {
    if (!enabledFlag(opts.customItemEnabled, name)) continue
    rows.push({ id: `custom:${name}`, title: name, locationType: 'custom', customLocationName: name })
  }
  return rows
}

/** The `settings.myScheduleOptions` map to write (dotted update on the organisation document). */
export function scheduleOptionsWriteFields(options: Partial<MyScheduleOptions>): {
  showOffice: boolean
  showWorkingFromHome: boolean
  showSiteSurvey: boolean
  customItems: string[]
  customItemEnabled: Record<string, boolean>
} {
  const customItems = cleanItems(options.customItems)
  const customItemEnabled: Record<string, boolean> = {}
  for (const name of customItems) customItemEnabled[name] = enabledFlag(options.customItemEnabled, name)
  return {
    showOffice: options.showOffice !== false,
    showWorkingFromHome: options.showWorkingFromHome !== false,
    showSiteSurvey: options.showSiteSurvey !== false,
    customItems,
    customItemEnabled,
  }
}

/** In the empty search box of "Book yourself in". */
export const SELF_BOOKING_SEARCH_PLACEHOLDER = 'Search office, project, small works...'
/** Under "My projects and small works" with no row to show. */
export const SELF_BOOKING_NO_OWN_JOBS_MESSAGE = 'No projects or small works assigned to you.'

type SelfBookingJob = { jobNumber?: string | null; siteName?: string | null }

/**
 * P774 (moved from the iPhone, unchanged): what the search on the first page of "Book yourself in" keeps of each list, in
 * the order given. What is typed, trimmed and in lower case, is found as one piece anywhere in the row's title: a place's
 * name, or a job's number and site name with a space between. The line under the title (the client, "Custom location") is
 * not searched. Accents count; nothing typed keeps every row.
 *
 * The caller gives the lists the page shows: `locations` (`enabledScheduleLocations`, none for a person who may book jobs
 * only), the person's own jobs, and the live ones. The page keeps its three headings whatever is typed. The person's own
 * jobs are one list, projects first, and `ownJobsMessage` stands there when none is left, also when they have jobs and
 * none matches. "Projects" and "Small works" say their `CountText` and open on the rows given here.
 */
export function selfBookingPlaceSearch<L extends { title: string }, J extends SelfBookingJob>(input: {
  locations?: ReadonlyArray<L> | null
  ownProjects?: ReadonlyArray<J> | null
  ownSmallWorks?: ReadonlyArray<J> | null
  projects?: ReadonlyArray<J> | null
  smallWorks?: ReadonlyArray<J> | null
  query?: string | null
}): {
  locations: L[]
  ownProjects: J[]
  ownSmallWorks: J[]
  ownJobsMessage: string | null
  projects: J[]
  smallWorks: J[]
  projectsCountText: string
  smallWorksCountText: string
} {
  const query = phoneText(input?.query?.trim())
  const keep = <T>(rows: ReadonlyArray<T> | null | undefined, title: (row: T) => string): T[] =>
    (rows ?? []).filter((row) => query === '' || phoneTextHolds(phoneText(title(row)), query))
  const jobTitle = (job: J) => `${job.jobNumber ?? ''} ${job.siteName ?? ''}`
  const ownProjects = keep(input?.ownProjects, jobTitle)
  const ownSmallWorks = keep(input?.ownSmallWorks, jobTitle)
  const projects = keep(input?.projects, jobTitle)
  const smallWorks = keep(input?.smallWorks, jobTitle)
  return {
    locations: keep(input?.locations, (place) => place.title),
    ownProjects,
    ownSmallWorks,
    ownJobsMessage: ownProjects.length + ownSmallWorks.length === 0 ? SELF_BOOKING_NO_OWN_JOBS_MESSAGE : null,
    projects,
    smallWorks,
    projectsCountText: `${projects.length} active`,
    smallWorksCountText: `${smallWorks.length} active`,
  }
}
