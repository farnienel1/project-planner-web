/**
 * Settings → Data health "People with more than one Operatives row": **Keep one row** (admins).
 *
 * `duplicateOperativeRowsTidyPlan` decides everything; an app reads the rows fresh, shows `operativeRowsTidyConfirmText`
 * and writes the plan in one transaction. Nothing is deleted: one row stays active and the others are switched off
 * (`isActive: false`), so a booking, leave record, task or rate-history row filed under any of their ids still finds
 * the person (every reader matches a row by its email whether it is active or not).
 *
 * - **Who**: only a person with a login account that every row's email gives (`operativeRowAccount` with the email join
 *   the booking readers use). Rows on different emails, or with no account, are refused: other rules read those rows as
 *   separate people, so switching one off would change what is shown.
 *   One email is not one person: rows whose names differ (`normalizePersonNamePart`, first and last), or where no row
 *   has a full name, are refused too. Another name on the login is said in the question (`loginNameNote`).
 * - **Which row is kept**: `compareOperativeRows` — the row the profile and the booking pickers use.
 * - **What is carried**: what the kept row does not have: a qualification, its expiry date and its certificate link (by
 *   qualification id, without case), a skill, and a blank phone, trade, notes or start date. A phone, trade or notes
 *   the kept row has is never replaced; a different one is listed in `conflicts`.
 * - **The same qualification on both** (owner 23 Nov: a renewed certificate supersedes the old one): the later expiry
 *   wins together with its own certificate, and an expiry beats none.
 * - **A blank first or last name** on the kept row is filled from another row; a name it has is never replaced.
 * - **Never written**: pay, employment type, email, account links. A person is paid from their rate history and
 *   profile; a row's own pay is only the last fallback, so when the profile has no rate and the rows' pay differs the
 *   tidy is refused (`noRate`) and no pay can change.
 * - **Said, not copied** (`notCopied`): an older certificate, an expiry or certificate with no qualification, and an
 *   account link the kept row lacks.
 */
import { dayKeyInZone } from '../orgTime/zoneTime'
import { operativeRowAccount, type BookingPersonContext, type BookingPersonDocument } from './bookingPersonId'
import { englishDayKeyText } from './englishText'
import { formatMoney } from './money'
import { ROSTER_DOCUMENT_KEYS, documentInstantMs, parseOperativeDocument, type OperativeDocument } from './peopleDocuments'
import { livePayRate, type StoredPay } from './payRate'
import { normalizePersonNamePart } from './duplicateUserNames'
import { compareOperativeRows, operativeRowIsActive } from './operativeRowPreference'
import { normalizeDocumentId } from './scheduleSources'

export const OPERATIVE_ROWS_TIDY_LABEL = 'Keep one row'

export type OperativeRowsTidyRefusal = 'notDuplicate' | 'gone' | 'differentEmail' | 'differentName' | 'noAccount' | 'noRate'

/** `differentName` is the words when no row has a full name; two different names are named in the plan's `message`. */
export const OPERATIVE_ROWS_TIDY_REFUSAL_MESSAGES: Record<OperativeRowsTidyRefusal, string> = {
  notDuplicate: 'This person no longer has more than one active row. Nothing was changed.',
  gone: 'One of these rows is no longer there. Nothing was changed.',
  differentEmail:
    'These rows do not all have the same email address, so they may be different people. Correct the email address first. Nothing was changed.',
  differentName:
    'No row has a first name and a last name, so they may be two people. Add the full name to one of them first. Nothing was changed.',
  noAccount: 'These rows do not belong to one app login, so they cannot be tidied here. Nothing was changed.',
  noRate:
    'This person has no rate on their own profile and these rows have different pay, so their pay could change. Set this person’s rate in Edit user first. Nothing was changed.',
}

/** Shown when a row was changed on another device between the question and the save. */
export const OPERATIVE_ROWS_TIDY_CHANGED_MESSAGE =
  'One of these rows was changed on another device while you were deciding. Nothing was changed — check the rows and try again.'

export type OperativeRowsTidyConflict = {
  kind: 'pay' | 'expiry' | 'certificate' | 'phone' | 'trade' | 'notes' | 'startDate'
  text: string
}

