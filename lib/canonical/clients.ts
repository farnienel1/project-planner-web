/**
 * Clients (rulebook 1.158.0, P561 to P564 and P568; §1, §13, §21): the order of the clients list, the jobs on a client's
 * page, what adding and editing a client write, and the "New Client Created" notice. Who opens the page and who deletes
 * a client are `canOpenClients` and `canDeleteClient` (`navigationPages.ts`, §35). Plain data in and out.
 */
import { isNewDocumentIdForm, type CreateDocumentResult } from './createWrites'
import { companyActivityNoticeRows, type CompanyActivityNoticeRow } from './jobForm'
import { compareNameThenId } from './nameOrder'
import { noticePersonName } from './notificationRecipients'
import { clientWriteFields, type DocumentWriteFields } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import type { JobAccessViewer } from './staffAccess'
import { visibleJobs, worksListMembership, type WorksListContext, type WorksListJob } from './worksLists'

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** The clients list and every client picker: by name without capitals or accents, then by id. `parseClientDocument` rows. */
export function clientsListOrder<T extends { id: string; name: string }>(clients: ReadonlyArray<T> | null | undefined): T[] {
  return (clients || []).filter(Boolean).sort(compareNameThenId)
}

/** A job as `clientJobs` reads it: a list job with the client `parseJobDocument` gives it. */
export type ClientJob = WorksListJob & { client?: { id?: string | null } | null }

/**
 * The jobs on a client's page: projects first, then small works, each in the order given, whatever their status. A job
 * is the client's when its client id (`parseJobDocument`) is this client's, ids without case; never by name. Only jobs
 * the viewer sees in the job lists (`visibleJobs`): this page never shows anyone a job those lists hide.
 */
export function clientJobs<T extends ClientJob>(
  client: { id?: string | null } | null | undefined,
  jobs: ReadonlyArray<T> | null | undefined,
  viewer: JobAccessViewer | null | undefined,
  context?: WorksListContext | null
): T[] {
  const id = normalizeDocumentId(client?.id)
  if (!id) return []
  const own = (jobs || []).filter((job) => job && normalizeDocumentId(job.client?.id) === id)
  return visibleJobs([...worksListMembership(own, 'projects'), ...worksListMembership(own, 'smallWorks')], viewer, context)
}

/** The boxes of the add and edit client forms. A box the form does not have is left out. */
export type ClientForm = {
  name?: string | null
  contactPerson?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
}

/**
 * A new `clients/{id}` in the create-document form (`createWrites.ts`): text trimmed, an empty box stored as '',
 * `createdAt` the moment it was added and `updatedAt` the server time, so "last changed" is there from the start.
 * `id` is one the app makes (`NEW_DOCUMENT_ID_FORM`). Refused with `missing_id`, `invalid_id`, `missing_organization`,
 * `missing_created_at` or `missing_name`.
 */
export function clientCreateDocument(
  form: ClientForm | null | undefined,
  context: { id: string; organizationId: string; createdAtMs: number }
): CreateDocumentResult<'missing_id' | 'invalid_id' | 'missing_organization' | 'missing_created_at' | 'missing_name'> {
  const id = text(context?.id)
  const organizationId = text(context?.organizationId)
  const name = text(form?.name)
  const errors: Array<'missing_id' | 'invalid_id' | 'missing_organization' | 'missing_created_at' | 'missing_name'> = []
  if (!id) errors.push('missing_id')
  else if (!isNewDocumentIdForm(id)) errors.push('invalid_id')
  if (!organizationId) errors.push('missing_organization')
  if (typeof context?.createdAtMs !== 'number' || !Number.isFinite(context.createdAtMs)) errors.push('missing_created_at')
  if (!name) errors.push('missing_name')
  if (errors.length > 0) return { ok: false, errors }
  return {
    ok: true,
    documentId: id,
    set: {
      id,
      name,
      contactPerson: text(form?.contactPerson),
      email: text(form?.email),
      phone: text(form?.phone),
      address: text(form?.address),
      organizationId,
      createdAt: context.createdAtMs,
    },
    timestampFields: ['createdAt'],
    serverTimeFields: ['updatedAt'],
    withWriteMetadata: true,
  }
}

export type ClientEditFields = DocumentWriteFields & {
  /** `updatedAt` when something changed. */
  serverTimeFields: string[]
  /** False: nothing changed, write nothing. When true the app adds `writeMetadataFields` too. */
  changed: boolean
}

/**
 * Edit client: the partial update of only what this person changed (`clientWriteFields`). `opened` is the client the
 * boxes were filled from when the form opened, never the client as it is when Save is pressed: a phone added on another
 * device meanwhile would then read as one this person emptied. A box they did not touch is never written, one they
 * emptied is stored as '', and a box not given (null) is left as stored. A blank name is never written, and
 * `contactPerson` never is: neither app's edit form has it. The app refuses the edit when the stored client is gone.
 */
export function clientEditFields(opened: Record<string, unknown> | null | undefined, form: ClientForm | null | undefined): ClientEditFields {
  const before: Record<string, unknown> = opened && typeof opened === 'object' ? opened : {}
  const next: Record<string, unknown> = {}
  const boxes = { name: form?.name, email: form?.email, phone: form?.phone, address: form?.address }
  for (const [key, value] of Object.entries(boxes)) {
    if (value == null || text(before[key]) === text(value) || (key === 'name' && !text(value))) continue
    next[key] = text(value)
  }
  const write = clientWriteFields(before, next)
  const changed = Object.keys(write.set).length > 0 || write.remove.length > 0
  return { ...write, serverTimeFields: changed ? ['updatedAt'] : [], changed }
}

/**
 * "New Client Created" to the admins once a new client is saved (`companyActivityNoticeRows`: never the person who
 * added it). The row ids follow the client and the recipient, so a retry gives the same rows.
 */
export function clientCreatedNotices(
  client: { id: string; name?: string | null },
  context: {
    organizationId: string
    /** Who added it: `id`, `email` and the name fields `noticePersonName` reads. */
    actor: { id: string; email?: string | null } & NonNullable<Parameters<typeof noticePersonName>[0]>
    roster: Parameters<typeof companyActivityNoticeRows>[0]['roster']
  }
): CompanyActivityNoticeRow[] {
  const id = text(client?.id)
  if (!id) return []
  return companyActivityNoticeRows({
    type: 'client_created',
    title: 'New Client Created',
    message: `${noticePersonName(context?.actor)} added a new client: ${text(client.name)}`,
    key: `clientCreated|${id}`,
    relatedId: id,
    organizationId: context?.organizationId,
    actorUserId: context?.actor?.id,
    actorEmail: context?.actor?.email,
    roster: context?.roster,
  })
}
