'use strict'

/**
 * Daily eraser for organisations whose restore time is over (`DELETION_RESTORE_DAYS`, 30; rulebook §20, `organizationEraseDue`).
 *
 * For each `organizations/{orgId}` whose `deletion.status` is `scheduled` and whose `eraseAfter` has passed:
 *   1. users whose users document names this organisation and who belong to no other organisation — no
 *      membership document there, no entry in another organisation's `members` map and not another organisation's
 *      creator (1.54.1: the last two count too, as the auth claims already read them, so a founder whose membership
 *      document was never written keeps their account):
 *      their tax ids, memberships and users document are deleted, with the passkeys saved to the account
 *      (`webauthnCredentials`), and their Firebase Auth account removed; people who also belong elsewhere keep their
 *      account and lose only this membership. The platform owner, known by the email of the login itself or of the
 *      profile, always keeps profile, passkeys and login. Looked at in the same way: a member of this organisation
 *      whose own one was erased before (its document is gone and it has an audit row). They were kept then because of
 *      this one, so with no other organisation left their account goes now;
 *   2. every `users/{uid}/orgMemberships/{orgId}` for this organisation (collection group, by `organizationId`);
 *   3. top-level `invitations` of this organisation, and its rows in the other top-level collections that name it
 *      (`ORGANIZATION_RECORD_COLLECTIONS`); everything below the organisation document goes with step 5, new
 *      collections included, so only a new top-level collection has to be added here;
 *   4. Storage files under `organizations/{orgId}/`;
 *   5. the organisation document with every subcollection (`userEmails` claims, bookings, timesheets, …);
 *   6. the audit row `erasedOrganizations/{orgId}` `{ erasedAt, name, status }` — no personal data (account ids in
 *      `pendingLogins` only until those logins are gone, below).
 * An organisation that is still being charged is not erased (`organizationSubscriptionRenews`: its cancellation in Stripe
 * failed on the day it was deleted): the run says so in the log, dry run included, and looks again the next day. It has
 * to be cancelled in Stripe first; the owner console says so on its page.
 *
 * Everything the erasure needs to know is read first (`readErasure`): when something cannot be read, the organisation is
 * not marked and can still be restored.
 * Restoring and erasing exclude each other (`claimOrganization`): before the first delete, one transaction reads the
 * organisation as stored now and, only when it is still due and not renewing, writes the audit row as `erasing` and
 * changes the organisation's `deletion` (`erasingAt`; `restoreBy: 'platform_owner'`). From then on both restore routes
 * refuse (the row, and the document is no longer as they read it) and so do the security rules for the super admin
 * (`restoreBy`).
 * A restore that came first makes the transaction find the organisation not due, and nothing is written or deleted.
 *
 * The audit row is finished last (`erased`), so every run that stopped half way is recognised and taken up again the
 * next day:
 *   - the organisation document is still there (it is deleted last): it is due as before, and the whole list runs again;
 *   - it is gone but the row still says `erasing` (`recursiveDelete` can fail on a document below it after deleting the
 *     organisation document itself): only what is left below it is deleted (`resumeErasure`), and no person is looked up;
 *   - it is there and not due: nothing of it is touched. A restore cannot come after the first delete any more, so this
 *     is a row from before 26 Dec; it is taken back (`restored`), or a later restore would be refused because of it.
 * Logins: a person's account id is put on the row (`pendingLogins`) before their users document is deleted, and taken
 * off when the login is gone. A login that could not be deleted stays on it and is tried again every day, unless the
 * person has a users document, a membership or a company again. The row says `erased`, without the list, only when the
 * list is empty. One organisation that fails does not stop the others. Running it twice changes nothing more.
 *
 * Kill switch: nothing is written or deleted unless `platformConfig/app.organizationErasureEnabled` is true (written
 * by the platform owner). While it is off every run is a dry run that logs each due organisation's id and counts (no
 * name in the log). Deploy with it off and turn it on after reviewing the first dry-run log.
 *
 * Dependencies are injected so the plan is tested with a fake Firestore (`dryRun` lists the work without writing).
 */

const ERASED_ORGANIZATIONS_COLLECTION = 'erasedOrganizations'
const PLATFORM_OWNER_EMAIL = 'info@projectplanner.us'

