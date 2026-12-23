/**
 * iOS parity source: Core/NotificationService.swift notifyMaterialAdded,
 * Views/MaterialsAddWithCatalogueSheet.swift (MaterialOrderRecipientsRulebook).
 *
 * A new material line on a job notifies that job's managers. Who they are and what the notice says is the
 * rulebook's `materialAddedNotices` (1.156.0); this only gathers its input and writes the `material_order_placed`
 * inbox rows, which the device-push function already sends (`notificationDeliversDevicePush`).
 */

import { captureOrganizationContext, materialAddedNotices, organizationContextStillCurrent } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import type { Project, User } from '@/types'

/**
 * Write one inbox row per job manager. Called after a new line is saved (never
 * on edit); the line is already saved, so a failure here does not undo it.
 */
export async function notifyMaterialOrderPlaced(params: {
  organizationId: string
  project: Pick<Project, 'id' | 'siteName' | 'managerIds'> & Partial<Pick<Project, 'collection'>>
  materialName: string
  addedByName: string
  adder: User
}): Promise<number> {
  const { organizationId } = params
  const captured = captureOrganizationContext()
  const operativeState = useOperativeStore.getState()
  if (operativeState.managersLoadedOrgId !== organizationId) {
    await operativeState.loadManagers(organizationId).catch(() => {})
  }
  const userState = useOrgUserStore.getState()
  if (userState.users.length === 0) {
    await userState.loadUsers(organizationId).catch(() => {})
  }
  if (!organizationContextStillCurrent(organizationId, captured)) return 0

  const users = useOrgUserStore.getState().users
  const notices = materialAddedNotices({
    organizationId,
    job: params.project,
    materialName: params.materialName,
    addedByName: params.addedByName,
    adder: rulebookPerson(params.adder, users),
    managers: useOperativeStore.getState().managers,
    roster: rulebookRoster(users),
  })
  let written = 0
  for (const { type, title, message, userId, relatedId, catalogue } of notices) {
    if (!organizationContextStillCurrent(organizationId, captured)) break
    await saveInboxNotification({
      organizationId,
      type,
      title,
      message,
      userId,
      relatedId,
      // 1.79.0: the job's collection, so the notice opens that job's Materials.
      ...(catalogue ? { catalogue } : {}),
    })
    written += 1
  }
  return written
}
