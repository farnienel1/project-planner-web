/**
 * Company activity notices (rulebook 1.4.0 §13): `operative_created`, `manager_created`, `client_created`,
 * `project_created`, `small_works_created`, `warning_removed`. One inbox row per admin from
 * `companyActivityRecipients(actor, roster)` (active admins and super admins outside operative mode, never the
 * actor), each with `userId` and `actorUserId`. A row without `userId` is never written.
 */
import { clientCreatedNotices, companyActivityRecipients, COMPANY_ACTIVITY_NOTICE_TYPES, jobCreatedNotices, managerCreatedNotices, noticePersonName, operativeCreatedNotices, operativeDeletedNotice } from '@/lib/canonical'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { User } from '@/types'

export type CompanyActivityType = (typeof COMPANY_ACTIVITY_NOTICE_TYPES)[number]

export async function notifyCompanyActivity(input: {
  organizationId: string
  type: CompanyActivityType
  title: string
  message: string
  /** Rulebook 1.40.0: inbox-only text under the message, never pushed. */
  detail?: string | null
  relatedId?: string | null
  requiresPermission?: string | null
  /** The signed-in user who caused it. */
  actor: User | null | undefined
  /** The organisation roster (`users` on `organizationId`). */
  users: ReadonlyArray<User>
}): Promise<number> {
  const organizationId = input.organizationId.trim()
  if (!organizationId) return 0
  const actor = input.actor ? rulebookPerson(input.actor, input.users) : null
  const recipients = companyActivityRecipients(actor, rulebookRoster(input.users))
  await Promise.all(
    recipients.map((userId) =>
      saveInboxNotification({
        organizationId,
        type: input.type,
        title: input.title,
        message: input.message,
        detail: input.detail ?? null,
        userId,
        relatedId: input.relatedId ?? null,
        requiresPermission: input.requiresPermission ?? null,
      })
    )
  )
  return recipients.length
}

/** Rulebook 1.128.0 `operativeCreatedNotices`: "Operative added", by invite or a ghost — its words and who gets it. */
export async function notifyOperativeCreated(input: {
  organizationId: string
  person: Parameters<typeof operativeCreatedNotices>[0]
  actor: User | null | undefined
  users: ReadonlyArray<User>
}): Promise<void> {
  if (!input.actor) return
  const rows = operativeCreatedNotices(input.person, {
    organizationId: input.organizationId,
    actorUserId: input.actor.id,
    actorEmail: input.actor.email,
    roster: rulebookRoster(input.users),
  })
  await Promise.all(
    rows.map(({ type, title, message, userId, relatedId, organizationId }) =>
      saveInboxNotification({ organizationId, type, title, message, userId, relatedId })
    )
  )
}

/** Rulebook 1.178.0 `operativeDeletedNotice`: "Operative deleted" — when it is due, its words and who gets it. */
export async function notifyOperativeDeleted(input: {
  organizationId: string
  person: Parameters<typeof operativeDeletedNotice>[0]['person']
  actor: User | null | undefined
  /** The organisation roster (`users` on `organizationId`). */
  users: ReadonlyArray<User>
}): Promise<void> {
  const notice = operativeDeletedNotice({
    person: input.person,
    actor: input.actor ? rulebookPerson(input.actor, input.users) : null,
    roster: rulebookRoster(input.users),
  })
  if (!notice) return
  const { type, title, message, relatedId, rows } = notice
  await Promise.all(
    rows.map(({ userId }) =>
      saveInboxNotification({ organizationId: input.organizationId, type, title, message, userId, relatedId })
    )
  )
}

/**
 * Rulebook 1.158.0 `clientCreatedNotices`: "New Client Created" — its words, who gets it and the row ids. The ids follow
 * the client and the recipient, so sending the notice for the same client again never writes a second row.
 */
export async function notifyClientCreated(input: {
  organizationId: string
  client: Parameters<typeof clientCreatedNotices>[0]
  actor: User | null | undefined
  users: ReadonlyArray<User>
}): Promise<void> {
  if (!input.actor) return
  const rows = clientCreatedNotices(input.client, {
    organizationId: input.organizationId,
    actor: { ...input.actor },
    roster: rulebookRoster(input.users),
  })
  await Promise.all(
    rows.map(({ id, type, title, message, userId, relatedId, organizationId }) =>
      saveInboxNotification({ id, organizationId, type, title, message, userId, relatedId })
    )
  )
}

/** Rulebook 1.128.0 `jobCreatedNotices`: "New Project" / "New Small Works" — its words, who gets it and the row ids. */
export async function notifyJobCreated(input: {
  organizationId: string
  job: Parameters<typeof jobCreatedNotices>[0]
  collection: Parameters<typeof jobCreatedNotices>[1]['collection']
  actor: User | null | undefined
  users: ReadonlyArray<User>
}): Promise<void> {
  if (!input.actor) return
  const rows = jobCreatedNotices(input.job, {
    collection: input.collection,
    organizationId: input.organizationId,
    actorUserId: input.actor.id,
    actorEmail: input.actor.email,
    actorName: noticePersonName({ ...input.actor }),
    roster: rulebookRoster(input.users),
  })
  await Promise.all(
    rows.map(({ id, type, title, message, userId, relatedId, organizationId }) =>
      saveInboxNotification({ id, organizationId, type, title, message, userId, relatedId, catalogue: input.collection })
    )
  )
}

/** Rulebook 1.198.0 `managerCreatedNotices`: "New Manager Created" — its words, who gets it and the row ids. */
export async function notifyManagerCreated(input: {
  organizationId: string
  person: Parameters<typeof managerCreatedNotices>[0]
  actor: User | null | undefined
  users: ReadonlyArray<User>
}): Promise<void> {
  if (!input.actor) return
  const rows = managerCreatedNotices(input.person, {
    organizationId: input.organizationId,
    actor: { ...input.actor },
    roster: rulebookRoster(input.users),
  })
  await Promise.all(
    rows.map(({ id, type, title, message, userId, relatedId, organizationId }) =>
      saveInboxNotification({ id, organizationId, type, title, message, userId, relatedId })
    )
  )
}