/** Top-level collections, besides `invitations`, whose documents belong to one organisation, and the field that names it. */
const ORGANIZATION_RECORD_COLLECTIONS = Object.freeze([
  /**
   * Insurance & accreditation links (§31, lib/compliance/server/complianceShare.ts). Their log, `complianceAudit`, is not
   * here: it is kept for 2 years (owner decisions, 24 Nov) and holds ids only, no name, email address or file.
   */
  Object.freeze({ collection: 'complianceShareLinks', field: 'organizationId' }),
  /** The email confirmation of the person who set the organisation up (their email address). */
  Object.freeze({ collection: 'accountConfirmations', field: 'organizationId' }),
  /** "Change this person's sign-in email" requests (the new address and a note). */
  Object.freeze({ collection: 'supportRequests', field: 'orgId' }),
])
const PASSKEY_COLLECTION = 'webauthnCredentials'

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function orgIdOf(value) {
  const raw = text(value)
  if (!raw) return ''
  const parts = raw.split('/').filter(Boolean)
  return (parts[parts.length - 1] || '').toLowerCase()
}

/**
 * @param {object} deps
 * @param {object} deps.canonical   the packed rulebook (`organizationEraseDue`, `organizationSubscriptionRenews`, `erasedOrganizationAuditFields`)
 * @param {object} deps.store       Firestore access:
 *   erasureEnabled() → boolean                              (platformConfig/app.organizationErasureEnabled)
 *   scheduledOrganizations() → [{ id, data }]
 *   usersOfOrganization(orgId) → [{ id, data }]           (users where organizationId == orgId)
 *   membershipsOfOrganization(orgId) → [{ uid, path }]     (collection group orgMemberships for orgId)
 *   membershipOrgIds(uid) → [orgId]                        (ids of users/{uid}/orgMemberships)
 *   listingOrgIds(uid) → [orgId]                           (organisations whose members map lists uid, or created by uid)
 *   invitationsOfOrganization(orgId) → [path]
 *   recordsOfOrganization(orgId) → [path]                  (ORGANIZATION_RECORD_COLLECTIONS)
 *   passkeysOfUser(uid) → [path]
 *   organization(orgId) → data | null                      (as stored now)
 *   claimOrganization(orgId, auditPath, audit, mayErase) → boolean   (one transaction, see above; false = nothing written)
 *   erasedOrganization(orgId) → data | null                (its audit row)
 *   user(uid) → data | null
 *   erasingOrganizations() → [{ id, data }]                (audit rows whose status is `erasing`)
 *   pendingLogins(auditPath) → [uid], listPendingLogin(auditPath, uid), unlistPendingLogin(auditPath, uid)
 *   finishErased(auditPath)                                (status `erased`, without the list)
 *   deleteDocument(path), deleteRecursive(path), setDocument(path, fields)
 * @param {(prefix: string) => Promise<void>} deps.deleteStoragePrefix
 * @param {(uid: string) => Promise<void>} deps.deleteAuthUser
 * @param {(uid: string) => Promise<string | undefined>} deps.authEmail   the email of the login itself; throws not-found
 * @param {number} [deps.now]
 * @param {boolean} [deps.dryRun]
 * @param {{ info: Function, warn: Function, error?: Function }} [deps.logger]
 */
async function eraseDueOrganizations(deps) {
  const now = typeof deps.now === 'number' ? deps.now : Date.now()
  const log = deps.logger || { info() {}, warn() {} }
  // Kill switch (rulebook 1.15.0 §20): nothing destructive unless the platform owner set
  // `platformConfig/app.organizationErasureEnabled` to true. Off (missing, false, unreadable): a dry run that only logs.
  let enabled = false
  try {
    enabled = deps.store.erasureEnabled ? (await deps.store.erasureEnabled()) === true : false
  } catch (error) {
    log.warn('organisation erasure switch unreadable; dry run', { error: String((error && error.message) || error) })
  }
  const dryRun = Boolean(deps.dryRun) || !enabled
  const context = { ...deps, now, logger: log, dryRun }
  const report = []
  const handled = new Set()
  const attempt = async (orgId, work) => {
    handled.add(orgId)
    try {
      const row = await work()
      if (row) report.push(row)
    } catch (error) {
      // Not marked yet: it is due tomorrow as it was today. Marked: its audit row still says `erasing`, so tomorrow's run
      // takes it up. The error's own message can name a person's document.
      ;(log.error || log.warn)('organisation erasure stopped before it was finished; it is tried again tomorrow', { orgId, code: errorCode(error) })
      report.push({ orgId, dryRun, failed: true })
    }
  }
  for (const org of await deps.store.scheduledOrganizations()) {
    if (!deps.canonical.organizationEraseDue(org.data, now)) continue
    await attempt(org.id, () => eraseOrganization(org, context))
  }
  for (const row of await deps.store.erasingOrganizations()) {
    if (!handled.has(row.id)) await attempt(row.id, () => resumeErasure(row, context))
  }
  return report
}

