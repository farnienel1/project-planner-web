import { ownQualificationReminders, permissionLevelOf, taskViewerIdKeys, type OwnQualificationReminder } from '@/lib/canonical'
import { qualificationExpiryOperatives } from '@/lib/warnings/generateOrgWarnings'
import type { Manager, Operative, User } from '@/types'

/**
 * "Qualification reminders" above an operative's own tasks (rulebook §34 `ownQualificationReminders`), nobody else's. The
 * rows are the person's own as the Home Tasks count finds them (`homePendingTasks`, `taskViewerIdKeys`), so the page
 * shows what that figure counts.
 */
export function ownQualificationRemindersFor(input: {
  user: User | null | undefined
  users: ReadonlyArray<Pick<User, 'id' | 'email' | 'formerUserIds'>>
  operatives: ReadonlyArray<Operative>
  managers: ReadonlyArray<Manager>
  now: Date
  timeZone: string
}): OwnQualificationReminder[] {
  const { user, users } = input
  if (!user || permissionLevelOf(user) !== 'operative') return []
  const own = new Set(
    taskViewerIdKeys({
      viewer: { id: user.id, email: user.email },
      roster: [...(users.some((row) => row.id === user.id) ? [] : [user]), ...users].map((row) => ({
        id: row.id,
        email: row.email,
        formerUserIds: row.formerUserIds ?? [],
      })),
      operatives: [...input.operatives],
      managers: [...input.managers],
    })
  )
  return ownQualificationReminders({
    referenceIso: input.now.toISOString(),
    timeZone: input.timeZone,
    operatives: qualificationExpiryOperatives(input.operatives.filter((row) => own.has(row.id.trim().toLowerCase()))),
  })
}
