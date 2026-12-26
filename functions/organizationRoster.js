'use strict'

/**
 * Rulebook §1, §8, §11, §14: the people of one company as THAT company sees them, for the triggers that watch signed
 * timesheets.
 *
 * Somebody can be in several companies; `users/{uid}` belongs to the one it names (`organizationId`). In any other
 * company they are a member through its `members` map, as its creator, or through a membership document
 * (`organizationMemberActive`), and there their level, self-manage switches and active status come from the membership,
 * their line manager from `memberLineManagers/{uid}` (`timesheetSignOffReminderRosterMember`, the sign-off reminder's own
 * roster row) and their pay and employment type from that company's pay profile alone (`organizationPayPerson`).
 * Somebody whose account names this company is the users document as stored, as before.
 *
 * `store` (a method that is missing is not read):
 *   usersOfOrganization(orgId) → [{ id, data }]        (users where organizationId == orgId)
 *   usersByIds?(ids) → [{ id, data }]                  (users/{id} that exist)
 *   memberships?(orgId, ids) → { [id]: data }          (users/{id}/orgMemberships/{orgId} that exist)
 *   memberLineManagers?(orgId, ids) → { [id]: data }   (organizations/{orgId}/memberLineManagers/{id} that exist)
 */

function trimmed(value) {
  return String(value ?? '').trim()
}

function membersOf(org) {
  return org && org.members && typeof org.members === 'object' && !Array.isArray(org.members) ? org.members : {}
}

/** The records that say what somebody of another company is here: their membership and this company's line manager. */
async function recordsHere(store, orgId, ids) {
  const read = (method) => (ids.length && typeof store[method] === 'function' ? store[method](orgId, ids) : {})
  const [memberships, lineManagers] = await Promise.all([read('memberships'), read('memberLineManagers')])
  return { memberships, lineManagers }
}

/** One users document as this company's person; null when they are not in this company. */
function personHere(canonical, orgId, org, id, data, records) {
  if (canonical.isHomeOrganization(data, orgId)) return { ...data, id }
  const membership = records.memberships[id] || null
  if (!canonical.organizationMemberActive({ organizationId: orgId, userId: id, organization: org, user: data, membership }).member) return null
  const members = membersOf(org)
  const roleKey = Object.keys(members).find((key) => key.toLowerCase() === id.toLowerCase())
  const paid = canonical.organizationPayPerson({ organizationId: orgId, person: data })
  const row = canonical.timesheetSignOffReminderRosterMember(id, paid, {
    organizationId: orgId,
    creatorUserId: trimmed(org && org.creatorUserId),
    membersRole: roleKey == null ? undefined : members[roleKey],
    membership,
    lineManagerRecord: records.lineManagers[id] || null,
  })
  // What is left of the pay (nobody's of another company; an account that names no company keeps its own).
  return { ...canonical.overlayPayProfile(row, canonical.parsePayProfileDocument(id, paid)), organizationId: data.organizationId }
}

/** The person of one users document (`data`, null when there is none) in this company, or null when they are not in it. */
async function organizationPerson({ store, canonical, orgId, org, id, data }) {
  if (!data) return null
  const records = canonical.isHomeOrganization(data, orgId) ? null : await recordsHere(store, orgId, [id])
  return personHere(canonical, orgId, org, id, data, records)
}

/**
 * Everybody of this company: the accounts that name it, and the anchored people (§1: the `members` keys and the
 * creator) and `alsoIds` read by id when that query did not return them.
 */
async function organizationRoster({ store, canonical, orgId, org, alsoIds = [] }) {
  const own = (await store.usersOfOrganization(orgId)).map((row) => ({ ...row.data, id: row.id }))
  const have = new Set(own.map((row) => row.id.toLowerCase()))
  const ids = [...new Set([...Object.keys(membersOf(org)), org && org.creatorUserId, ...alsoIds].map(trimmed))].filter(
    (id) => id && !id.includes('/') && !have.has(id.toLowerCase())
  )
  const rows = ids.length && typeof store.usersByIds === 'function' ? await store.usersByIds(ids) : []
  const records = await recordsHere(store, orgId, rows.map((row) => row.id))
  return [...own, ...rows.map((row) => personHere(canonical, orgId, org, row.id, row.data || {}, records)).filter(Boolean)]
}

module.exports = { organizationPerson, organizationRoster }
