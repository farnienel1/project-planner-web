/**
 * The toolbox talk library (rulebook §39, 1.162.0): the built-in talks, the platform's
 * extra talks and a job's own talks as one list, and the search, trade chips and groups a talk picker shows.
 *
 * The built-in talks ship inside the packed script (`toolboxTalkLibraryPacked.ts`). They are shown, never written into a
 * job (§1 "Never re-save what you didn't change"): a job stores a talk only when that talk is issued or uploaded there.
 */
import { documentInstantMs } from './peopleDocuments'
import { parseHealthSafetyTalk, type HSTalkDocument } from './recordsDocuments'
import {
  TOOLBOX_TALK_DEFAULT_TITLE,
  displayTalkTitle,
  isPlaceholderTalkTitle,
  talkFileNameHint,
  toolboxTalkTradeText,
} from './toolboxTalkSigning'

export type ToolboxLibraryTalk = {
  id: string
  referenceCode?: string | null
  title: string
  category: string
  isGeneral: boolean
  trades: string[]
  purpose: string
  keyPoints: string[]
  source: string
  status: string
  fileURL?: string | null
}

/** iOS master-library trade order. General is a real category, not an empty-trades leftover. */
export const TALK_CATEGORY_ORDER = [
  'General',
  'Electrical',
  'Mechanical',
  'Plumbing & Gas',
  'Groundworks',
  'Scaffolding',
  'Brick & Block',
  'Joinery',
  'Drylining',
  'Painting',
  'Roofing',
  'Demolition',
  'Steel Fixing',
  'Plant',
] as const

function talkKey(talk: Pick<ToolboxLibraryTalk, 'id' | 'referenceCode'>): string {
  return (talk.referenceCode || talk.id).trim().toUpperCase()
}

