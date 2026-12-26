/**
 * Contract fixtures for the toolbox talk library and issuing a talk (P470). Plain JSON in; the expected answers are the
 * rulebook's. The picker cases pass a small `library`: the built-in one is counted by `toolboxTalkLibrary.test.ts`.
 */
import {
  toolboxPublishTimeText,
  toolboxRecipientTrade,
  toolboxRecipientsSelectedText,
  toolboxScheduleDefaults,
  toolboxScheduleTime,
  toolboxTalkAddRecipientsWrite,
  toolboxTalkNotNotifiedText,
  toolboxTalkIssueWrite,
  toolboxTalkRecipientChoices,
  toolboxTalkRecipientEligible,
} from './toolboxTalkIssuing'
import {
  findTalkForIssue,
  toolboxPlatformLibraryTalks,
  toolboxTalkById,
  toolboxTalkPicker,
  toolboxTalksForJob,
  type ToolboxLibraryTalk,
} from './toolboxTalkLibrary'

const NOW = Date.UTC(2026, 11, 24, 9, 30)
const LONDON = 'Europe/London'
const ISSUE_ID = '0F8FAD5B-D9CB-469F-A165-70867728950E'

const talk = (id: string, title: string, over: Partial<ToolboxLibraryTalk> = {}): ToolboxLibraryTalk => ({
  id, referenceCode: id, title, category: 'General', isGeneral: true, trades: [], purpose: `Why: ${title}`, keyPoints: ['One', 'Two'],
  source: 'library', status: 'approved', fileURL: null, ...over,
})
export const TOOLBOX_LIBRARY = [
  talk('TBT-GEN-002', 'Manual handling'),
  talk('TBT-GEN-001', 'Ladders'),
  talk('TBT-ELE-001', 'Isolation', { category: 'Electrical', isGeneral: false, trades: ['Electrical'] }),
]
const PLATFORM_TALKS = [talk('TBT-GEN-900', 'Winter driving'), talk('TBT-GEN-001', 'Renamed ladders')]
/** A job's own talks: a stored copy with no real title, an upload named only by its file, and a junk row. */
const STORED_TALKS = [
  talk('TBT-GEN-001', 'TBT-GEN-001', { purpose: '', keyPoints: [] }),
  talk('up-1', 'Untitled', { referenceCode: null, source: 'uploaded', fileURL: 'https://files.test/o/organizations%2FORG%2FHot%20works.pdf?alt=media' }),
  talk('junk', 'TBT'),
]
const PICKER = { library: TOOLBOX_LIBRARY, platformTalks: PLATFORM_TALKS, storedTalks: STORED_TALKS }

const person = (id: string, firstName: string, over: Record<string, unknown> = {}) => ({
  id, email: `${id.toLowerCase()}@site.test`, firstName, surname: 'Test', role: 'operative', operativeMode: true, isActive: true, passwordSet: true, ...over,
})
/** Everyone in the company as stored: two records of one person, and four people who cannot be sent a talk. */
export const TOOLBOX_PEOPLE = [
  person('U-1', 'Ann', { tradeTypePreset: 'Electrician', formerUserIds: ['old-ann'] }),
  person('U-1B', 'Ann', { email: 'U-1@site.test', isActive: false }),
  person('U-2', 'Bo', { tradeTypePreset: 'Other', tradeTypeCustom: 'Glazier' }),
  person('U-3', 'Cy', { role: 'manager', operativeMode: false, manager: true }),
  person('U-4', 'Di', { role: 'admin', operativeMode: false, adminAccess: true }),
  person('U-5', 'Not signed up', { passwordSet: false }),
  person('U-6', 'Left', { isActive: false }),
  person('U-7', 'Ghost', { ghost: true, email: '', passwordSet: false }),
  person('U-8', 'Deleted user', { surname: '', email: '' }),
]
const CHOICES = {
  users: TOOLBOX_PEOPLE,
  operatives: [{ id: 'OP-2', email: 'u-2@site.test' }],
  managers: [],
  jobId: 'job-1',
  bookings: [
    { personId: 'OP-2', projectId: 'JOB-1', status: 'Confirmed' },
    { personId: 'U-1', projectId: 'job-1', status: 'Cancelled' },
    { personId: 'U-1', projectId: 'job-2', status: 'Confirmed' },
  ],
  managerSiteBookings: [{ userId: 'U-3', locationType: 'project', locationId: 'job-1' }],
}