/** The last log line of a run: ids only. A dry run is named as one, and a company that is still being charged by itself. */
function erasureSummary(report) {
  const ids = (matches) => report.filter(matches).map((row) => row.orgId)
  return {
    erased: ids((row) => !row.dryRun && row.finished),
    unfinished: ids((row) => row.failed || (!row.dryRun && !row.finished && !row.stillRenewing)),
    dryRunWouldErase: ids((row) => row.dryRun && !row.failed && !row.stillRenewing),
    stillRenewing: ids((row) => row.stillRenewing),
  }
}

/** An error for the log without its message: a Firestore message can name the document, so a person. */
function errorCode(error) {
  return error && error.code != null ? String(error.code) : 'unknown'
}

function newCounts() {
  return { usersDeleted: 0, usersKept: 0, memberships: 0, invitations: 0, otherRecords: 0, passkeys: 0, loginsPending: 0 }
}

/** The other organisations of a person: a membership document, a `members` entry or being the creator (authClaims reads the same three). */
async function otherOrganizations(store, uid, orgId) {
  // A store without `listingOrgIds` (older callers) counts memberships only.
  const listed = store.listingOrgIds ? await store.listingOrgIds(uid) : []
  return [...(await store.membershipOrgIds(uid)), ...listed].filter((id) => orgIdOf(id) !== orgIdOf(orgId))
}

function isUserNotFound(error) {
  return /user.?not.?found/i.test(String((error && (error.code || error.message)) || error))
}

/** By the login's own email first: a profile can hold an old one or none. A login that cannot be read stops the erasure. */
async function isPlatformOwner(uid, profileEmail, deps) {
  let loginEmail = ''
  try {
    loginEmail = await deps.authEmail(uid)
  } catch (error) {
    if (!isUserNotFound(error)) throw error
  }
  return [loginEmail, profileEmail].some((email) => text(email).toLowerCase() === PLATFORM_OWNER_EMAIL)
}

/**
 * The people whose account may go with this organisation: their profile names it, or they are one of its members and
 * their profile names an organisation that was erased before (its document is gone and it has an audit row; without the
 * row it can be one that is only just being set up).
 */
async function peopleOfOrganization(org, memberships, store) {
  const people = await store.usersOfOrganization(org.id)
  const known = new Set(people.map((person) => person.id))
  const members = org.data.members && typeof org.data.members === 'object' ? Object.keys(org.data.members) : []
  for (const uid of new Set([...memberships.map((row) => row.uid), ...members, text(org.data.creatorUserId)])) {
    if (!uid || uid.includes('/') || known.has(uid)) continue
    const data = await store.user(uid)
    const home = text(data && data.organizationId).split('/').filter(Boolean).pop()
    if (!home || (await store.organization(home)) || !(await store.erasedOrganization(home))) continue
    people.push({ id: uid, data })
  }
  return people
}

/** Deletes a login that is on the row's list. Gone, or never there: off the list. Any other answer: it stays on it. */
async function deleteListedLogin(uid, auditPath, counts, deps) {
  try {
    await deps.deleteAuthUser(uid)
  } catch (error) {
    if (!isUserNotFound(error)) {
      counts.loginsPending += 1
      deps.logger.warn('organisation erasure: a login could not be deleted; it is tried again tomorrow', { code: errorCode(error) })
      return
    }
  }
  await deps.store.unlistPendingLogin(auditPath, uid)
}

