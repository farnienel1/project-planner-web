/**
 * Rulebook 1.135.0 §35 (Android P381): the small detail line under a row of the More sheet — "12 on file",
 * "4 in progress", "3 open", "9 team members", "2 active", "5 expiring" — with exactly the iPhone's counts and words
 * (`MainMenuCatalog.subtitle` / `toolBadge`). Words are always plural and 0 is shown, except Qualifications, which
 * shows nothing when no qualification is expiring. Web's menu shows no detail line.
 */

import { qualificationExpiryCount, type QualificationExpiryCountInput } from './homeOverview'
import { visibleJobs, worksListMembership, worksTabCounts, type WorksListJob } from './worksLists'
import type { JobAccessViewer, WorkCatalogue } from './staffAccess'
import { zoneOrLondon } from './dayKeys'
import { isPlaceholderManagerRosterRow, isPlaceholderOperativeRosterRow } from './rosterPlaceholders'

export const MAIN_MENU_DETAIL_ROW_IDS = ['clients', 'projects', 'small_works', 'operatives', 'managers', 'qualifications'] as const
export type MainMenuDetailRowId = (typeof MAIN_MENU_DETAIL_ROW_IDS)[number]

/** An `operatives` / `managers` row as `parseOperativeDocument` / `parseManagerDocument` read it. */
export type MainMenuRosterRow = {
  id: string
  email?: string | null
  isActive?: boolean | null
  name?: string | null
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
}

export type MainMenuRowDetailsInput = {
  /** The organisation's clients (`clients`); only the number is read. */
  clients?: ReadonlyArray<unknown> | null
  /** Projects and small works as the job readers give them (`parseJobDocument`), with their `collection`. */
  jobs?: ReadonlyArray<WorksListJob> | null
  /** The roster rows. Placeholder rows are left out with the iPhone's tests (`isPlaceholderOperativeRosterRow`, `isPlaceholderManagerRosterRow`). */
  people?: { operatives?: ReadonlyArray<MainMenuRosterRow> | null; managers?: ReadonlyArray<MainMenuRosterRow> | null } | null
  /** The operatives' qualification rows, as `qualificationExpiryCount` takes them (the whole company). */
  qualifications?: QualificationExpiryCountInput['operatives'] | null
  /** The signed-in person (`JobAccessViewer`); null gives 0 projects and small works. */
  viewer?: JobAccessViewer | null
  /** Now (ISO-8601 UTC). */
  referenceIso: string
  /** The organisation's IANA zone. */
  timeZone?: string | null
}

function notPlaceholder<T>(rows: ReadonlyArray<T | null | undefined> | null | undefined, isPlaceholder: (row: T) => boolean): T[] {
  return (Array.isArray(rows) ? rows : []).filter((row): row is T => Boolean(row) && !isPlaceholder(row as T))
}

/**
 * P381: the detail line of each More-sheet row, keyed by row id (null when the row shows none). Projects and small
 * works are the number the list shows under Active for this viewer: `worksTabCounts(visibleJobs(worksListMembership(
 * jobs, kind), viewer, { operatives, managers })).active` — no bookings, tasks or deadlines (the iPhone has none loaded
 * there), so an operative's count is usually 0. Operatives counts the active rows; Managers counts every row (not only
 * active ones), as the iPhone does. Qualifications is `qualificationExpiryCount(...).total` (expired and expiring
 * within a month), null when 0.
 */
export function mainMenuRowDetails(input: MainMenuRowDetailsInput): Record<MainMenuDetailRowId, string | null> {
  const timeZone = zoneOrLondon(input?.timeZone)
  const now = input?.referenceIso
  const operatives = notPlaceholder(input?.people?.operatives, isPlaceholderOperativeRosterRow)
  const managers = notPlaceholder(input?.people?.managers, isPlaceholderManagerRosterRow)
  const context = {
    operatives: operatives.map((row) => ({ id: row.id, email: row.email ?? '' })),
    managers: managers.map((row) => ({ id: row.id, email: row.email ?? '' })),
  }
  const active = (kind: WorkCatalogue) =>
    worksTabCounts(visibleJobs(worksListMembership(input?.jobs || [], kind), input?.viewer ?? null, context), now, timeZone).active
  const expiring = qualificationExpiryCount({
    referenceIso: String(now ?? ''),
    timeZone,
    operatives: notPlaceholder(
      input?.qualifications as ReadonlyArray<QualificationExpiryCountInput['operatives'][number]>,
      (row) => isPlaceholderOperativeRosterRow(row as Parameters<typeof isPlaceholderOperativeRosterRow>[0])
    ),
  }).total
  const clients = Array.isArray(input?.clients) ? input.clients.length : 0
  return {
    clients: `${clients} on file`,
    projects: `${active('projects')} in progress`,
    small_works: `${active('smallWorks')} open`,
    operatives: `${operatives.filter((row) => row.isActive !== false).length} team members`,
    managers: `${managers.length} active`,
    qualifications: expiring > 0 ? `${expiring} expiring` : null,
  }
}