export function canonicalTalkCategory(category: string): string {
  const trimmed = category.trim()
  if (!trimmed) return 'General'
  const match = TALK_CATEGORY_ORDER.find((item) => item.toLowerCase() === trimmed.toLowerCase())
  if (match) return match
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

function isGeneralTalk(talk: Pick<ToolboxLibraryTalk, 'isGeneral' | 'category' | 'trades'>): boolean {
  const category = canonicalTalkCategory(talk.category)
  if (category.toLowerCase() === 'general') return true
  return talk.isGeneral && talk.trades.length === 0
}

function talkMatchesFilter(talk: Pick<ToolboxLibraryTalk, 'isGeneral' | 'category' | 'trades'>, wanted: string): boolean {
  if (talk.trades.some((item) => item.trim().toLowerCase() === wanted)) return true
  return canonicalTalkCategory(talk.category).toLowerCase() === wanted
}

function categoryRank(category: string): number {
  const index = TALK_CATEGORY_ORDER.findIndex((item) => item.toLowerCase() === category.trim().toLowerCase())
  return index === -1 ? TALK_CATEGORY_ORDER.length + 1 : index
}

export function overlayToolboxLibraries<T extends ToolboxLibraryTalk>(base: T[], extra: T[]): T[] {
  const merged = new Map<string, T>()
  for (const talk of base) merged.set(talkKey(talk), talk)
  for (const talk of extra) {
    const key = talkKey(talk)
    const existing = merged.get(key)
    if (!existing) {
      merged.set(key, talk)
      continue
    }
    if (!existing.fileURL && talk.fileURL) merged.set(key, { ...existing, fileURL: talk.fileURL })
  }
  return Array.from(merged.values())
}

export function filterToolboxTalks<T extends ToolboxLibraryTalk>(talks: T[], search: string, trade: string): T[] {
  const q = search.trim().toLowerCase()
  const tradeFilter = trade.trim()
  return talks.filter((talk) => {
    if (tradeFilter && tradeFilter !== 'All') {
      const wanted = tradeFilter.toLowerCase()
      if (wanted === 'general') {
        if (!isGeneralTalk(talk)) return false
      } else if (!talkMatchesFilter(talk, wanted)) {
        return false
      }
    }
    if (!q) return true
    return (
      talk.title.toLowerCase().includes(q) ||
      talk.purpose.toLowerCase().includes(q) ||
      talk.category.toLowerCase().includes(q) ||
      (talk.referenceCode || '').toLowerCase().includes(q) ||
      talk.trades.some((item) => item.toLowerCase().includes(q))
    )
  })
}

export function talkTradeFilters(talks: ToolboxLibraryTalk[]): string[] {
  const trades = new Set<string>()
  let hasGeneral = false
  for (const talk of talks) {
    if (isGeneralTalk(talk)) hasGeneral = true
    for (const trade of talk.trades) {
      if (trade.trim()) trades.add(trade.trim())
    }
  }
  const ordered = TALK_CATEGORY_ORDER.filter((item) => item !== 'General' && trades.has(item))
  const extras = Array.from(trades)
    .filter((item) => !TALK_CATEGORY_ORDER.includes(item as (typeof TALK_CATEGORY_ORDER)[number]))
    .sort((a, b) => a.localeCompare(b))
  return ['All', ...(hasGeneral ? ['General'] : []), ...ordered, ...extras]
}

export function groupTalksByCategory<T extends ToolboxLibraryTalk>(talks: T[]): { category: string; talks: T[] }[] {
  const map = new Map<string, T[]>()
  for (const talk of talks) {
    const category = canonicalTalkCategory(talk.category || 'General')
    const list = map.get(category) || []
    list.push(talk)
    map.set(category, list)
  }
  return Array.from(map.entries())
    .map(([category, grouped]) => ({
      category,
      talks: [...grouped].sort((a, b) => a.title.localeCompare(b.title)),
    }))
    .sort((a, b) => categoryRank(a.category) - categoryRank(b.category) || a.category.localeCompare(b.category))
}

function repairedLibraryTalk<T extends ToolboxLibraryTalk>(stored: T, catalog: T): T {
  const repaired: T = {
    ...stored,
    source: 'library',
    status: stored.status.trim().toLowerCase() === 'draft' ? 'draft' : 'approved',
    title: isPlaceholderTalkTitle(stored.title) ? catalog.title : stored.title,
  }
  const purpose = stored.purpose.trim()
  if (!purpose || isPlaceholderTalkTitle(purpose)) repaired.purpose = catalog.purpose
  if (stored.keyPoints.every((point) => !point.trim())) repaired.keyPoints = catalog.keyPoints
  if (stored.trades.length === 0 && catalog.trades.length > 0) {
    repaired.trades = catalog.trades
    repaired.isGeneral = catalog.isGeneral
    repaired.category = catalog.category
  }
  if (stored.category !== catalog.category && isPlaceholderTalkTitle(stored.title)) {
    repaired.category = catalog.category
    repaired.isGeneral = catalog.isGeneral
  }
  repaired.title = catalog.title
  return repaired
}

function withUploadTitle<T extends ToolboxLibraryTalk>(talk: T): T {
  const uploaded: T = { ...talk, source: 'uploaded', title: displayTalkTitle(talk.title) }
  if (isPlaceholderTalkTitle(uploaded.title)) {
    const hint = talkFileNameHint(uploaded.fileURL)
    if (hint) uploaded.title = hint
  }
  if (isPlaceholderTalkTitle(uploaded.title)) uploaded.title = TOOLBOX_TALK_DEFAULT_TITLE
  return uploaded
}

/**
 * iOS ToolboxTalkLibrary.merge. Catalogue ids keep the real talk.
 * Stored rows titled "TBT" or a bare TBT- code are dropped unless they are an upload with a file.
 */
export function mergeToolboxTalks<T extends ToolboxLibraryTalk>(
  catalog: T[],
  platform: T[],
  stored: T[]
): T[] {
  const catalogById = new Map<string, T>()
  for (const talk of catalog) catalogById.set(talk.id, talk)

  const byId = new Map<string, T>(catalogById)
  for (const talk of platform) {
    if (isPlaceholderTalkTitle(talk.title)) continue
    if (catalogById.has(talk.id)) continue
    byId.set(talk.id, talk)
  }

  const merged: T[] = []
  const seen = new Set<string>()
  for (const talk of stored) {
    if (seen.has(talk.id)) continue
    seen.add(talk.id)
    const catalogTalk = catalogById.get(talk.id)
    if (catalogTalk) {
      merged.push(repairedLibraryTalk(talk, catalogTalk))
      byId.delete(talk.id)
      continue
    }
    const fileURL = (talk.fileURL || '').trim()
    if (talk.source === 'uploaded' || fileURL) {
      merged.push(withUploadTitle(talk))
      continue
    }
    const titled = { ...talk, title: displayTalkTitle(talk.title) }
    if (isPlaceholderTalkTitle(titled.title)) continue
    merged.push(titled)
  }

  const leftovers = Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id))
  for (const leftover of leftovers) {
    if (seen.has(leftover.id)) continue
    const catalogTalk = catalogById.get(leftover.id)
    merged.push(catalogTalk ? { ...leftover, title: catalogTalk.title } : leftover)
  }
  return merged
}