/** Logins left over from an earlier run. Their users document is gone already; whoever has started again keeps theirs. */
async function retryPendingLogins(uids, orgId, auditPath, counts, act, deps) {
  for (const uid of uids) {
    if ((await deps.store.user(uid)) || (await otherOrganizations(deps.store, uid, orgId)).length > 0 || (await isPlatformOwner(uid, '', deps))) {
      await act(`keep auth ${uid}`, () => deps.store.unlistPendingLogin(auditPath, uid))
      continue
    }
    // What an interrupted delete left below the users document (it is gone, see above).
    await act(`delete users/${uid} (recursive)`, () => deps.store.deleteRecursive(`users/${uid}`))
    await act(`delete auth ${uid}`, () => deleteListedLogin(uid, auditPath, counts, deps))
  }
}

/** A row that still says `erasing` and was not due in this run: the organisation document is gone, or it was restored. */
async function resumeErasure(row, deps) {
  const orgId = row.id
  const auditPath = `${ERASED_ORGANIZATIONS_COLLECTION}/${orgId}`
  if (await deps.store.organization(orgId)) {
    deps.logger.warn('organisation erasure: begun earlier, but the organisation is there and not due; left alone', { orgId })
    if (!deps.dryRun) await deps.store.setDocument(auditPath, { status: 'restored' })
    return null
  }
  const counts = newCounts()
  const actions = []
  const act = async (label, fn) => {
    actions.push(label)
    if (!deps.dryRun) await fn()
  }
  await retryPendingLogins(await deps.store.pendingLogins(auditPath), orgId, auditPath, counts, act, deps)
  await act(`delete organizations/${orgId} (recursive)`, () => deps.store.deleteRecursive(`organizations/${orgId}`))
  return finishOrganization({ orgId, auditPath, counts, actions, act }, deps)
}

async function finishOrganization({ orgId, auditPath, counts, actions, act }, deps) {
  const finished = counts.loginsPending === 0
  if (finished) await act(`set ${auditPath} (erased)`, () => deps.store.finishErased(auditPath))
  const message = deps.dryRun
    ? 'organisation erasure (dry run, switch off): would erase'
    : finished
      ? 'organisation erased'
      : 'organisation erased except for logins that could not be deleted; they are tried again tomorrow'
  deps.logger.info(message, { orgId, dryRun: Boolean(deps.dryRun), ...counts, actions: actions.length })
  return { orgId, dryRun: Boolean(deps.dryRun), finished, counts, actions }
}

/** All that is to go, and who stays. Nothing is written here, so a read that fails leaves the organisation as it was. */
async function readErasure(org, auditPath, deps) {
  const { store } = deps
  const memberships = await store.membershipsOfOrganization(org.id)
  const people = []
  for (const person of await peopleOfOrganization(org, memberships, store)) {
    // 1.54.1: a person who also belongs elsewhere keeps their account.
    const kept = (await otherOrganizations(store, person.id, org.id)).length > 0 || (await isPlatformOwner(person.id, person.data && person.data.email, deps))
    people.push({ id: person.id, kept, passkeys: kept || !store.passkeysOfUser ? [] : await store.passkeysOfUser(person.id) })
  }
  return {
    memberships,
    people,
    pendingLogins: await store.pendingLogins(auditPath),
    invitations: await store.invitationsOfOrganization(org.id),
    records: store.recordsOfOrganization ? await store.recordsOfOrganization(org.id) : [],
  }
}