export type OperativeRowsTidyPlan = {
  ok: true
  userId: string
  name: string
  keepRowId: string
  /** The changed fields of the kept row only (a changed map or list is given whole); `{}` when nothing is carried. */
  keepSet: Record<string, unknown>
  retire: Array<{ id: string; set: { isActive: false } }>
  /** Plain English, one line per thing copied to the kept row. */
  carried: string[]
  /** Values that differ, and which one is used. */
  conflicts: OperativeRowsTidyConflict[]
  /** What only a switched-off row holds and is not copied; it stays stored there. */
  notCopied: string[]
  /** Said in the question when the login is in another name than the rows; null when they agree. */
  loginNameNote: string | null
}

export type OperativeRowsTidyInput = {
  organizationId: string
  /** The rows to tidy, as stored now (a row that is gone is left out). */
  rows: ReadonlyArray<BookingPersonDocument>
  /** The row ids the admin was shown; one missing from `rows` refuses. */
  rowIds?: ReadonlyArray<string> | null
  /** The organisation's users documents, the account's with its pay as pay screens read it (`payEditorStartingValues`). */
  users: BookingPersonContext['users']
  emailClaims?: BookingPersonContext['emailClaims']
  timeZone: string
  currency?: string | null
}

type Row = Record<string, unknown>

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const idKey = (value: unknown): string => text(value).toLowerCase()
const byId = (a: { id: string }, b: { id: string }) => (idKey(a.id) < idKey(b.id) ? -1 : idKey(a.id) > idKey(b.id) ? 1 : a.id < b.id ? -1 : 1)