export function talkMatchesId(talk: Pick<ToolboxLibraryTalk, 'id' | 'referenceCode'>, talkId: string): boolean {
  const id = talkId.trim().toLowerCase()
  if (!id) return false
  return talk.id.toLowerCase() === id || (talk.referenceCode || '').trim().toLowerCase() === id
}

export function findTalkForIssue<T extends ToolboxLibraryTalk>(
  issue: { talkId: string },
  libraryTalks: T[],
  projectTalks: T[]
): T | undefined {
  const fromLibrary = libraryTalks.find((talk) => talkMatchesId(talk, issue.talkId))
  if (fromLibrary) return fromLibrary
  const fromProject = projectTalks.find((talk) => talkMatchesId(talk, issue.talkId))
  if (fromProject && !isPlaceholderTalkTitle(fromProject.title)) return fromProject
  const ref = (fromProject?.referenceCode || issue.talkId).trim()
  if (!ref) return undefined
  return (
    libraryTalks.find((talk) => talkMatchesId(talk, ref)) ||
    projectTalks.find((talk) => talkMatchesId(talk, ref) && !isPlaceholderTalkTitle(talk.title))
  )
}

/** The documents under `platformConfig` that may hold extra talks. The first one with talks is used, the others are not read. */
export const TOOLBOX_PLATFORM_LIBRARY_DOC_IDS = ['toolboxTalkLibrary', 'toolboxLibrary', 'healthSafetyLibrary'] as const

/** The talks of one of those documents. A row with no id is left out. */
export function toolboxPlatformLibraryTalks(data: unknown): HSTalkDocument[] {
  if (!data || typeof data !== 'object') return []
  const map = data as Record<string, unknown>
  return readTalks(map.talks ?? map.toolboxTalks ?? map.items)
}

/** A list of talks, as stored or already read, through the one reader. A row that is not a talk (null, no id) is skipped. */
function readTalks(rows: unknown): HSTalkDocument[] {
  if (!Array.isArray(rows)) return []
  const talks: HSTalkDocument[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const talk = parseHealthSafetyTalk(row as Record<string, unknown>)
    // A row already read holds its time as `updatedAtMs`, which the reader does not look for.
    if (talk) talks.push({ ...talk, updatedAtMs: talk.updatedAtMs ?? documentInstantMs((row as Record<string, unknown>).updatedAtMs) })
  }
  return talks
}

export const TOOLBOX_TALK_PICKER_COPY = {
  searchPlaceholder: 'Search toolbox talks',
  emptyText: 'No talks match this search.',
} as const

/** The code a talk is known by, or nothing. */
export function toolboxTalkReference(talk: Pick<ToolboxLibraryTalk, 'referenceCode'>): string {
  return (talk.referenceCode ?? '').trim()
}

/** The small line under a talk: "TBT-GEN-001 · library · General". */
export function toolboxTalkDetailText(
  talk: Pick<ToolboxLibraryTalk, 'referenceCode' | 'source' | 'trades'>
): string {
  return [toolboxTalkReference(talk), talk.source, talk.trades.join(', ') || 'General'].filter(Boolean).join(' · ')
}

