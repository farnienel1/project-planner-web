/**
 * The Sub contractors, Wholesalers and Materials rules moved into the rulebook answer exactly as the website did.
 * Each `was…` function is the website's own code, copied word for word before the move; both sides get the same
 * random input.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import {
  dayKeyInOrganizationZone,
  excludeActor,
  materialAddedNotices,
  materialCatalogueDuplicate,
  materialCatalogueDuplicateMessage,
  materialIdentityKey,
  materialOrderRecipients,
  materialRecipientEmailKey,
  materialSearchScore,
  subcontractorContactFields,
  subcontractorContactNameParts,
  subcontractorContactReady,
  subcontractorContactsWith,
  subcontractorFirmFields,
  subcontractorFirmList,
  subcontractorFirmReady,
  subcontractorTrades,
  wholesalerActivity,
  wholesalerCity,
  wholesalerHistoryMatches,
  wholesalerList,
  wholesalerSendSummary,
} from '../canonical/index.ts'
import { effectivePermissions, permissionLevelOf } from '../canonical/permissionLevels.ts'
import { canManageOrganisationQualifications, staffAccountRole } from '../permissions.ts'
import { parseQualificationDoc } from '../qualifications/orgQualificationStorage.ts'
import { rulebookPerson, rulebookRoster } from '../staff/rulebookPeople.ts'
import type { User } from '../../types/index.ts'

let seed = 59
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const pick = <T,>(values: readonly T[]): T => values[Math.floor(random() * values.length)]
const some = <T,>(values: readonly T[], max: number): T[] => Array.from({ length: Math.floor(random() * (max + 1)) }, () => pick(values))
const RUNS = 3000

const NAMES = ['Steele Roofing', 'steele roofing', 'Émile Drylining', 'Zed Ltd', ' Acme ', 'acme', 'O’Neil & Co']
const TRADES = ['Roofing', 'roofing', 'Dry lining', 'Electrical', ' M&E ', 'All']
const WORDS = ['', ' ', 'Sam', ' Sam ', 'Lee', 'van der  Berg', 'sam@x.test', ' 07700 900123 ']
const QUERIES = ['', '  ', 'steele', 'ROOF', ' lining', 'é', 'zzz', 'a', 'london', '900', 'sam@']

// MARK: - Sub contractors

type WasContact = { id: string; name: string; email: string; contactNumber: string; position: string; tradeType?: string; createdAt: Date }
type WasFirm = { id: string; name: string; subcontractorType: string; website?: string; address?: string; contacts: WasContact[]; createdAt: Date; updatedAt: Date }

function wasSubcontractorPayload(subcontractor: WasFirm) {
  return {
    id: subcontractor.id,
    name: subcontractor.name.trim(),
    subcontractorType: subcontractor.subcontractorType.trim(),
    website: subcontractor.website?.trim() || null,
    address: subcontractor.address?.trim() || null,
    contacts: subcontractor.contacts.map((contact) => ({
      id: contact.id,
      name: contact.name.trim(),
      email: contact.email.trim(),
      contactNumber: contact.contactNumber.trim(),
      position: contact.position,
      tradeType: contact.tradeType?.trim() || null,
      createdAt: contact.createdAt.getTime(),
    })),
    createdAt: subcontractor.createdAt.getTime(),
    updatedAt: subcontractor.updatedAt.getTime(),
  }
}

test('Sub contractors: the stored firm, the trades and the list are as the website had them', () => {
  const contact = (): WasContact => ({ id: pick(['c1', 'c2', 'C1']), name: pick(WORDS), email: pick(WORDS), contactNumber: pick(WORDS), position: pick(['Finance', 'Installer']), tradeType: pick([undefined, ...WORDS]), createdAt: new Date(1.7e12 + Math.floor(random() * 1e9)) })
  for (let run = 0; run < RUNS; run += 1) {
    const firm: WasFirm = { id: 'F1', name: pick([...NAMES, '', ' ']), subcontractorType: pick([...TRADES, '']), website: pick([undefined, ...WORDS]), address: pick([undefined, ...WORDS]), contacts: some([0, 1, 2], 3).map(contact), createdAt: new Date(1.6e12), updatedAt: new Date(1.7e12) }
    const write = subcontractorFirmFields(
      { ...firm, createdAtMs: firm.createdAt.getTime(), contacts: firm.contacts.map((row) => ({ ...row, createdAtMs: row.createdAt.getTime() })) },
      { nowMs: firm.updatedAt.getTime() }
    )
    const wasReady = Boolean(firm.name.trim() && firm.subcontractorType.trim())
    assert.equal(subcontractorFirmReady(firm), wasReady)
    assert.deepEqual(write?.fields ?? null, wasReady ? wasSubcontractorPayload(firm) : null)

    const firms = some(NAMES, 6).map((name, index) => ({ id: String(index), name, subcontractorType: pick(TRADES) }))
    const [trade, search] = [pick([...TRADES, 'All', 'ELECTRICAL']), pick(QUERIES)]
    const wasTrades = Array.from(new Set(firms.map((row) => row.subcontractorType).filter(Boolean))).sort((a, b) => a.localeCompare(b))
    assert.deepEqual(subcontractorTrades(firms), wasTrades)
    const query = search.trim().toLowerCase()
    const wasList = [...firms]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .filter((row) => {
        if (trade !== 'All' && row.subcontractorType.toLowerCase() !== trade.toLowerCase()) return false
        if (!query) return true
        return row.name.toLowerCase().includes(query) || row.subcontractorType.toLowerCase().includes(query)
      })
    assert.deepEqual(subcontractorFirmList(firms, { trade, query: search }), wasList)
  }
})

test('Sub contractors: an operative is saved as the website saved them', () => {
  for (let run = 0; run < RUNS; run += 1) {
    const [first, last, email, phone, tradeType] = [pick(WORDS), pick(WORDS), pick(WORDS), pick(WORDS), pick(WORDS)]
    const position = pick(['Finance', 'Installer', 'Supervisor'])
    const createdAtMs = pick([undefined, 1.6e12])
    const was = {
      id: 'c9',
      name: `${first.trim()} ${last.trim()}`.trim(),
      email: email.trim(),
      contactNumber: phone.trim(),
      position,
      tradeType: tradeType.trim() || null,
      createdAtMs: createdAtMs ?? 1.7e12,
    }
    const wasValid = Boolean(first.trim() && last.trim())
    assert.equal(subcontractorContactReady({ firstName: first, lastName: last }), wasValid)
    assert.deepEqual(subcontractorContactFields({ id: 'c9', firstName: first, lastName: last, email, contactNumber: phone, position, tradeType, createdAtMs }, { nowMs: 1.7e12 }), wasValid ? was : null)

    const name = pick(['Sam Lee', 'Sam', 'Sam van der Berg', '', 'Sam  Lee'])
    assert.deepEqual(subcontractorContactNameParts(name), { firstName: name.split(' ')[0] || '', lastName: name.split(' ').slice(1).join(' ') || '' })

    const contacts = some(['a', 'b', 'c'], 3).map((id) => ({ id, name: 'old' }))
    const saved = { id: pick(['a', 'b', 'd']), name: 'new' }
    const exists = contacts.some((row) => row.id === saved.id)
    assert.deepEqual(subcontractorContactsWith(contacts, saved), exists ? contacts.map((row) => (row.id === saved.id ? saved : row)) : [...contacts, saved])
  }
})

// MARK: - Wholesalers

function wasCityFromAddress(address?: string) {
  if (!address) return ''
  const parts = address.split(',').map((part) => part.trim()).filter(Boolean)
  return parts.length > 1 ? parts[parts.length - 2] || parts[parts.length - 1] : address
}

test('Wholesalers: the search, the town, the figures and the history are as the website had them', () => {
  const ADDRESSES = [undefined, '', '1 High St, London, E1 6AN', 'London', 'London, ', ' , ', '1 High St, , Leeds', 'Unit 4, Leeds,LS1 1AA']
  const EMAILS = ['sam@x.test', 'SAM@x.test', 'orders@y.test', 'pat@z.test']
  const LINES = [
    { name: 'Copper pipe 22mm', brand: 'Acme', productCode: 'CP22', lengthDisplay: '3 M', quantity: 2 },
    { name: 'Cable', brand: undefined, productCode: '', lengthDisplay: undefined, quantity: 12.5 },
    { name: 'Tray', brand: 'Swift', productCode: 'T-100', lengthDisplay: '', quantity: 1 },
  ]
  for (let run = 0; run < RUNS; run += 1) {
    const wholesalers = some(NAMES, 5).map((name, index) => ({
      id: String(index),
      name,
      trade: pick([undefined, ...TRADES]),
      address: pick(ADDRESSES),
      contacts: some(EMAILS, 3).map((email) => ({ name: pick(['Sam Lee', 'Orders']), email, phone: pick([undefined, '0113 900 900', '']) })),
    }))
    for (const row of wholesalers) assert.equal(wholesalerCity(row.address), wasCityFromAddress(row.address))
    const search = pick(QUERIES)
    const query = search.trim().toLowerCase()
    const wasSorted = [...wholesalers].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    const wasFiltered = !query
      ? wasSorted
      : wasSorted.filter((row) => {
          const city = wasCityFromAddress(row.address).toLowerCase()
          return (
            row.name.toLowerCase().includes(query) ||
            (row.trade || '').toLowerCase().includes(query) ||
            city.includes(query) ||
            row.contacts.some(
              (contact) =>
                contact.name.toLowerCase().includes(query) ||
                contact.email.toLowerCase().includes(query) ||
                (contact.phone || '').toLowerCase().includes(query)
            )
          )
        })
    assert.deepEqual(wholesalerList(wholesalers, search), wasFiltered)

    // The store gives the send records newest first.
    const records = Array.from({ length: Math.floor(random() * 9) }, (_, index) => ({
      id: `r${index}`,
      requestType: pick(['order', 'quote']),
      sentAtMs: Date.UTC(2026, 9, 24) + Math.floor(random() * 72) * 3_600_000,
      materialsDateMs: pick([undefined, Date.UTC(2026, 9, 25, 23, 30)]),
      recipients: [{ email: pick(EMAILS), wholesalerName: pick([undefined, ...NAMES]) }],
      lines: some(LINES, 5),
    })).sort((a, b) => b.sentAtMs - a.sentAtMs)
    for (const selected of wholesalers) {
      const emails = new Set(selected.contacts.map((c) => c.email.toLowerCase()))
      const history = records.filter((record) =>
        record.recipients.some(
          (recipient) =>
            emails.has((recipient.email || '').toLowerCase()) || (recipient.wholesalerName || '').toLowerCase() === selected.name.toLowerCase()
        )
      )
      const activity = wholesalerActivity(selected, records)
      assert.deepEqual(activity.recordIds, history.map((r) => r.id))
      assert.deepEqual(activity.recentRecordIds, history.slice(0, 5).map((r) => r.id))
      assert.equal(activity.totalOrders, history.filter((r) => r.requestType === 'order').length)
      assert.equal(activity.lastSendMs, history[0]?.sentAtMs ?? null)
      assert.equal(activity.lastOrderMs, history.find((r) => r.requestType === 'order')?.sentAtMs ?? null)
    }
    const type = pick(['order', 'quote'])
    const date = pick(['', '2026-10-24', '2026-10-25', '2026-10-26'])
    const material = pick(['', ' ', 'copper', '22mm', 'swift', 't100', 'nothing here'])
    const timeZone = pick(['Europe/London', 'America/New_York'])
    for (const record of records) {
      assert.deepEqual(wholesalerSendSummary(record), {
        title: `${record.requestType === 'order' ? 'Order' : 'Quote'} · ${record.lines.length} item${record.lines.length === 1 ? '' : 's'}`,
        lines: `${record.lines.slice(0, 3).map((line) => `${line.name} × ${line.quantity}`).join(' · ') || 'No line items'}${record.lines.length > 3 ? ` · +${record.lines.length - 3} more` : ''}`,
      })
      const was = (() => {
        if (record.requestType !== type) return false
        if (date) {
          const key = dayKeyInOrganizationZone(new Date(record.materialsDateMs || record.sentAtMs).toISOString(), timeZone)
          if (key !== date) return false
        }
        if (!material.trim()) return true
        return record.lines.some((line) => materialSearchScore(material, { name: line.name, brand: line.brand, productCode: line.productCode, length: line.lengthDisplay }) > 0)
      })()
      assert.equal(wholesalerHistoryMatches(record, { requestType: type, dayKey: date, query: material, timeZone }), was)
    }
  }
})

// MARK: - Materials

function wasMaterialOrderRecipientsInput(params: {
  project: { managerIds?: string[] }
  managers: ReadonlyArray<{ id: string; email?: string }>
  users: readonly User[]
  adder: Pick<User, 'id' | 'email' | 'formerUserIds'>
}) {
  const sameEmail = (user: Pick<User, 'id' | 'email'>) => {
    const key = materialRecipientEmailKey(user.email)
    return key ? params.users.filter((row) => row.id !== user.id && materialRecipientEmailKey(row.email) === key).map((row) => row.id) : []
  }
  return {
    jobManagerIds: params.project.managerIds ?? [],
    managers: params.managers.map((row) => ({ id: row.id, email: row.email })),
    accounts: params.users.map((user) => ({
      id: user.id,
      email: user.email,
      isActive: user.isActive !== false,
      formerIds: user.formerUserIds ?? [],
      aliasIds: sameEmail(user),
      role: staffAccountRole(user),
    })),
    adderIds: [params.adder.id, ...(params.adder.formerUserIds ?? []), ...sameEmail(params.adder)],
  }
}

test('Materials: "Material added" reaches the people the website told, with the same words', () => {
  const ROLES: Array<Partial<User>> = [
    { role: 'manager', permissions: { manager: true } as User['permissions'] },
    { role: 'admin', permissions: { adminAccess: true } as User['permissions'] },
    { role: 'operative', permissions: { operativeMode: true } as User['permissions'] },
    { role: 'manager', permissions: {} as User['permissions'] },
    { isSuperAdmin: true, role: 'admin', permissions: {} as User['permissions'] },
  ]
  let told = 0
  for (let run = 0; run < RUNS; run += 1) {
    const users = ['u1', 'u2', 'U3', 'u4', 'u5', 'u6'].slice(0, 2 + Math.floor(random() * 5)).map(
      (id) =>
        ({
          id,
          email: pick(['pat@x.test', 'PAT@x.test ', 'ada@x.test', 'lee@x.test', '', 'kim@x.test']),
          firstName: 'T',
          surname: id,
          organizationId: 'org',
          isActive: random() > 0.15,
          passwordSet: random() > 0.1,
          isSuperAdmin: false,
          policyAccepted: true,
          createdAt: new Date(0),
          updatedAt: new Date(0),
          formerUserIds: some(['old-1', 'old-2'], 1),
          ...pick(ROLES),
        }) as User
    )
    const adder = pick(users)
    const managers = [
      { id: 'row-pat', email: 'pat@x.test' },
      { id: 'row-ada', email: 'Ada@x.test' },
      { id: 'row-none', email: undefined },
    ]
    const project = { id: 'J1', siteName: 'Station Rd', managerIds: some(['ROW-PAT', 'row-ada', 'u1', 'U2', 'u3', 'old-1', 'row-none', 'gone'], 4), collection: pick(['projects', 'smallWorks', undefined] as const) }
    const materialName = pick(['', ' ', ' Pipe ', 'Cable'])
    const wasIds = excludeActor(
      materialOrderRecipients(wasMaterialOrderRecipientsInput({ project, managers, users, adder })).map((row) => row.userId),
      rulebookPerson(adder, users),
      rulebookRoster(users)
    )
    const was = wasIds.map((userId) => ({
      organizationId: 'org',
      type: 'material_order_placed',
      title: 'Material added',
      message: `Ada added ${materialName.trim() || 'a material'} on ${project.siteName}.`,
      userId,
      relatedId: 'J1',
      catalogue: project.collection ?? null,
    }))
    const now = materialAddedNotices({ organizationId: 'org', job: project, materialName, addedByName: 'Ada', adder: rulebookPerson(adder, users), managers, roster: rulebookRoster(users) })
    assert.deepEqual(now.map(({ actorUserId: _actor, ...row }) => row), was)
    told += was.length
  }
  assert.ok(told > RUNS / 4, `the random companies must tell someone (${told})`)
})

test('Materials: the catalogue asks about the same duplicate with the same words', () => {
  const codes = [undefined, '', 'AB1', 'ab1 ', 'AB 1']
  for (let run = 0; run < RUNS; run += 1) {
    const items = some(['Pipe', ' pipe', 'Cable', 'Copper  pipe', 'copper pipe'], 5).map((name, index) => ({ id: String(index), name, productCode: pick(codes) }))
    const next = { id: pick(['0', '1', 'new']), name: pick(['Pipe', 'PIPE ', 'Copper pipe', 'Tray']), productCode: pick(codes) }
    const key = materialIdentityKey(next.name, next.productCode)
    const dup = items.find((item) => item.id !== next.id && materialIdentityKey(item.name, item.productCode) === key)
    assert.equal(materialCatalogueDuplicate(next, items), dup ?? null)
    assert.equal(materialCatalogueDuplicateMessage(next), `"${next.name}" with code "${next.productCode || ''}" is already in your catalogue. Add anyway?`)
  }
})

// MARK: - Qualifications

function wasParseQualificationDoc(id: string, data: Record<string, unknown>) {
  const optionalString = (value: unknown) => (typeof value === 'string' ? value.trim() || undefined : undefined)
  const optionalNumber = (value: unknown) => (value == null || typeof value !== 'number' || !Number.isFinite(value) ? undefined : value)
  const parseFirestoreDate = (value: unknown) => (value as { toDate?: () => Date } | null | undefined)?.toDate?.()
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (!name) return null
  const createdAt = parseFirestoreDate(data.createdAt) || new Date(0)
  const updatedAt = parseFirestoreDate(data.updatedAt) || createdAt || new Date()
  return {
    id,
    name,
    hasEndDate: data.hasEndDate === true,
    endDate: parseFirestoreDate(data.endDate),
    createdAt,
    updatedAt,
    code: optionalString(data.code) || id,
    section: optionalString(data.section),
    subsection: optionalString(data.subsection),
    awardingBody: optionalString(data.awardingBody),
    level: optionalNumber(data.level) ?? null,
    renewYears: optionalNumber(data.renewYears) ?? null,
    renewalType: optionalString(data.renewalType),
    status: optionalString(data.status),
    notes: optionalString(data.notes),
  }
}

test('Qualifications: a library document reads as before, whatever is missing from it', () => {
  const words = [undefined, null, '', ' ', ' Plant ', 'IPAF']
  const stamps = [undefined, null, Timestamp.fromMillis(1766000000123), Timestamp.fromMillis(1700000000000)]
  const numbers = [undefined, null, 0, 2, 2.5]
  for (let run = 0; run < RUNS; run += 1) {
    const data = {
      name: pick(words), hasEndDate: pick([undefined, null, true, false]), endDate: pick(stamps), createdAt: pick(stamps), updatedAt: pick(stamps),
      code: pick(words), section: pick(words), subsection: pick(words), awardingBody: pick(words), level: pick(numbers), renewYears: pick(numbers),
      renewalType: pick(words), status: pick(words), notes: pick(words),
    }
    // A missing level or renewal is null now, where it was undefined: every reader tests `!= null`.
    assert.deepEqual(parseQualificationDoc('Q1', data), wasParseQualificationDoc('Q1', data))
  }
})

test('Qualifications: the same people keep the library', () => {
  const flags = ['isSuperAdmin', 'adminAccess', 'operativeMode', 'manager', 'qualifications'] as const
  let yes = 0
  for (let run = 0; run < RUNS; run += 1) {
    const stored = () => Object.fromEntries(flags.map((flag) => [flag, pick([undefined, true, false])]))
    const user = { id: 'u', role: pick([undefined, 'admin', 'manager', 'operative', 'member']), ...stored(), permissions: pick([undefined, stored()]) } as unknown as User
    const was = permissionLevelOf(user) === 'operative' ? false : user.isSuperAdmin === true || effectivePermissions(user).qualifications === true
    assert.equal(canManageOrganisationQualifications(user), was)
    if (was) yes += 1
  }
  assert.ok(yes > RUNS / 10 && yes < RUNS)
})
