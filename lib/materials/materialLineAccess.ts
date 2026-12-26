import { canManageMaterialLine, permissionLevelOf } from '@/lib/canonical'
import type { ProjectMaterialLine, User } from '@/types'

type OwnedLine = Pick<ProjectMaterialLine, 'addedBy' | 'addedByUserId'>

/** Rulebook §28 `canManageMaterialLine`: whether this person is offered to edit or delete this material line. */
export function canChangeMaterialLine(user: User | null | undefined, line: OwnedLine): boolean {
  return canManageMaterialLine({ userId: user?.id, person: user }, line)
}

/** An operative's own older line, stored before lines kept their owner: it is claimed before it is edited (§28). */
export function materialLineNeedsClaim(user: User | null | undefined, line: OwnedLine): boolean {
  return Boolean(user) && permissionLevelOf(user) === 'operative' && !line.addedByUserId && canChangeMaterialLine(user, line)
}
