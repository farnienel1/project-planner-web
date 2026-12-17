/**
 * Rulebook 1.128.0 §1, §21 (Android P222–P224): the Create project / Create small works / Edit job form and the job
 * document it saves. Before 1.128.0 web (`projectPayload.ts`) and iOS (`FirebaseBackend.jobDocumentPayload`) each
 * built the document in app code.
 */
import type { CreateDocumentResult } from './createWrites'
import { dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime'
import { notificationDocumentId } from './bookingLeaveNotices'
import { zoneOrLondon } from './dayKeys'
import { formatPostcodeForSave } from './jobLocation'
import { companyActivityRecipients } from './notificationRecipients'
import { jobManagerRequiredError, jobTypeDisplayName, jobTypeStoredFields } from './peopleAccess'
import { documentInstantMs } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { JOB_MANAGER_LIST_FIELDS, jobManagerUserIds, stableManagerId, type JobManagerAccount, type JobManagerRosterRow } from './staffAccess'
import { jobWriteFields } from './workDocumentReaders'

export type JobFormCollection = 'projects' | 'smallWorks'

export type JobFormInput = {
  jobNumber?: string | null
  siteName?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  townCity?: string | null
  postcode?: string | null
  /** The picked client (`clients/{id}`); null until one is picked. */
  client?: { id?: string | null; name?: string | null; email?: string | null; phone?: string | null } | null
  /** YYYY-MM-DD, the organisation's calendar days. */
  startDay?: string | null
  endDay?: string | null
  /** The name picked in the job type list ("CAT A", "Maintenance", a custom type); blank = the collection's default. */
  jobTypeName?: string | null
  /** The picked managers' ids as a job stores them, in order (the first is the primary). */
  managerIds?: ReadonlyArray<string> | null
  /** The primary manager's name, for the legacy `manager` label. Never "Custom". */
  primaryManagerName?: string | null
  description?: string | null
  /** True in "Map pin" mode. A pin counts only with a real latitude and longitude. */
  useMapPin?: boolean | null
  latitude?: number | null
  longitude?: number | null
  /** Edit only: left as stored when not given. */
  isLive?: boolean | null
  hiddenOperativeUserIds?: ReadonlyArray<string> | null
}

export type JobFormField = 'jobNumber' | 'siteName' | 'client' | 'managers' | 'addressLine1' | 'townCity' | 'postcode'

/** The seven required fields, in the order the form shows them. */
export const JOB_FORM_REQUIRED_FIELDS: ReadonlyArray<JobFormField> = [
  'jobNumber', 'siteName', 'client', 'managers', 'addressLine1', 'townCity', 'postcode',
]
export const JOB_FORM_CLIENT_REQUIRED_MESSAGE = 'Please select a client'
export const JOB_FORM_INCOMPLETE_MESSAGE = 'Fill the 7 required fields to continue'
export const JOB_FORM_EDIT_INCOMPLETE_MESSAGE = 'Fill the required fields to continue'
export const JOB_FORM_LOCATION_REQUIRED_MESSAGE = 'Enter an address or drop a map pin.'
export const JOB_FORM_DATES_REQUIRED_MESSAGE = 'Choose a start and an end date.'
export const JOB_FORM_END_BEFORE_START_MESSAGE = 'End date must be on or after start date.'
/** Days from the start day to the end day a new job opens with. */
export const JOB_FORM_DEFAULT_LENGTH_DAYS = { projects: 30, smallWorks: 7 } as const

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function dayParts(day: unknown): [number, number, number] | null {
  const match = DAY.exec(text(day))
  if (!match) return null
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const real = new Date(Date.UTC(year, month - 1, date))
  return real.getUTCMonth() === month - 1 && real.getUTCDate() === date ? [year, month, date] : null
}

function pinOf(input: JobFormInput): { latitude: number; longitude: number } | null {
  if (input.useMapPin !== true) return null
  const { latitude, longitude } = input
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null
  if (!(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) return null
  return { latitude, longitude }
}

const managerIdsOf = (input: JobFormInput): string[] => {
  const seen = new Set<string>()
  return (input.managerIds ?? []).map(text).filter((id) => id && !seen.has(id.toLowerCase()) && seen.add(id.toLowerCase()))
}

/** The end day a new job opens with: 30 days after the start for a project, 7 for small works. '' without a real day. */
export function jobFormDefaultEndDay(startDay: string, collection: JobFormCollection): string {
  const start = dayParts(startDay)
  if (!start) return ''
  const days = JOB_FORM_DEFAULT_LENGTH_DAYS[collection] ?? JOB_FORM_DEFAULT_LENGTH_DAYS.projects
  return new Date(Date.UTC(start[0], start[1] - 1, start[2] + days)).toISOString().slice(0, 10)
}

/** "2 months, 3 days" between two days, as the iPhone's Edit job says it; '' without both days or when the end is first. */
export function jobDurationText(startDay: string, endDay: string): string {
  const start = dayParts(startDay)
  const end = dayParts(endDay)
  if (!start || !end || text(endDay) < text(startDay)) return ''
  const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
  /** The start day moved on `months`, on the month's last day when it is shorter (31 Jan + 1 month = 28 Feb). */
  const moved = (months: number) => {
    const index = start[0] * 12 + start[1] - 1 + months
    const year = Math.floor(index / 12)
    const month = (index % 12) + 1
    return Date.UTC(year, month - 1, Math.min(start[2], lastDay(year, month)))
  }
  const finish = Date.UTC(end[0], end[1] - 1, end[2])
  let months = (end[0] - start[0]) * 12 + end[1] - start[1]
  if (moved(months) > finish) months -= 1
  const days = Math.round((finish - moved(months)) / 86_400_000)
  return `${months} months, ${days} days`
}

/**
 * What the form still needs. `missing` in screen order; a map pin stands for the three address fields. `firstError` is
 * the one message to show: the client or the managers when only that is missing, else "Fill the 7 required fields…",
 * then the dates. `editing` (Edit job): the managers are not required and the location has its own message.
 */
export function jobFormRequiredProgress(
  input: JobFormInput | null | undefined,
  options?: { collection?: JobFormCollection | null; editing?: boolean | null } | null
): { missing: JobFormField[]; filled: number; total: number; firstError: string | null; complete: boolean } {
  const form = input ?? {}
  const hasPin = pinOf(form) !== null
  const editing = options?.editing === true
  const required = JOB_FORM_REQUIRED_FIELDS.filter((field) => !(editing && field === 'managers'))
  const has: Record<JobFormField, boolean> = {
    jobNumber: text(form.jobNumber) !== '',
    siteName: text(form.siteName) !== '',
    client: text(form.client?.id) !== '',
    managers: managerIdsOf(form).length > 0,
    addressLine1: hasPin || text(form.addressLine1) !== '',
    townCity: hasPin || text(form.townCity) !== '',
    postcode: hasPin || text(form.postcode) !== '',
  }
  const missing = required.filter((field) => !has[field])
  const only = (fields: JobFormField[]) => missing.length > 0 && missing.every((field) => fields.includes(field))
  let firstError: string | null = null
  if (only(['client'])) firstError = JOB_FORM_CLIENT_REQUIRED_MESSAGE
  else if (only(['managers'])) firstError = jobManagerRequiredError([])
  else if (editing && only(['addressLine1', 'townCity', 'postcode'])) firstError = JOB_FORM_LOCATION_REQUIRED_MESSAGE
  else if (missing.length > 0) firstError = editing ? JOB_FORM_EDIT_INCOMPLETE_MESSAGE : JOB_FORM_INCOMPLETE_MESSAGE
  else if (!dayParts(form.startDay) || !dayParts(form.endDay)) firstError = JOB_FORM_DATES_REQUIRED_MESSAGE
  else if (text(form.endDay) < text(form.startDay)) firstError = JOB_FORM_END_BEFORE_START_MESSAGE
  return { missing, filled: required.length - missing.length, total: required.length, firstError, complete: firstError === null }
}

const managerLabel = (name: unknown): string => {
  const value = text(name)
  return value.toLowerCase() === 'custom' ? '' : value
}

function addressFields(input: JobFormInput): Record<string, string> {
  const address = {
    addressLine1: text(input.addressLine1),
    addressLine2: text(input.addressLine2),
    townCity: text(input.townCity),
    postcode: formatPostcodeForSave(input.postcode),
  }
  return { ...address, siteAddress: Object.values(address).filter(Boolean).join(', ') }
}

const clientMap = (client: JobFormInput['client']) => ({
  id: text(client?.id), name: text(client?.name), email: text(client?.email), phone: text(client?.phone),
})

/**
 * A new `projects/{id}` / `smallWorks/{id}` in the create-document form (`createWrites.ts`). Refused with the codes of
 * the missing fields, `invalid_dates`, `missing_id` or `missing_organization`. Text is trimmed; a blank description is
 * ''; `client.email` / `phone` are ''; a job with no pin stores no latitude or longitude; `startDate` / `endDate` are
 * the first instant of the organisation's day; `hiddenOperativeUserIds` is []; `customJobType` only when it is not the
 * collection's default type (`jobTypeStoredFields`).
 */
export function jobCreateDocument(
  input: JobFormInput & { id?: string | null },
  context: {
    organizationId: string
    collection: JobFormCollection
    nowIso: string
    timeZone?: string | null
    managers?: ReadonlyArray<JobManagerRosterRow> | null
    accounts?: ReadonlyArray<JobManagerAccount> | null
  }
): CreateDocumentResult {
  const zone = zoneOrLondon(context?.timeZone)
  const id = text(input?.id)
  const organizationId = text(context?.organizationId)
  const createdAt = documentInstantMs(context?.nowIso)
  const progress = jobFormRequiredProgress(input, { collection: context?.collection })
  const errors: string[] = []
  if (!id || id.includes('/')) errors.push('missing_id')
  if (!organizationId) errors.push('missing_organization')
  if (createdAt === null) errors.push('missing_created_at')
  errors.push(...progress.missing.map((field) => `missing_${field}`))
  if (progress.missing.length === 0 && !progress.complete) errors.push('invalid_dates')
  if (errors.length > 0) return { ok: false, errors }
  const managerIds = managerIdsOf(input)
  const userIds = jobManagerUserIds({ managerIds }, context.managers, context.accounts)
  const type = jobTypeStoredFields(input.jobTypeName, context.collection)
  const pin = pinOf(input)
  const label = managerLabel(input.primaryManagerName)
  const set: Record<string, unknown> = {
    organizationId,
    jobNumber: text(input.jobNumber),
    siteName: text(input.siteName),
    ...addressFields(input),
    client: clientMap(input.client),
    startDate: dateFromDayKeyInZone(text(input.startDay), zone).getTime(),
    endDate: dateFromDayKeyInZone(text(input.endDay), zone).getTime(),
    jobType: type.jobType,
    ...(type.customJobType ? { customJobType: type.customJobType } : {}),
    ...(label ? { manager: label } : {}),
    managerIds,
    managerId: managerIds[0],
    ...(userIds.length > 0 ? { managerUserIds: userIds } : {}),
    isLive: true,
    description: text(input.description),
    hiddenOperativeUserIds: [],
    usesMapPinForLocation: pin !== null,
    ...(pin ?? {}),
    createdAt,
  }
  return {
    ok: true,
    documentId: id,
    set,
    timestampFields: ['startDate', 'endDate', 'createdAt'],
    serverTimeFields: ['updatedAt'],
    withWriteMetadata: true,
  }
}

export type JobSaveFields = {
  /** The fields to write; those in `timestampFields` hold epoch milliseconds. */
  set: Record<string, unknown>
  remove: string[]
  timestampFields: string[]
  /** `updatedAt` when something changed. */
  serverTimeFields: string[]
  /** False: nothing changed, write nothing. */
  changed: boolean
}

const sameIds = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && a.every((id, index) => normalizeDocumentId(id) === normalizeDocumentId(b[index]))
const idsOf = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : [])

/**
 * Edit job: the partial update of only what the form changed (`jobWriteFields`). `stored` is the document as the editor
 * opened it (raw fields; its dates in any form `documentInstantMs` reads), never a fresher copy, so another device's
 * edit is not written back. A day, client, type or manager list that means the same as what is stored is left exactly
 * as stored. `mayChangeManagers` false (`canChangeJobManagers`): the manager list and its label are never written.
 * Moving from a map pin to an address removes the stored coordinates. The legacy `manager` label changes only with the
 * manager list. A field not given (null) is left as stored, an address line or a part of the same client included; send
 * '' to clear one.
 */
export function jobSaveFields(
  stored: Record<string, unknown> | null | undefined,
  input: JobFormInput,
  context: {
    collection: JobFormCollection
    timeZone?: string | null
    mayChangeManagers?: boolean | null
    managers?: ReadonlyArray<JobManagerRosterRow> | null
    accounts?: ReadonlyArray<JobManagerAccount> | null
  }
): JobSaveFields {
  const none: JobSaveFields = { set: {}, remove: [], timestampFields: [], serverTimeFields: [], changed: false }
  if (!stored || typeof stored !== 'object') return none
  const zone = zoneOrLondon(context?.timeZone)
  const before: Record<string, unknown> = { ...stored }
  const next: Record<string, unknown> = {}
  /** Written only when it reads differently: a stored value with stray spaces, or none for a blank, stays as it is. */
  const put = (key: string, value: string) => {
    if (text(stored[key]) !== value) next[key] = value
  }
  const jobNumber = typeof stored.jobNumber === 'number' ? String(stored.jobNumber) : text(stored.jobNumber)
  if (input.jobNumber != null && text(input.jobNumber) !== jobNumber) next.jobNumber = text(input.jobNumber)
  if (input.siteName != null) put('siteName', text(input.siteName))
  if (input.description != null) put('description', text(input.description))
  if (input.addressLine1 != null || input.addressLine2 != null || input.townCity != null || input.postcode != null) {
    const lines = ['addressLine1', 'addressLine2', 'townCity', 'postcode'] as const
    const address = addressFields(Object.fromEntries(lines.map((key) => [key, input[key] ?? text(stored[key])])))
    if (lines.some((key) => text(stored[key]) !== address[key])) Object.assign(next, address)
  }
  for (const [key, day] of [['startDate', input.startDay], ['endDate', input.endDay]] as const) {
    if (!dayParts(day)) continue
    const at = documentInstantMs(stored[key])
    if (at !== null) before[key] = at
    if (at === null || dayKeyInZone(new Date(at), zone) !== text(day)) next[key] = dateFromDayKeyInZone(text(day), zone).getTime()
  }
  if (text(input.client?.id)) {
    const was = clientMap(stored.client as JobFormInput['client'])
    const same = normalizeDocumentId(was.id) === normalizeDocumentId(input.client?.id)
    // The same client with a part left out (name, email, phone) keeps what is stored.
    const client = clientMap(
      same ? { ...was, ...Object.fromEntries(Object.entries(input.client ?? {}).filter(([, value]) => value != null)) } : input.client
    )
    if (!same || was.name !== client.name || was.email !== client.email || was.phone !== client.phone)
      next.client = client
  }
  if (text(input.jobTypeName)) {
    const type = jobTypeStoredFields(input.jobTypeName, context.collection)
    const shown = (job: { jobType?: unknown; customJobType?: unknown }) => jobTypeDisplayName(job, context.collection)
    // The type as shown for the stored job, left as it is, rewrites nothing — a wrong stored type stays visible (P19 Q5).
    if (shown(stored) !== shown(type) && shown(stored) !== text(input.jobTypeName)) Object.assign(next, type)
  }
  if (input.useMapPin != null) {
    const pin = pinOf(input)
    if (pin) Object.assign(next, pin, { usesMapPinForLocation: true })
    else if (stored.usesMapPinForLocation === true) Object.assign(next, { latitude: null, longitude: null, usesMapPinForLocation: false })
  }
  if (typeof input.isLive === 'boolean' && (stored.isLive !== false) !== input.isLive) next.isLive = input.isLive
  if (Array.isArray(input.hiddenOperativeUserIds) && !sameIds(idsOf(stored.hiddenOperativeUserIds), idsOf(input.hiddenOperativeUserIds)))
    next.hiddenOperativeUserIds = idsOf(input.hiddenOperativeUserIds)
  if (context.mayChangeManagers !== false && Array.isArray(input.managerIds)) {
    const was = idsOf(stored.managerIds).length > 0 ? idsOf(stored.managerIds) : [text(stored.managerId)].filter(Boolean)
    const ids = managerIdsOf(input)
    if (!sameIds(was, ids)) {
      const account = (list: string[]) => jobManagerUserIds({ managerIds: list }, context.managers, context.accounts).map(normalizeDocumentId)
      const removed = was.filter((id) => !ids.some((kept) => normalizeDocumentId(kept) === normalizeDocumentId(id)))
      const gone = new Set([...account(removed), ...removed.map((id) => normalizeDocumentId(id.replace(/^user:/i, '')))])
      const emails = new Set([
        ...(context.accounts ?? []).filter((row) => gone.has(normalizeDocumentId(row.id))).map((row) => text(row.email).toLowerCase()),
        // A removed manager whose account is inactive is found through their managers row.
        ...(context.managers ?? [])
          .filter((row) => removed.some((id) => [row.id, stableManagerId(row.id)].some((own) => normalizeDocumentId(own) === normalizeDocumentId(id))))
          .map((row) => text(row.email).toLowerCase()),
      ])
      emails.delete('')
      for (const row of context.accounts ?? []) if (emails.has(text(row.email).toLowerCase())) gone.add(normalizeDocumentId(row.id))
      const userIds = jobManagerUserIds({ managerIds: ids }, context.managers, context.accounts)
      // A stored account id this device cannot name is kept, unless it belongs to a manager just removed.
      const storedUserIds = idsOf(stored.managerUserIds).length > 0 ? idsOf(stored.managerUserIds) : idsOf(stored.assignedManagerUserIds)
      for (const id of storedUserIds) {
        const key = normalizeDocumentId(id)
        if (ids.length > 0 && !gone.has(key) && !userIds.some((other) => normalizeDocumentId(other) === key)) userIds.push(id)
      }
      next.managerIds = ids.length > 0 ? ids : null
      next.managerId = ids[0] ?? null
      next.managerUserIds = userIds.length > 0 ? userIds : null
      const label = managerLabel(input.primaryManagerName)
      if (label) put('manager', label)
    }
  }
  // Each group is written whole, so the rest of a touched group is filled from what is stored.
  for (const group of [['latitude', 'longitude', 'usesMapPinForLocation'], JOB_MANAGER_LIST_FIELDS.filter((key) => key !== 'assignedManagerUserIds')])
    if (group.some((key) => key in next)) for (const key of group) if (!(key in next) && before[key] !== undefined) next[key] = before[key]
  const write = jobWriteFields(before, next)
  const changed = Object.keys(write.set).length > 0 || write.remove.length > 0
  return {
    ...write,
    timestampFields: ['startDate', 'endDate'].filter((key) => key in write.set),
    serverTimeFields: changed ? ['updatedAt'] : [],
    changed,
  }
}

export type CompanyActivityNoticeRow = {
  /** The inbox row's id, the same however often it is built (`notificationCreateDocument`). */
  id: string
  type: string
  title: string
  message: string
  userId: string
  actorUserId: string
  organizationId: string
  relatedId: string | null
  catalogue: string | null
}

/** One company activity row per admin (`companyActivityRecipients`: never the person who did it). */
export function companyActivityNoticeRows(input: {
  type: string
  title: string
  message: string
  key: string
  relatedId: string | null
  catalogue?: string | null
  organizationId: string
  actorUserId: string
  /** So an admin with a second users document on their email is not told about their own action. */
  actorEmail?: string | null
  roster: Parameters<typeof companyActivityRecipients>[1]
}): CompanyActivityNoticeRow[] {
  const actor = text(input?.actorUserId)
  const organizationId = text(input?.organizationId)
  if (!actor || !organizationId) return []
  return companyActivityRecipients({ id: actor, email: text(input.actorEmail) || null }, input.roster).map((userId) => ({
    id: notificationDocumentId(`${input.key}|${userId}`),
    type: input.type,
    title: input.title,
    message: input.message,
    userId,
    actorUserId: actor,
    organizationId,
    relatedId: input.relatedId,
    catalogue: input.catalogue ?? null,
  }))
}

/** P223: "New Project" / "New Small Works" to the admins once a new job is saved, in the iPhone's words. */
export function jobCreatedNotices(
  job: { id: string; jobNumber?: string | null; siteName?: string | null },
  context: {
    collection: JobFormCollection
    organizationId: string
    actorUserId: string
    actorEmail?: string | null
    actorName?: string | null
    roster: Parameters<typeof companyActivityRecipients>[1]
  }
): CompanyActivityNoticeRow[] {
  const id = text(job?.id)
  if (!id) return []
  const small = context?.collection === 'smallWorks'
  const what = [text(job.jobNumber), text(job.siteName)].filter(Boolean).join(' · ') || 'a job'
  const who = text(context?.actorName) || 'Someone'
  return companyActivityNoticeRows({
    type: small ? 'small_works_created' : 'project_created',
    title: small ? 'New Small Works' : 'New Project',
    message: `${who} added ${small ? 'new small works' : 'a new project'}: ${what}`,
    key: `${small ? 'smallWorksCreated' : 'projectCreated'}|${id}`,
    relatedId: id,
    catalogue: small ? 'smallWorks' : 'projects',
    organizationId: context.organizationId,
    actorUserId: context.actorUserId,
    actorEmail: context.actorEmail,
    roster: context.roster,
  })
}