const JOB = { jobId: 'job-1', jobCollection: 'projects', siteName: 'Station Road', roster: TOOLBOX_PEOPLE, nowMs: NOW, timeZone: LONDON }
const ISSUE = { ...JOB, issueId: ISSUE_ID, talk: TOOLBOX_LIBRARY[1], issuer: TOOLBOX_PEOPLE[3], recipientUserIds: ['U-1', 'old-ann', 'U-2'], includeIssuer: true }
/** The job's document as stored, its times as a JSON caller holds them. */
export const TOOLBOX_STORED_DOCUMENT = {
  parentId: 'job-1',
  talks: [{ id: 'TBT-GEN-001', title: 'Ladders' }],
  issues: [
    {
      id: 'ISSUE-1', projectId: 'job-1', talkId: 'TBT-GEN-001', weekCommencing: { seconds: 1765756800, nanoseconds: 0 }, issuedByUserId: 'U-3',
      issuedAt: { seconds: 1765789200, nanoseconds: 0 }, recipientUserIds: ['old-ann'], status: 'completed',
    },
  ],
  signatures: [{ id: 'SIG-1', issueId: 'ISSUE-1', userId: 'old-ann', status: 'signed', readConfirmed: true, signedAt: { seconds: 1765800000, nanoseconds: 0 } }],
}
const ADD = { ...JOB, stored: TOOLBOX_STORED_DOCUMENT, issueId: 'issue-1', sender: TOOLBOX_PEOPLE[2], talkTitle: 'Ladders' }