async function eraseOrganization(org, deps) {
  const orgId = org.id
  const actions = []
  const act = async (label, fn) => {
    actions.push(label)
    if (!deps.dryRun) await fn()
  }
  const counts = newCounts()
  const fields = deps.canonical.erasedOrganizationAuditFields(org.data, deps.now)
  // The packed rulebook runs in its own context: its Date is not this realm's Date, which the admin SDK refuses as
  // "not a plain JavaScript object". Rebuild it here.
  const audit = { name: String(fields.name || ''), erasedAt: new Date(Number(fields.erasedAt && fields.erasedAt.getTime ? fields.erasedAt.getTime() : deps.now)) }
  const auditPath = `${ERASED_ORGANIZATIONS_COLLECTION}/${orgId}`
  // As stored now, not as listed when the run began: an organisation restored in between is left alone.
  const isDue = (data) => deps.canonical.organizationEraseDue(data, deps.now)
  const isRenewing = (data) => deps.canonical.organizationSubscriptionRenews(data)
  const stored = await deps.store.organization(orgId)
  if (!isDue(stored)) return null
  if (isRenewing(stored)) {
    deps.logger.warn('organisation not erased: its subscription is still renewing; cancel it in Stripe first', { orgId, stillRenewing: true, dryRun: Boolean(deps.dryRun) })
    return { orgId, dryRun: Boolean(deps.dryRun), stillRenewing: true }
  }
  const work = await readErasure(org, auditPath, deps)
  // Asked again in the same step that marks it: restored or renewing by now, and nothing is written.
  if (!deps.dryRun && !(await deps.store.claimOrganization(orgId, auditPath, { ...audit, status: 'erasing' }, (data) => isDue(data) && !isRenewing(data)))) return null
  actions.push(`set ${auditPath} (erasing)`)

  const seen = new Set()
  for (const user of work.people) {
    // Asked again just before: they can have joined another organisation since.
    if (user.kept || (!deps.dryRun && (await otherOrganizations(deps.store, user.id, orgId)).length > 0)) {
      counts.usersKept += 1
      continue
    }
    counts.usersDeleted += 1
    // Before the users document: a run that stops half way finds the person, and so their passkeys, again.
    for (const path of user.passkeys) {
      counts.passkeys += 1
      await act(`delete ${path}`, () => deps.store.deleteDocument(path))
    }
    await act(`list login ${user.id}`, () => deps.store.listPendingLogin(auditPath, user.id))
    await act(`delete users/${user.id}/private/taxIds`, () => deps.store.deleteDocument(`users/${user.id}/private/taxIds`))
    await act(`delete users/${user.id} (recursive)`, () => deps.store.deleteRecursive(`users/${user.id}`))
    seen.add(user.id)
    await act(`delete auth ${user.id}`, () => deleteListedLogin(user.id, auditPath, counts, deps))
  }
  const leftOver = work.pendingLogins.filter((uid) => !seen.has(uid))
  await retryPendingLogins(leftOver, orgId, auditPath, counts, act, deps)
  for (const membership of work.memberships) {
    counts.memberships += 1
    await act(`delete ${membership.path}`, () => deps.store.deleteDocument(membership.path))
  }
  for (const path of work.invitations) {
    counts.invitations += 1
    await act(`delete ${path}`, () => deps.store.deleteDocument(path))
  }
  for (const path of work.records) {
    counts.otherRecords += 1
    await act(`delete ${path}`, () => deps.store.deleteDocument(path))
  }
  await act(`delete storage organizations/${orgId}/`, () => deps.deleteStoragePrefix(`organizations/${orgId}/`))
  await act(`delete organizations/${orgId} (recursive)`, () => deps.store.deleteRecursive(`organizations/${orgId}`))
  return finishOrganization({ orgId, auditPath, counts, actions, act }, deps)
}

