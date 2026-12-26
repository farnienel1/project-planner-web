/**
 * Contract fixtures for lists, search and what screens say (1.188.0, points 116 to 169): Super Admin by name and its
 * question, the mark of a deleted ready-made qualification, the days of leave typed on Add user, the ids a job's material
 * lines are filed under, the custom range's button, the jobs "New task" offers and the toolbox talk PDF.
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { editSlotBreakWarningHours, editSlotSave } from './editBookingSlot'
import { jobRecordIds, jobRecordRows } from './jobRecordIds'
import { payeRangeButtonLabel } from './payePages'
import { parseRemovedQualification, qualificationRowPlan, qualificationWasRemoved } from './qualificationLibrary'
import { qualificationLibraryDelete } from './starterQualificationLibrary'
import { siteAuditReportText, wrapSiteAuditReportText } from './siteAuditReport'
import { superAdminChangeQuestion, superAdminSuccessors } from './superAdminChange'
import { newTaskJobs, taskJobLocation } from './taskViewing'
import { toolboxTalkPdfLayout, toolboxTalkPdfSignatureRef, type ToolboxTalkPdfInput } from './toolboxTalkPdfLayout'
import { addUserLeaveDaysCheck } from './userForms'

const TALK: ToolboxTalkPdfInput = {
  talk: { id: 'T1', referenceCode: 'TBT-1', title: 'Working on ladders', isGeneral: false, trades: ['Electrical'], purpose: 'Falls are the biggest cause of injury.\nRead this first.', keyPoints: ['Check it – every day.', 'Three points of contact.'], status: 'approved', version: 2 },
  issue: { weekCommencingMs: Date.parse('2026-06-28T23:00:00Z') },
  signatures: [
    { id: 's1', userId: 'u-1', status: 'signed', signedAtMs: Date.parse('2026-07-01T23:30:00Z'), image: { width: 520, height: 130 } },
    { id: 's2', userId: 'u-2', status: 'pending' },
  ],
  users: [{ id: 'U-1', firstName: 'Pat', surname: 'Lee', tradeTypePreset: 'Scaffolder' }, { id: 'u-2', firstName: '', surname: '', email: 'jo@example.test' }],
  projectLabel: 'C123',
  timeZone: 'Europe/London',
}

/** Names of every kind on one toolbox talk (1.193.0): long ones take more lines, and no letter is lost. */
const NAMES: ReadonlyArray<readonly [string, string]> = [
  ['Muhammad Abdul', 'Rahman Khan'],
  ['Wolfeschlegelsteinhausenbergerdorffwelche', ''],
  ['Иван', 'Петров'],
  ['Γιώργος', 'Παπαδόπουλος'],
  ['Łukasz', 'Wiśniewski'],
  ['Ștefan', 'Ionuț'],
  ['Nguyễn', 'Thị Ánh Tuyết'],
  ['Sam 👷🏽‍♂️', 'Hill'],
  ['محمد', 'عبد الرحمن'],
  ['משה', 'כהן'],
]
const NAMED_TALK: ToolboxTalkPdfInput = {
  ...TALK,
  talk: { ...TALK.talk, title: 'Lifting ≤ 25 kg ✓' },
  signatures: NAMES.map((_, index) => ({ id: `s${index}`, userId: `u-${index}`, status: 'pending' })),
  users: NAMES.map(([firstName, surname], index) => ({ id: `u-${index}`, firstName, surname, tradeTypePreset: 'Electrician' })),
  projectLabel: 'C123 Station Road Extension',
}
/** Seven people with a name of three lines: the last grown row that does not fit starts the next page. */
const GROWN_TALK: ToolboxTalkPdfInput = {
  ...NAMED_TALK,
  signatures: NAMED_TALK.signatures!.slice(0, 8),
  users: NAMED_TALK.users!.map((user) => ({ ...user, firstName: 'Maximiliana Alexandrina', surname: 'Featherstonehaugh Montgomery' })),
}