function mapOf(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

/** The entry of a map stored under a qualification id: the exact key first, else another letter case (lowest key). */
function mapEntry(map: Row, id: string, readable: (value: unknown) => boolean): { key: string; value: unknown } | null {
  if (Object.prototype.hasOwnProperty.call(map, id) && readable(map[id])) return { key: id, value: map[id] }
  const key = Object.keys(map)
    .filter((name) => idKey(name) === idKey(id) && readable(map[name]))
    .sort()[0]
  return key === undefined ? null : { key, value: map[key] }
}

function firstText(row: Row, keys: ReadonlyArray<string>): string {
  for (const key of keys) if (text(row[key])) return text(row[key])
  return ''
}

const isDate = (value: unknown): boolean => documentInstantMs(value) != null
const isLink = (value: unknown): boolean => text(value) !== ''

function assignments(row: Row): Row[] {
  if (!Array.isArray(row.qualifications)) return []
  return row.qualifications.filter((entry): entry is Row => Boolean(entry && typeof entry === 'object' && text((entry as Row).id)))
}

const skillToken = (entry: unknown): string => (typeof entry === 'string' ? text(entry) : text(mapOf(entry).id) || text(mapOf(entry).name))

const tradeText = (row: Row): string =>
  text(row.tradeTypePreset) && text(row.tradeTypePreset) !== 'Other' ? text(row.tradeTypePreset) : text(row.tradeTypeCustom) || text(row.tradeTypePreset)

const samePay = (a: StoredPay, b: StoredPay): boolean =>
  a.payBasis === b.payBasis && a.dayRate === b.dayRate && a.hourlyRate === b.hourlyRate

const hasRate = (pay: StoredPay): boolean => pay.dayRate != null || pay.hourlyRate != null

function payText(pay: StoredPay, employmentType: unknown, currency: string | null | undefined): string {
  const amount = pay.payBasis === 'hourly' ? pay.hourlyRate : pay.dayRate
  const rate = amount != null ? `${formatMoney(amount, currency)} ${pay.payBasis === 'hourly' ? 'an hour' : 'a day'}` : 'no rate'
  const type = idKey(employmentType)
  return type ? `${rate}, ${type === 'paye' ? 'PAYE' : 'self-employed'}` : rate
}

type NameParts = { first: string; last: string }
const nameParts = (row: { firstName: string; lastName: string }): NameParts => ({
  first: normalizePersonNamePart(row.firstName),
  last: normalizePersonNamePart(row.lastName),
})
const shownName = (row: { firstName: string; lastName: string }): string => `${row.firstName} ${row.lastName}`.replace(/\s+/g, ' ').trim()

/** Null when every row's name is one person's; else why not. A part a row leaves blank says nothing. */
function namesDiffer(rows: ReadonlyArray<OperativeDocument>): string | null {
  const full = rows.find((row) => nameParts(row).first && nameParts(row).last)
  if (!full) return OPERATIVE_ROWS_TIDY_REFUSAL_MESSAGES.differentName
  const name = nameParts(full)
  const other = rows.find((row) => {
    const parts = nameParts(row)
    return (parts.first !== '' && parts.first !== name.first) || (parts.last !== '' && parts.last !== name.last)
  })
  return other
    ? `One row is ${shownName(full)} and another is ${shownName(other)}, so they may be two people. Correct the name or the email address on one of them first. Nothing was changed.`
    : null
}

export function duplicateOperativeRowsTidyPlan(
  input: OperativeRowsTidyInput
): OperativeRowsTidyPlan | { ok: false; reason: OperativeRowsTidyRefusal; message: string } {
  const refuse = (reason: OperativeRowsTidyRefusal, message = OPERATIVE_ROWS_TIDY_REFUSAL_MESSAGES[reason]) => ({ ok: false as const, reason, message })
  const present = new Set(input.rows.map((row) => idKey(row.id)))
  if ((input.rowIds ?? []).some((id) => !present.has(idKey(id)))) return refuse('gone')

  // Read as every screen reads them (`parseOperativeDocument`: active, names, pay); a placeholder row is nobody.
  const read = new Map<string, OperativeDocument>()
  for (const row of input.rows) {
    const parsed = parseOperativeDocument(row.id, row.data, input.timeZone)
    if (parsed && !parsed.isPlaceholder && operativeRowIsActive(row.data)) read.set(row.id, parsed)
  }
  const rows = input.rows
    .filter((row) => read.has(row.id))
    .map((row) => ({ ...row.data, id: row.id }) as Row & { id: string })
    .sort(compareOperativeRows)
  if (rows.length < 2) return refuse('notDuplicate')
  if (!text(rows[0].email) || rows.some((row) => idKey(row.email) !== idKey(rows[0].email))) return refuse('differentEmail')
  const differ = namesDiffer([...rows].sort(byId).map((row) => read.get(row.id)!))
  if (differ) return refuse('differentName', differ)
  const context: BookingPersonContext = {
    organizationId: input.organizationId,
    operatives: input.rows,
    users: input.users,
    emailClaims: input.emailClaims ?? null,
    matchUsersByEmail: true,
  }
  const accounts = rows.map((row) => operativeRowAccount({ id: row.id, data: row }, context, { requireEmailJoin: true }))
  const first = accounts[0]
  if (!first.ok || accounts.some((account) => !account.ok || normalizeDocumentId(account.userId) !== normalizeDocumentId(first.userId))) {
    return refuse('noAccount')
  }
  const account = input.users.find((user) => user.id === first.userId)?.data ?? {}

  // The preferred row first; of several switched off, the preferred one's value is the one carried.
  const [kept, ...retired] = rows
  const pay = (row: { id: string }): StoredPay => livePayRate(read.get(row.id) as never)
  const ownRate = hasRate(livePayRate(account as never))
  if (!ownRate && retired.some((row) => !samePay(pay(row), pay(kept)))) return refuse('noRate')

  const keepSet: Row = {}
  const carried: string[] = []
  const conflicts: OperativeRowsTidyConflict[] = []
  const notCopied: string[] = []
  const other = retired.length === 1 ? 'the other' : 'another row'
  const offRow = retired.length === 1 ? 'the row that is switched off' : 'its own row, switched off'
  const dayOf = (value: unknown): string => dayKeyInZone(new Date(documentInstantMs(value) ?? 0), input.timeZone)
  const dayText = (value: unknown): string => englishDayKeyText(dayOf(value), 'dayShortMonthYear')

  const qualifications = [...(Array.isArray(kept.qualifications) ? (kept.qualifications as unknown[]) : [])]
  // Of two entries with one id the named one is held.
  const held = new Map([...assignments(kept)].sort((a, b) => Number(text(a.name) !== '') - Number(text(b.name) !== '')).map((entry) => [idKey(entry.id), entry]))
  // An entry stored without a name is shown nowhere (`parseOperativeDocument`), so it never hides another row's named one.
  const named = new Map([...rows].reverse().flatMap((row) => assignments(row).flatMap((entry) => (text(entry.name) ? [[idKey(entry.id), entry] as const] : []))))
  const keptExpiries = mapOf(kept.qualificationExpiryDates)
  const keptCertificates = mapOf(kept.qualificationCertificateURLs)
  const expiries = { ...mapOf(kept.qualificationExpiryDates) }
  const certificates = { ...mapOf(kept.qualificationCertificateURLs) }
  let listChanged = false
  let expiriesChanged = false
  let certificatesChanged = false
  for (const row of retired) {
    const rowExpiries = mapOf(row.qualificationExpiryDates)
    const rowCertificates = mapOf(row.qualificationCertificateURLs)
    for (const entry of Array.isArray(row.qualifications) ? (row.qualifications as unknown[]) : []) {
      if (text(mapOf(entry).name) && !text(mapOf(entry).id)) notCopied.push(`${text(mapOf(entry).name)}: stored without its library id`)
    }
    const own = new Map(assignments(row).map((entry) => [idKey(entry.id), named.get(idKey(entry.id)) ?? entry]))
    const loose = new Set<string>()
    const datedIds = Object.keys(rowExpiries).filter((id) => isDate(rowExpiries[id]))
    const linkedIds = Object.keys(rowCertificates).filter((id) => isLink(rowCertificates[id]))
    // A date or certificate of a qualification only the kept row lists still belongs to that qualification.
    for (const id of [...datedIds, ...linkedIds].map(idKey).sort()) if (!own.has(id)) loose.add(id)
    for (const id of [...own.keys(), ...loose]) {
      const entry = own.get(id) ?? named.get(id)
      const expiry = mapEntry(rowExpiries, text(entry?.id) || id, isDate)
      const certificate = mapEntry(rowCertificates, text(entry?.id) || id, isLink)
      if (!entry && !held.has(id)) {
        if (expiry) notCopied.push(`An expiry date (${dayText(expiry.value)}) that belongs to no qualification`)
        if (certificate) notCopied.push('A certificate that belongs to no qualification')
        continue
      }
      const listed = held.get(id)
      const isNew = !listed || Boolean(!text(listed.name) && text(entry?.name))
      const label = text(entry?.name) || text(listed?.name) || 'Unnamed qualification'
      if (isNew && entry) {
        const taken = listed ? { ...listed, ...entry, id: listed.id } : entry
        if (listed) qualifications[qualifications.indexOf(listed)] = taken
        else qualifications.push(taken)
        held.set(id, taken)
        listChanged = true
      }
      const heldId = text(held.get(id)?.id)
      const heldExpiry = mapEntry(expiries, heldId, isDate)
      const heldCertificate = mapEntry(certificates, heldId, isLink)
      // With three rows or more, the date or certificate held by now may have come from another switched-off row.
      const keptExpiry = mapEntry(keptExpiries, heldId, isDate)
      const keptCertificate = mapEntry(keptCertificates, heldId, isLink)
      const heldOn = heldExpiry && (!keptExpiry || dayOf(keptExpiry.value) !== dayOf(heldExpiry.value)) ? 'one row' : 'the row that is kept'
      const certificateOn =
        heldCertificate && text(keptCertificate?.value) !== text(heldCertificate.value) ? 'copied to the row that is kept' : 'on the row that is kept'
      const takeCertificate = () => {
        certificates[heldCertificate?.key ?? heldId] = certificate?.value
        certificatesChanged = true
      }
      const differentLink = Boolean(certificate && heldCertificate && text(certificate.value) !== text(heldCertificate.value))
      const extras: string[] = []
      const newer = Boolean(expiry && (!heldExpiry || dayOf(expiry.value) > dayOf(heldExpiry.value)))
      const older = Boolean(expiry && heldExpiry && dayOf(expiry.value) < dayOf(heldExpiry.value))
      if (newer && expiry) {
        expiries[heldExpiry?.key ?? heldId] = expiry.value
        expiriesChanged = true
        const replaces = Boolean(heldExpiry || differentLink)
        if (certificate && (!heldCertificate || differentLink)) takeCertificate()
        if (!replaces) {
          extras.push(`expiry ${dayText(expiry.value)}`)
          if (certificate && !heldCertificate) extras.push('certificate')
        } else {
          const kept = heldExpiry ? `expires ${dayText(heldExpiry.value)}` : 'has no expiry date'
          const used = heldExpiry ? 'The later date is used' : 'The date is used'
          const link = certificate
            ? ', with its own certificate.'
            : heldCertificate && heldExpiry
              ? `. It has no certificate of its own, so the one for ${dayText(heldExpiry.value)} stays.`
              : '.'
          conflicts.push({ kind: 'expiry', text: `${label} ${kept} on ${heldOn} and ${dayText(expiry.value)} on ${other}. ${used}${link}` })
        }
      } else if (older && expiry && heldExpiry) {
        conflicts.push({
          kind: 'expiry',
          text: `${label} expires ${dayText(heldExpiry.value)} on ${heldOn} and ${dayText(expiry.value)} on ${other}. The later date is used${heldCertificate ? ', with its own certificate' : ''}.`,
        })
        // An older certificate is never put beside a later date.
        if (certificate && !heldCertificate) notCopied.push(`${label}: the certificate for ${dayText(expiry.value)}`)
      } else if (certificate && !heldCertificate) {
        takeCertificate()
        extras.push('certificate')
      } else if (differentLink) {
        conflicts.push({ kind: 'certificate', text: `${label} has a different certificate on each row. The one ${certificateOn} is used; the other stays on ${offRow}.` })
      }
      if (isNew) carried.push(`Qualification: ${label}${extras.length > 0 ? ` (${extras.join(', ')})` : ''}`)
      else if (extras.length > 0) carried.push(`${label}: ${extras.join(', ')}`)
    }
  }
  if (listChanged) keepSet.qualifications = qualifications
  if (expiriesChanged) keepSet.qualificationExpiryDates = expiries
  if (certificatesChanged) keepSet.qualificationCertificateURLs = certificates

  const skills = [...(Array.isArray(kept.skills) ? (kept.skills as unknown[]) : [])]
  const skillKeys = new Set(skills.map((entry) => idKey(skillToken(entry))))
  const newSkills = retired.flatMap((row) => (Array.isArray(row.skills) ? (row.skills as unknown[]) : [])).filter((entry) => {
    const key = idKey(skillToken(entry))
    if (!key || skillKeys.has(key)) return false
    skillKeys.add(key)
    return true
  })
  if (newSkills.length > 0) {
    keepSet.skills = [...skills, ...newSkills]
    carried.push(newSkills.length === 1 ? '1 skill' : `${newSkills.length} skills`)
  }

  // A name part the kept row leaves blank (`namesDiffer` has already refused two different names).
  // Both parts are written together: a row stored with only `name` is read from it only while both parts are blank.
  const names = { firstName: text(read.get(kept.id)!.firstName), lastName: text(read.get(kept.id)!.lastName) }
  let nameFilled = false
  for (const [part, field] of [['firstName', 'First name'], ['lastName', 'Last name']] as const) {
    if (names[part]) continue
    const found = retired.map((row) => text(read.get(row.id)![part])).find(Boolean)
    if (!found) continue
    names[part] = found
    nameFilled = true
    carried.push(`${field}: ${found}`)
  }
  if (nameFilled) {
    if (names.firstName !== text(kept.firstName)) keepSet.firstName = names.firstName
    if (names.lastName !== text(kept.lastName)) keepSet.lastName = names.lastName
    if (text(kept.name)) keepSet.name = `${names.firstName} ${names.lastName}`.trim()
  }

  const single = (kind: 'phone' | 'trade' | 'notes', label: string, readValue: (row: Row) => string, write: (row: Row) => Row) => {
    let value = readValue(kept)
    const onKept = value !== ''
    for (const row of retired) {
      const found = readValue(row)
      if (!found) continue
      if (!value) {
        value = found
        Object.assign(keepSet, write(row))
        carried.push(`${label}: ${kind === 'notes' ? 'copied' : found}`)
      } else if (idKey(found) !== idKey(value)) {
        conflicts.push({
          kind,
          text:
            kind === 'notes'
              ? `The notes are different. The ones ${onKept ? 'on' : 'copied to'} the row that is kept stay; the others stay on ${offRow}.`
              : `${label} is ${value} on ${onKept ? 'the row that is kept' : 'one row'} and ${found} on ${other}. ${value} is kept.`,
        })
      }
    }
  }
  single('phone', 'Phone', (row) => firstText(row, ROSTER_DOCUMENT_KEYS.phone), (row) => ({ phone: firstText(row, ROSTER_DOCUMENT_KEYS.phone) }))
  single('trade', 'Trade', tradeText, (row) => ({
    ...(text(row.tradeTypePreset) ? { tradeTypePreset: text(row.tradeTypePreset) } : {}),
    ...(text(row.tradeTypeCustom) ? { tradeTypeCustom: text(row.tradeTypeCustom) } : {}),
  }))
  single('notes', 'Notes', (row) => text(row.notes), (row) => ({ notes: text(row.notes) }))
  let startDate = documentInstantMs(kept.startDate) == null ? null : kept.startDate
  const startOnKept = startDate != null
  for (const row of retired) {
    if (documentInstantMs(row.startDate) == null) continue
    const found = dayText(row.startDate)
    if (startDate == null) {
      startDate = row.startDate
      keepSet.startDate = row.startDate
      carried.push(`Start date: ${found}`)
    } else if (found !== dayText(startDate)) {
      conflicts.push({
        kind: 'startDate',
        text: `Start date is ${dayText(startDate)} on ${startOnKept ? 'the row that is kept' : 'one row'} and ${found} on ${other}. ${dayText(startDate)} is kept.`,
      })
    }
  }

  const keptPay = payText(pay(kept), kept.employmentType, input.currency)
  for (const row of retired) {
    const rowPay = payText(pay(row), row.employmentType, input.currency)
    if (rowPay === keptPay) continue
    conflicts.push({
      kind: 'pay',
      text: `Pay on the list is ${keptPay} on the row that is kept and ${rowPay} on ${other}. Neither is changed: ${
        ownRate ? 'this person is paid from their own profile and rate history' : 'their employment type is the one on their own profile'
      }.`,
    })
  }
  const link = (row: Row) => firstText(row, ROSTER_DOCUMENT_KEYS.linkedUserId)
  if (!link(kept) && retired.some((row) => link(row))) {
    notCopied.push('The stored link to the app login (the row that is kept is matched to the login by its email address)')
  }

  const rowName = shownName(rows.map((row) => read.get(row.id)!).find((row) => nameParts(row).first && nameParts(row).last)!)
  const login = { firstName: text(account.firstName), lastName: text(account.surname) || text(account.lastName) }
  const loginName = shownName(login)
  return {
    ok: true,
    userId: first.userId,
    name: loginName || rowName,
    keepRowId: kept.id,
    keepSet,
    retire: retired.map((row) => ({ id: row.id, set: { isActive: false } })),
    carried,
    conflicts,
    notCopied,
    loginNameNote:
      loginName && normalizePersonNamePart(loginName) !== normalizePersonNamePart(rowName)
        ? `The app login is in the name of ${loginName}; the rows say ${rowName}. Check this is one person.`
        : null,
  }
}

/** The question before the save. */
export function operativeRowsTidyConfirmText(
  plan: Pick<OperativeRowsTidyPlan, 'name' | 'retire' | 'carried' | 'conflicts'> & Partial<Pick<OperativeRowsTidyPlan, 'notCopied' | 'loginNameNote'>>
): string {
  const one = plan.retire.length === 1
  const listed = (heading: string, lines: ReadonlyArray<string>) => (lines.length > 0 ? [`${heading}\n${lines.map((line) => `• ${line}`).join('\n')}`] : [])
  return [
    `Keep one row for ${plan.name}?`,
    ...(plan.loginNameNote ? [plan.loginNameNote] : []),
    `The other ${one ? 'row is' : `${plan.retire.length} rows are`} switched off, not deleted. Their bookings, leave and pay history stay as they are.`,
    ...listed('Copied to the row that is kept:', plan.carried),
    ...listed(`Different on the ${one ? 'two ' : ''}rows:`, plan.conflicts.map((conflict) => conflict.text)),
    ...listed(`Not copied (it stays on the row${one ? ' that is' : 's that are'} switched off):`, plan.notCopied ?? []),
  ].join('\n\n')
}