/** The Firestore access for `eraseDueOrganizations`, from the admin SDK. */
function createAdminEraserStore(db) {
  // Required here, not at the top: the unit tests load this file without the functions' node_modules.
  const { FieldPath, FieldValue } = require('firebase-admin/firestore')
  return {
    async erasureEnabled() {
      const snap = await db.doc('platformConfig/app').get()
      return snap.exists && snap.get('organizationErasureEnabled') === true
    },
    async scheduledOrganizations() {
      const snap = await db.collection('organizations').where('deletion.status', '==', 'scheduled').get()
      return snap.docs.map((row) => ({ id: row.id, data: { id: row.id, ...row.data() } }))
    },
    async usersOfOrganization(orgId) {
      // Stored as the id, or (older documents) as the path `organizations/{id}`.
      const rows = new Map()
      for (const value of [orgId, `organizations/${orgId}`]) {
        const snap = await db.collection('users').where('organizationId', '==', value).get()
        for (const row of snap.docs) rows.set(row.id, { id: row.id, data: row.data() })
      }
      return [...rows.values()]
    },
    async membershipsOfOrganization(orgId) {
      const snap = await db.collectionGroup('orgMemberships').where('organizationId', '==', orgId).get()
      return snap.docs.map((row) => ({ uid: row.ref.parent.parent ? row.ref.parent.parent.id : '', path: row.ref.path }))
    },
    async membershipOrgIds(uid) {
      const snap = await db.collection('users').doc(uid).collection('orgMemberships').get()
      return snap.docs.map((row) => row.id)
    },
    async listingOrgIds(uid) {
      // The same two queries as authClaims `organizationsListing`: a `members` map entry, or the creator.
      const [listed, created] = await Promise.all([
        db.collection('organizations').orderBy(new FieldPath('members', uid)).get(),
        db.collection('organizations').where('creatorUserId', '==', uid).get(),
      ])
      return [...new Set([...listed.docs, ...created.docs].map((row) => row.id))]
    },
    async invitationsOfOrganization(orgId) {
      const snap = await db.collection('invitations').where('organizationId', '==', orgId).get()
      return snap.docs.map((row) => row.ref.path)
    },
    async recordsOfOrganization(orgId) {
      const paths = []
      for (const { collection, field } of ORGANIZATION_RECORD_COLLECTIONS) {
        const snap = await db.collection(collection).where(field, '==', orgId).select().get()
        for (const row of snap.docs) paths.push(row.ref.path)
      }
      return paths
    },
    async passkeysOfUser(uid) {
      const snap = await db.collection(PASSKEY_COLLECTION).where('uid', '==', uid).select().get()
      return snap.docs.map((row) => row.ref.path)
    },
    async organization(orgId) {
      const snap = await db.collection('organizations').doc(orgId).get()
      return snap.exists ? { id: snap.id, ...snap.data() } : null
    },
    async claimOrganization(orgId, auditPath, audit, mayErase) {
      const ref = db.collection('organizations').doc(orgId)
      return db.runTransaction(async (transaction) => {
        const snap = await transaction.get(ref)
        if (!snap.exists || !mayErase({ id: snap.id, ...snap.data() })) return false
        transaction.set(db.doc(auditPath), audit, { merge: true })
        // `erasingAt` is new every time: writing what is stored already would not count as a change of the document.
        transaction.update(ref, { 'deletion.restoreBy': 'platform_owner', 'deletion.erasingAt': FieldValue.serverTimestamp() })
        return true
      })
    },
    async erasedOrganization(orgId) {
      const snap = await db.collection(ERASED_ORGANIZATIONS_COLLECTION).doc(orgId).get()
      return snap.exists ? snap.data() : null
    },
    async user(uid) {
      const snap = await db.collection('users').doc(uid).get()
      return snap.exists ? snap.data() : null
    },
    async erasingOrganizations() {
      const snap = await db.collection(ERASED_ORGANIZATIONS_COLLECTION).where('status', '==', 'erasing').get()
      return snap.docs.map((row) => ({ id: row.id, data: row.data() }))
    },
    async pendingLogins(auditPath) {
      const listed = (await db.doc(auditPath).get()).get('pendingLogins')
      return Array.isArray(listed) ? listed.filter((uid) => typeof uid === 'string' && uid !== '') : []
    },
    async listPendingLogin(auditPath, uid) {
      await db.doc(auditPath).set({ pendingLogins: FieldValue.arrayUnion(uid) }, { merge: true })
    },
    async unlistPendingLogin(auditPath, uid) {
      await db.doc(auditPath).set({ pendingLogins: FieldValue.arrayRemove(uid) }, { merge: true })
    },
    async finishErased(auditPath) {
      await db.doc(auditPath).set({ status: 'erased', pendingLogins: FieldValue.delete() }, { merge: true })
    },
    async deleteDocument(path) {
      await db.doc(path).delete()
    },
    async deleteRecursive(path) {
      await db.recursiveDelete(db.doc(path))
    },
    async setDocument(path, fields) {
      await db.doc(path).set(fields, { merge: true })
    },
  }
}

module.exports = { ERASED_ORGANIZATIONS_COLLECTION, ORGANIZATION_RECORD_COLLECTIONS, createAdminEraserStore, erasureSummary, eraseDueOrganizations }