export function listsAndWordsCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const add = <A extends unknown[]>(fn: string, name: string, run: (...args: A) => unknown, ...args: A) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...args) ?? null }))

  const admin = (id: string, firstName: string, surname: string, email: string) => ({ id, firstName, surname, email, isActive: true, permissions: { adminAccess: true } })
  add('superAdminSuccessors', 'by name, one without a name by email', superAdminSuccessors,
    [admin('u-1', 'Zed', 'Ash', 'a@example.test'), admin('u-2', 'Ann', 'Bell', 'z@example.test'), admin('u-3', '', '', 'mid@example.test')], 'u-0')
  add('superAdminChangeQuestion', 'an administrator', superAdminChangeQuestion, { firstName: 'Ann', surname: 'Bell' } as never)
  add('superAdminChangeQuestion', 'nobody named', superAdminChangeQuestion, {} as never)
  add('superAdminChangeQuestion', 'somebody made an administrator first', superAdminChangeQuestion, { firstName: 'Ann', surname: 'Bell' } as never, { makeAdmin: true })

  const mark = { removed: true, removedName: 'ECS Gold Card', updatedAt: 1_798_000_000_000 }
  add('parseRemovedQualification', 'the mark of a deleted ready-made one', parseRemovedQualification, 'EL-ECS-GOLD', mark)
  add('parseRemovedQualification', 'an entry of the library', parseRemovedQualification, 'EL-ECS-GOLD', { name: 'ECS Gold Card' })
  add('parseRemovedQualification', 'a mark that was given a name again is an entry', parseRemovedQualification, 'EL-ECS-GOLD', { ...mark, name: 'ECS Gold Card' })
  const removed = [{ id: 'EL-ECS-GOLD', name: 'ECS Gold Card' }]
  add('qualificationWasRemoved', 'by its id, renamed since', qualificationWasRemoved, { id: 'EL-ECS-GOLD', name: 'x' } as never, removed)
  add('qualificationWasRemoved', 'another one', qualificationWasRemoved, { id: 'own-1', name: 'Site induction' } as never, removed)
  add('qualificationLibraryDelete', 'a ready-made one leaves a mark', qualificationLibraryDelete, { documentId: 'EL-ECS-IE', name: 'ECS', nowMs: 1_798_000_000_000 })
  add('qualificationLibraryDelete', "the company's own is deleted", qualificationLibraryDelete, { documentId: 'own-1', name: 'Site induction', nowMs: 1_798_000_000_000 })

  for (const typed of ['28', ' 22.5 ', '', 'x', '0', '-1', '365', '366']) add('addUserLeaveDaysCheck', `"${typed}"`, addUserLeaveDaysCheck, typed, { daysPerYear: 20 } as never)
  add('addUserLeaveDaysCheck', 'blank, in a company that stored 0', addUserLeaveDaysCheck, '', { daysPerYear: 0 } as never)

  const uuid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
  for (const id of [uuid, 'job_42', ' ']) add('jobRecordIds', id.trim() || 'blank', jobRecordIds, id)
  const rows = ['Job_42', jobRecordIds('job_42')[2].toLowerCase(), 'job_43', null].map((projectId, index) => ({ id: `m${index}`, projectId }))
  add('jobRecordRows', 'a job whose id is not a UUID', jobRecordRows as (...args: [typeof rows, string]) => unknown, rows, 'job_42')

  for (const page of ['overtime', 'priceWork', 'expense'] as const) add('payeRangeButtonLabel', page, payeRangeButtonLabel, page)

  const evening = { collection: 'bookings' as const, timeSlot: 'EVENING', workStartTime: '16:00', workEndTime: '20:00', isBreakRemoved: false }
  const change = (times: object) => ({ chip: 'CUSTOM' as const, collection: 'bookings' as const, times: { workStartTime: '16:00', workEndTime: '20:00', isBreakRemoved: true, ...times }, stored: evening })
  add('editSlotSave', 'an Evening, only the break changed', editSlotSave, change({}))
  add('editSlotSave', 'an Evening, the break and the times changed', editSlotSave, change({ workEndTime: '19:00' }))
  add('editSlotSave', 'an unknown word, only the break changed', editSlotSave, { ...change({}), stored: { ...evening, timeSlot: 'NIGHT' } })
  add('editSlotBreakWarningHours', 'an Evening, only the break changed', editSlotBreakWarningHours, { chip: 'CUSTOM' as const, hoursChanged: true, hours: { timeSlot: 'EVENING', workStartTime: '16:00', workEndTime: '20:00', isBreakRemoved: false } })
  add('editSlotBreakWarningHours', 'an Evening nobody changed', editSlotBreakWarningHours, { chip: 'CUSTOM' as const, hoursChanged: false, hours: { timeSlot: 'EVENING', workStartTime: '16:00', workEndTime: '20:00', isBreakRemoved: false } })

  const cal = { person: { id: 'u-cal', email: 'cal@example.test' }, operatives: [], listLoaded: true }
  for (const viewerLevel of ['operative', 'manager'] as const) add('qualificationRowPlan', `no staff entry yet, level ${viewerLevel}`, qualificationRowPlan, { ...cal, viewerLevel })

  const projects = [{ id: 'P1', jobNumber: 'C123', siteName: 'Station Rd', isLive: true }, { id: 'P2', jobNumber: 'C9', siteName: 'Old Rd', isLive: false }]
  const smallWorks = [{ id: 'S1', jobNumber: 'S9', siteName: 'Mill Lane' }, { id: 'S2' }]
  add('newTaskJobs', 'live jobs, the projects first', newTaskJobs, { projects, smallWorks })
  add('taskJobLocation', 'a job without a name', taskJobLocation, { id: 'P3', jobNumber: 'C7' }, 'project' as const)

  add('toolboxTalkPdfSignatureRef', 'a signature', toolboxTalkPdfSignatureRef, 's1')
  add('toolboxTalkPdfLayout', 'sent to two people, one signed', toolboxTalkPdfLayout, TALK)
  add('toolboxTalkPdfLayout', 'from the library', toolboxTalkPdfLayout, { talk: { id: 'T2', title: '', isGeneral: true } })
  add('toolboxTalkPdfLayout', 'names of every kind, an app that draws every letter', toolboxTalkPdfLayout, { ...NAMED_TALK, drawsAllLetters: true })
  add('toolboxTalkPdfLayout', 'names of every kind, an app that does not say so', toolboxTalkPdfLayout, NAMED_TALK)
  add('toolboxTalkPdfLayout', 'a grown row starts the next page', toolboxTalkPdfLayout, GROWN_TALK)
  for (const [firstName, surname] of NAMES) {
    const name = `${firstName} ${surname}`.trim()
    add('siteAuditReportText', `${name}, every letter drawn`, siteAuditReportText, name, true)
    add('wrapSiteAuditReportText', `${name}, every letter drawn`, wrapSiteAuditReportText, name, 10, 127, true, true)
  }
  return out
}