export function toolboxTalkCountText(count: number): string {
  return `${count} talks`
}

export type ToolboxTalkPickerInput = {
  /** The built-in talks. Left out by a caller of the packed script, which has them. */
  library: readonly ToolboxLibraryTalk[]
  /** `toolboxPlatformLibraryTalks` of the platform document, or none. */
  platformTalks?: readonly unknown[] | null
  /** The job's own talks: the document's `talks` as stored, or as `parseHealthSafetyDocument` gives them. */
  storedTalks?: readonly unknown[] | null
}

/** What a talk's row in the library shows, in the iPhone's words (Android P667). */
export const TOOLBOX_TALK_STATUS_TEXT = { approved: 'Approved', draft: 'Draft' } as const
export const TOOLBOX_TALK_UPLOADED_TEXT = 'Your upload'

export type ToolboxTalkPickerRow = {
  id: string
  reference: string
  title: string
  detailText: string
  hasFile: boolean
  /** The talk's purpose line; '' when it has none. */
  purpose: string
  /** `toolboxTalkTradeText`. */
  tradeText: string
  /** `TOOLBOX_TALK_STATUS_TEXT`: a talk is approved unless it is stored as a draft. */
  statusText: string
  approved: boolean
  /** The organisation added it itself: `TOOLBOX_TALK_UPLOADED_TEXT`. */
  uploaded: boolean
}

export type ToolboxTalkPicker = {
  total: number
  count: number
  countText: string
  trades: string[]
  groups: { category: string; talks: ToolboxTalkPickerRow[] }[]
  searchPlaceholder: string
  emptyText: string
}

/** Every talk that can be issued on a job: built-in, platform extras, then the job's own (`mergeToolboxTalks`). */
export function toolboxTalksForJob(input: ToolboxTalkPickerInput): ToolboxLibraryTalk[] {
  const library = [...input.library]
  const extras: ToolboxLibraryTalk[] = readTalks(input.platformTalks)
  const platform = extras.length > 0 ? overlayToolboxLibraries(library, extras) : library
  return mergeToolboxTalks(library, platform, readTalks(input.storedTalks))
}

/** One talk's row in the library. */
export function toolboxTalkPickerRow(talk: ToolboxLibraryTalk): ToolboxTalkPickerRow {
  const approved = (talk.status ?? '').trim().toLowerCase() !== 'draft'
  return {
    id: talk.id,
    reference: toolboxTalkReference(talk),
    title: talk.title,
    detailText: toolboxTalkDetailText(talk),
    hasFile: Boolean((talk.fileURL ?? '').trim()),
    purpose: talk.purpose ?? '',
    tradeText: toolboxTalkTradeText(talk),
    statusText: approved ? TOOLBOX_TALK_STATUS_TEXT.approved : TOOLBOX_TALK_STATUS_TEXT.draft,
    approved,
    uploaded: talk.source === 'uploaded',
  }
}

/** The talk picker's list for a search and a trade chip. */
export function toolboxTalkPicker(
  input: ToolboxTalkPickerInput & { search?: string | null; trade?: string | null }
): ToolboxTalkPicker {
  const talks = toolboxTalksForJob(input)
  const visible = filterToolboxTalks(talks, input.search ?? '', input.trade ?? '')
  return {
    total: talks.length,
    count: visible.length,
    countText: toolboxTalkCountText(visible.length),
    trades: talkTradeFilters(talks),
    groups: groupTalksByCategory(visible).map((group) => ({
      category: group.category,
      talks: group.talks.map(toolboxTalkPickerRow),
    })),
    searchPlaceholder: TOOLBOX_TALK_PICKER_COPY.searchPlaceholder,
    emptyText: TOOLBOX_TALK_PICKER_COPY.emptyText,
  }
}

/** The whole talk behind a picker row, by id or reference; null when it is not in the list. */
export function toolboxTalkById(input: ToolboxTalkPickerInput & { talkId: string }): ToolboxLibraryTalk | null {
  return toolboxTalksForJob(input).find((talk) => talkMatchesId(talk, input.talkId)) ?? null
}
