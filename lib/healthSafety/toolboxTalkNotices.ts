/**
 * The `toolbox_talk_issued` inbox rows for one toolbox talk (rulebook §13). Who gets one is the rulebook's:
 * `toolboxTalkRecipients` when a talk is issued, `toolboxTalkAddedRecipients` (1.111.0) when people are added to a
 * talk already issued ("Send to further operatives"). This file only builds the copy both cases share.
 */

import { noticePersonName, toolboxTalkAddedRecipients, toolboxTalkRecipients } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { User } from '@/types'

export type ToolboxTalkNoticeAudience = {
  /** The signed-in user issuing the talk (never notified). */
  actor?: User | null
  /** The organisation roster, so ids resolve to accounts. */
  users?: ReadonlyArray<User>
  talkTitle?: string
  siteName?: string
}

export type ToolboxTalkIssuedNotice = {
  type: 'toolbox_talk_issued'
  title: string
  message: string
  userId: string
}

function notices(recipients: string[], audience: ToolboxTalkNoticeAudience): ToolboxTalkIssuedNotice[] {
  const detail = audience.talkTitle?.trim() || 'a toolbox talk'
  const place = audience.siteName?.trim() || 'a job'
  // Rulebook §13 `noticePersonName`: the name, else the email. "Your manager" only while the sender has not loaded.
  const by = audience.actor ? noticePersonName(audience.actor) : 'Your manager'
  return recipients.map((userId) => ({
    type: 'toolbox_talk_issued',
    title: 'Toolbox talk issued',
    message: `${by} issued ${detail} on ${place}.`,
    userId,
  }))
}

function actorFor(audience: ToolboxTalkNoticeAudience, fallbackActorId: string | null) {
  return audience.actor ? rulebookPerson(audience.actor, audience.users ?? []) : fallbackActorId || null
}

/** A talk issued to `recipientUserIds` (`toolboxTalkRecipients`: the chosen people without the issuer). */
export function toolboxTalkIssuedNotices(
  recipientUserIds: ReadonlyArray<string>,
  audience: ToolboxTalkNoticeAudience,
  fallbackActorId: string | null = null
): ToolboxTalkIssuedNotice[] {
  const recipients = toolboxTalkRecipients(recipientUserIds, actorFor(audience, fallbackActorId), rulebookRoster(audience.users ?? []))
  return notices(recipients, audience)
}

/**
 * People added to an issued talk (`toolboxTalkAddedRecipients`, 1.111.0): one notice per newly added person, none for
 * anyone already on the issue or the person adding them.
 */
export function toolboxTalkAddedNotices(
  currentRecipientUserIds: ReadonlyArray<string>,
  addedUserIds: ReadonlyArray<string>,
  audience: ToolboxTalkNoticeAudience,
  fallbackActorId: string | null = null
): ToolboxTalkIssuedNotice[] {
  const recipients = toolboxTalkAddedRecipients(
    currentRecipientUserIds,
    addedUserIds,
    actorFor(audience, fallbackActorId),
    rulebookRoster(audience.users ?? [])
  )
  return notices(recipients, audience)
}
