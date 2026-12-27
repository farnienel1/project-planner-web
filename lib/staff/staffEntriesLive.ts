'use client'

/**
 * Rulebook 1.202.0 §11 (`staffEntriesNeeded`): while a manager or an admin works, colleagues who still have no entry on
 * Operatives or Managers get one: the founder of the company, somebody whose level changed, somebody who joined before
 * this was made on joining. The lists the pages already read are looked at, nothing is read for it; each person is asked
 * for once a visit.
 */
import { permissionLevelOf, staffEntriesNeeded } from '@/lib/canonical'
import { askForStaffEntries } from '@/lib/staff/staffEntries'
import { emailClaimsHere } from '@/lib/staff/statusHere'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { rosterDocumentsFor, rosterKnowsEverybody, useOrgUserStore } from '@/lib/stores/siteAuditStore'

/** Lists arrive one after the other; the look waits until they are quiet. */
const QUIET_MS = 2_000
/** As many as the server takes in one request. */
const AT_ONCE = 25
const asked = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined
/** The lists of the last look at which nobody was missing: the same ones need no second look. */
let complete: readonly unknown[] = []

/** Who to ask for now, or nobody while a list is still missing. */
export function staffEntriesToAsk(): { organizationId: string; userIds: string[] } | null {
  const { user, organization } = useAuthStore.getState()
  const people = useOrgUserStore.getState()
  const rows = useOperativeStore.getState()
  const organizationId = organization?.id
  if (!user || !organizationId || permissionLevelOf(user) === 'operative') return null
  if (!rosterKnowsEverybody(people, organizationId) || rows.operativesLoadedOrgId !== organizationId || rows.managersLoadedOrgId !== organizationId) return null
  // Without the company's own emails somebody of another company can seem to have no entry.
  const emailClaims = emailClaimsHere(organizationId)
  if (!emailClaims) return null
  const lists = [organizationId, people.users, people.rosterDocuments, rows.operatives, rows.managers, rows.allManagerRows, emailClaims]
  if (lists.length === complete.length && lists.every((list, index) => list === complete[index])) return null
  const needed = staffEntriesNeeded({
    roster: rosterDocumentsFor(people, organizationId) as never,
    operatives: rows.operatives,
    managers: rows.allManagerRows.length > 0 ? rows.allManagerRows : rows.managers,
    emailClaims,
  })
  const userIds = needed.map((row) => row.userId).filter((id) => !asked.has(`${organizationId}/${id}`)).slice(0, AT_ONCE)
  if (userIds.length === 0) complete = lists
  return userIds.length > 0 ? { organizationId, userIds } : null
}

export function installStaffEntries(): () => void {
  let installed = true
  const look = () => {
    timer = undefined
    const next = staffEntriesToAsk()
    if (!next) return
    for (const id of next.userIds) asked.add(`${next.organizationId}/${id}`)
    // Then the next ones, where more people were missing than fit in one request.
    void askForStaffEntries(next.organizationId, next.userIds).then(soon)
  }
  const soon = () => {
    if (!installed) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(look, QUIET_MS)
  }
  const stops = [useAuthStore.subscribe(soon), useOrgUserStore.subscribe(soon), useOperativeStore.subscribe(soon)]
  soon()
  return () => {
    installed = false
    if (timer) clearTimeout(timer)
    timer = undefined
    for (const stop of stops) stop()
  }
}