export function toolboxTalkCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  push('toolboxTalkPicker', 'every talk: built-in, platform and the job’s own', [PICKER], toolboxTalkPicker as never)
  push('toolboxTalkPicker', 'the General chip and a search', [{ ...PICKER, trade: 'General', search: ' LADDER ' }], toolboxTalkPicker as never)
  push('toolboxTalkPicker', 'a trade chip', [{ library: TOOLBOX_LIBRARY, trade: 'Electrical' }], toolboxTalkPicker as never)
  push('toolboxTalkPicker', 'the job’s talks as stored: an incomplete row is read, an empty one is skipped', [{ library: TOOLBOX_LIBRARY, platformTalks: [null, { id: 'P-1', title: 'Cold weather' }], storedTalks: [...TOOLBOX_STORED_DOCUMENT.talks, null, { id: 'own-1', title: 'Site rules' }] }], toolboxTalkPicker as never)
  push('toolboxTalkPicker', 'P667: a draft upload, one for everybody that also names a trade', [{ library: [], storedTalks: [talk('up-2', 'Site rules', { source: 'uploaded', status: 'draft', trades: ['Joinery'], purpose: '' }), talk('up-3', 'Lifting plan', { isGeneral: false, trades: ['Plant', 'Steel Fixing'], fileURL: 'https://x.test/lift.pdf' })] }], toolboxTalkPicker as never)
  push('toolboxTalkPicker', 'nothing matches', [{ library: TOOLBOX_LIBRARY, search: 'crane' }], toolboxTalkPicker as never)
  push('toolboxTalksForJob', 'a stored copy with no real title gets the built-in one; a junk row is left out', [PICKER], toolboxTalksForJob as never)
  for (const id of ['tbt-gen-001', 'up-1', 'nobody']) push('toolboxTalkById', id, [{ ...PICKER, talkId: id }], toolboxTalkById as never)
  push('toolboxPlatformLibraryTalks', 'the older field name, one row with no id', [{ toolboxTalks: [{ id: 'P-1', title: 'Cold weather', trades: ['Plumbing'] }, { title: 'No id' }] }], toolboxPlatformLibraryTalks as never)
  push('toolboxPlatformLibraryTalks', 'no talks', [{}], toolboxPlatformLibraryTalks as never)
  push('findTalkForIssue', 'the built-in talk, then the job’s own', [{ talkId: 'tbt-gen-001' }, TOOLBOX_LIBRARY, STORED_TALKS], findTalkForIssue as never)

  for (const user of TOOLBOX_PEOPLE) push('toolboxTalkRecipientEligible', user.firstName === 'Ann' ? `${user.firstName} (${user.id})` : user.firstName, [user], toolboxTalkRecipientEligible as never)
  push('toolboxRecipientTrade', 'a trade typed in', [{ tradeTypePreset: 'Other', tradeTypeCustom: 'Glazier' }], toolboxRecipientTrade as never)
  push('toolboxRecipientTrade', 'no trade', [{}], toolboxRecipientTrade as never)
  push('toolboxTalkRecipientChoices', 'everyone, one entry per person', [CHOICES], toolboxTalkRecipientChoices as never)
  push('toolboxTalkRecipientChoices', 'only the people booked on the job', [{ ...CHOICES, trade: 'Live' }], toolboxTalkRecipientChoices as never)
  push('toolboxTalkRecipientChoices', 'sending to more people, with a search', [{ ...CHOICES, alreadySentUserIds: ['old-ann'], search: 'glaz' }], toolboxTalkRecipientChoices as never)
  for (const count of [0, 3]) push('toolboxRecipientsSelectedText', String(count), [count], toolboxRecipientsSelectedText)

  push('toolboxScheduleDefaults', 'tomorrow at 08:00', [NOW, LONDON], toolboxScheduleDefaults)
  push('toolboxScheduleDefaults', 'already the next day in the company’s zone', [Date.UTC(2026, 11, 24, 12), 'Pacific/Auckland'], toolboxScheduleDefaults)
  for (const [name, dayKey, time, timeZone] of [
    ['a coming day', '2026-12-25', '08:00', LONDON],
    ['on the company’s clock, not the phone’s', '2026-12-25', '08:00', 'Pacific/Auckland'],
    ['a time that has passed: issued now', '2026-12-24', '09:30', LONDON],
    ['after the clocks change', '2027-03-29', '08:00', LONDON],
    ['no time yet', '2026-12-25', '', LONDON],
    ['not a real day', '2027-02-30', '08:00', LONDON],
  ] as const) push('toolboxScheduleTime', name, [{ dayKey, time, nowMs: NOW, timeZone }], toolboxScheduleTime as never)
  push('toolboxPublishTimeText', 'September reads Sept', [Date.UTC(2026, 8, 4, 7), LONDON], toolboxPublishTimeText)
  push('toolboxPublishTimeText', 'the short day, for a card', [Date.UTC(2026, 8, 4, 7), LONDON, { shortDay: true }], toolboxPublishTimeText)

  push('toolboxTalkIssueWrite', 'the job’s first talk: the talk is copied in, one row per person', [{ ...ISSUE, stored: null }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'a talk the job already has', [{ ...ISSUE, stored: TOOLBOX_STORED_DOCUMENT }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'scheduled for later', [{ ...ISSUE, stored: null, scheduled: true, publishAt: Date.UTC(2026, 11, 29, 8), includeIssuer: false }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'a time that has passed: issued now', [{ ...ISSUE, stored: null, scheduled: true, publishAt: NOW - 60_000 }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'a retry: already stored', [{ ...ISSUE, issueId: 'issue-1', stored: TOOLBOX_STORED_DOCUMENT }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'a retry with other people: only those on the stored talk are told', [{ ...ISSUE, issueId: 'issue-1', stored: { issues: [{ id: 'ISSUE-1', talkId: 'TBT-GEN-001', recipientUserIds: ['U-2'] }] }, recipientUserIds: ['U-1', 'U-4'] }], toolboxTalkIssueWrite as never)
  const sent = { issues: [{ id: 'ISSUE-1', talkId: 'tbt-gen-001', recipientUserIds: ['U-2'] }] }
  push('toolboxTalkIssueWrite', 'a retry with more people: who the stored talk does not hold', [{ ...ISSUE, issueId: 'issue-1', stored: sent, recipientUserIds: ['old-ann', 'U-1', 'U-2'] }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'a retry with another talk', [{ ...ISSUE, issueId: 'issue-1', talk: { ...TOOLBOX_LIBRARY[1], id: 'TBT-GEN-099', referenceCode: 'TBT-GEN-099' }, stored: sent, recipientUserIds: ['U-2'], includeIssuer: false }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'the sender known by id only: named from the roster', [{ ...ISSUE, issuer: { id: 'u-3' }, stored: TOOLBOX_STORED_DOCUMENT }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'no talk chosen', [{ ...ISSUE, stored: null, talk: null }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'nobody chosen', [{ ...ISSUE, stored: null, recipientUserIds: [], includeIssuer: false }], toolboxTalkIssueWrite as never)
  push('toolboxTalkIssueWrite', 'scheduled with no time', [{ ...ISSUE, stored: null, scheduled: true }], toolboxTalkIssueWrite as never)

  push('toolboxTalkAddRecipientsWrite', 'two more people; one had it under an old id; a finished talk opens again', [{ ...ADD, addedUserIds: ['U-1', 'U-2', 'U-4'] }], toolboxTalkAddRecipientsWrite as never)
  push('toolboxTalkAddRecipientsWrite', 'only people who have it', [{ ...ADD, addedUserIds: ['U-1'] }], toolboxTalkAddRecipientsWrite as never)
  const later = { ...ADD, nowMs: NOW + 60_000 }
  const added = toolboxTalkAddRecipientsWrite({ ...ADD, addedUserIds: ['U-2'] } as never)
  const storedSince = { ...TOOLBOX_STORED_DOCUMENT, ...added.update }
  push('toolboxTalkAddRecipientsWrite', 'the same people again', [{ ...later, stored: storedSince, addedUserIds: ['U-2'] }], toolboxTalkAddRecipientsWrite as never)
  const earlierTry = { nowMs: NOW, addedUserIds: added.addedUserIds }
  push('toolboxTalkAddRecipientsWrite', 'a try again after a lost answer: told under the ids of the first try', [{ ...later, stored: storedSince, addedUserIds: ['U-2'], earlierTry }], toolboxTalkAddRecipientsWrite as never)
  push('toolboxTalkAddRecipientsWrite', 'a try again that was never stored', [{ ...later, addedUserIds: ['U-2'], earlierTry }], toolboxTalkAddRecipientsWrite as never)
  push('toolboxTalkNotNotifiedText', 'nobody', [0], toolboxTalkNotNotifiedText)
  push('toolboxTalkNotNotifiedText', 'one person', [1], toolboxTalkNotNotifiedText)
  push('toolboxTalkNotNotifiedText', 'a scheduled talk', [2, { scheduled: true }], toolboxTalkNotNotifiedText)
  push('toolboxTalkNotNotifiedText', 'a RAMS', [2, { rams: true }], toolboxTalkNotNotifiedText)
  push('toolboxTalkAddRecipientsWrite', 'nobody chosen', [{ ...ADD, addedUserIds: [] }], toolboxTalkAddRecipientsWrite as never)
  push('toolboxTalkAddRecipientsWrite', 'deleted on another device', [{ ...ADD, issueId: 'gone', addedUserIds: ['U-2'] }], toolboxTalkAddRecipientsWrite as never)
  return out
}
