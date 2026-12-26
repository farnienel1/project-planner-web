/** Contract fixtures for linking a former person's old ids (§11). Plain JSON in; the expected answers are the rulebook's. */
import { formerPeopleForEmail, formerPersonLinkSaves, formerPersonLinkWriteFields, type FormerPersonLinkEntry } from './formerPeople'

const JANE = { id: 'u-jane', displayName: 'Jane Smith', email: 'jane@x.test', personIds: ['u-jane', 'op-7'] }
const NEW_JANE = { id: 'u-new', email: 'jane@x.test' }
const SAM = { id: 'u-sam', email: 'sam@x.test' }

const ENTRIES: Array<[string, FormerPersonLinkEntry[] | undefined]> = [
  ['no entries are given: as before', undefined],
  ['the entry is gone', []],
  ['the entry is on her email', [{ id: 'OP-7', email: ' Jane@x.test ' }]],
  ['the entry has no email and is linked to her old account', [{ id: 'op-7', email: '', linkedUserId: 'U-JANE' }]],
  ['the entry is on the email of somebody without an account', [{ id: 'op-7', email: 'lee@x.test' }]],
  ['the entry is on the email of a colleague', [{ id: 'op-7', email: 'sam@x.test' }]],
  ['the entry is on a colleague\'s email and an old link says her', [{ id: 'op-7', email: 'sam@x.test', linkedUserId: 'u-jane' }]],
  ['the entry has no email and is linked to a colleague', [{ id: 'op-7', email: null, userId: 'u-sam' }]],
  ['the entry has no email and no link: a person of its own', [{ id: 'op-7' }]],
  ['both of her ids are entries of others', [{ id: 'op-7', email: 'sam@x.test' }, { id: 'u-jane', email: 'lee@x.test' }]],
]

export function formerPersonLinkCases(): Array<{ function: string; name: string; input: unknown; expected: unknown }> {
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
  const link = (name: string, more: object) => {
    const input = { person: { id: 'u-new' }, formerPeople: [JANE], roster: [NEW_JANE, SAM], actorUserId: 'u-admin', platform: 'web' as const, ...more }
    return { function: 'formerPersonLinkWriteFields', name, input: plain(input), expected: plain(formerPersonLinkWriteFields(input)) }
  }
  // 1.196.1: at most five ids a save, in this order.
  const saves = (name: string, count: number) => {
    const personIds = Array.from({ length: count }, (_, i) => `old-${i + 1}`)
    const input = { person: { id: 'u-new' }, formerPeople: count ? [{ ...JANE, id: 'old-1', personIds }] : [], roster: [NEW_JANE, SAM], operatives: [], actorUserId: 'u-admin', platform: 'web' as const }
    return { function: 'formerPersonLinkSaves', name, input: plain(input), expected: plain(formerPersonLinkSaves(input)) }
  }
  const offer = (name: string, operatives: FormerPersonLinkEntry[] | undefined, formerPeople = [JANE]) => {
    const input = { email: 'JANE@x.test', formerPeople, roster: [SAM], operatives }
    return { function: 'formerPeopleForEmail', name, input: plain(input), expected: plain(formerPeopleForEmail(input)) }
  }
  return [
    ...ENTRIES.map(([name, operatives]) => link(name, { operatives })),
    link('the entries could not be read: nothing is linked', { operatives: null, rosterUnread: true }),
    link('her old account is a colleague\'s now, and so is the entry linked to it', { operatives: [{ id: 'op-7', linkedUserId: 'u-jane' }], roster: [NEW_JANE, { ...SAM, formerUserIds: ['u-jane'] }] }),
    ...ENTRIES.map(([name, operatives]) => offer(name, operatives)),
    offer('the record of an old entry alone, and the entry is somebody else\'s', [{ id: 'op-7', email: 'sam@x.test' }], [{ ...JANE, id: 'op-7', personIds: ['op-7'] }]),
    saves('nothing to link', 0),
    saves('five ids: one save', 5),
    saves('six ids: two saves', 6),
    saves('eleven ids: three saves', 11),
  ]
}
