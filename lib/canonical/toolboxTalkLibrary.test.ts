import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import {
  TOOLBOX_TALK_UPLOADED_TEXT,
  displayTalkTitle,
  filterToolboxTalks,
  findTalkForIssue,
  groupTalksByCategory,
  isPlaceholderTalkTitle,
  mergeToolboxTalks,
  overlayToolboxLibraries,
  parseHealthSafetyDocument,
  talkFileNameHint,
  talkTradeFilters,
  toolboxPlatformLibraryTalks,
  toolboxTalkDetailText,
  type ToolboxLibraryTalk,
} from './index.ts'
import { toolboxTalkById, toolboxTalkLibrary, toolboxTalkPicker, toolboxTalksForJob } from './toolboxTalkLibraryPacked.ts'

function talk(partial: Partial<ToolboxLibraryTalk> & Pick<ToolboxLibraryTalk, 'id' | 'title'>): ToolboxLibraryTalk {
  return { category: 'General', isGeneral: true, trades: [], purpose: '', keyPoints: [], source: 'library', status: 'approved', ...partial }
}

test('bundled toolbox talk seed matches the iOS master library', () => {
  const talks = toolboxTalkLibrary()
  assert.equal(talks.length, 568)
  const general = talks.filter((talk) => talk.category === 'General' || talk.isGeneral)
  assert.equal(general.length, 48)
  assert.equal(talks[0]?.referenceCode, 'TBT-GEN-001')
  assert.equal(talks[talks.length - 1]?.referenceCode, 'TBT-PLA-040')
  const categories = new Set(talks.map((talk) => talk.category))
  for (const category of [
    'General',
    'Electrical',
    'Mechanical',
    'Plumbing & Gas',
    'Groundworks',
    'Scaffolding',
    'Brick & Block',
    'Joinery',
    'Drylining',
    'Painting',
    'Roofing',
    'Demolition',
    'Steel Fixing',
    'Plant',
  ]) {
    assert.equal(categories.has(category), true, `missing category ${category}`)
  }
  assert.equal(
    talks.every((talk) => talk.purpose.trim().length > 0 && talk.keyPoints.length > 0),
    true
  )
  assert.equal(
    talks.every((talk) => !isPlaceholderTalkTitle(talk.title)),
    true
  )
})

test('talk filters match library search and trade chips including general talks', () => {
  const talks = [
    talk({ id: '1', title: 'Safe isolation', category: 'electrical', isGeneral: false, trades: ['Electrician'], purpose: 'Lock off' }),
    talk({ id: '2', title: 'Slips and trips', category: 'general', isGeneral: true, trades: [], purpose: 'Housekeeping' }),
    talk({ id: '3', title: 'Pipework', category: 'plumbing', isGeneral: false, trades: ['Plumber'] }),
  ]
  assert.deepEqual(talkTradeFilters(talks), ['All', 'General', 'Electrician', 'Plumber'])
  assert.deepEqual(
    filterToolboxTalks(talks, '', 'Electrician').map((row) => row.id),
    ['1']
  )
  assert.deepEqual(
    filterToolboxTalks(talks, '', 'General').map((row) => row.id),
    ['2']
  )
  assert.deepEqual(
    filterToolboxTalks(talks, 'lock', 'All').map((row) => row.id),
    ['1']
  )
  assert.deepEqual(
    groupTalksByCategory(talks).map((group) => group.category),
    ['General', 'Electrical', 'Plumbing']
  )
  assert.deepEqual(
    groupTalksByCategory([
      talk({ id: 'a', title: 'A', category: 'General' }),
      talk({ id: 'b', title: 'B', category: 'general' }),
    ]).map((group) => group.category),
    ['General']
  )
})

test('seed talks win over a thin firestore overlay and extras are kept', () => {
  const seed = [
    talk({ id: 'TBT-GEN-001', referenceCode: 'TBT-GEN-001', title: 'Working at Height', purpose: 'Falls', keyPoints: ['A'] }),
  ]
  const platform = [
    talk({ id: 'TBT-GEN-001', referenceCode: 'TBT-GEN-001', title: 'WH', purpose: '', keyPoints: [] }),
    talk({ id: 'TBT-CUSTOM-1', referenceCode: 'TBT-CUSTOM-1', title: 'Site specific', isGeneral: false, trades: ['Joinery'] }),
  ]
  const merged = overlayToolboxLibraries(seed, platform)
  assert.equal(merged.length, 2)
  const height = merged.find((row) => row.referenceCode === 'TBT-GEN-001')
  assert.equal(height?.title, 'Working at Height')
  assert.equal(height?.purpose, 'Falls')
  assert.equal(merged.some((row) => row.id === 'TBT-CUSTOM-1'), true)
})


test('findTalkForIssue matches library reference codes used as talkId', () => {
  const talk = {
    id: 'uuid-1',
    referenceCode: 'TBT-ELE-004',
    title: 'Electrical isolation',
    category: 'electrical',
    isGeneral: false,
    trades: ['Electrician'],
    purpose: '',
    keyPoints: [],
    source: 'library',
    status: 'approved',
    version: 1,
    updatedAt: new Date(),
  }
  const found = findTalkForIssue({ talkId: 'TBT-ELE-004' }, [talk], [])
  assert.equal(found?.title, 'Electrical isolation')
})

test('findTalkForIssue skips a stored TBT placeholder and uses the real library talk', () => {
  const library = {
    id: 'TBT-GEN-001',
    referenceCode: 'TBT-GEN-001',
    title: 'Working at Height',
    category: 'General',
    isGeneral: true,
    trades: [],
    purpose: 'Falls',
    keyPoints: ['Guardrails'],
    source: 'library',
    status: 'approved',
    version: 1,
    updatedAt: new Date(),
  }
  const placeholder = {
    ...library,
    id: 'stored-placeholder',
    title: 'TBT',
    purpose: '',
    keyPoints: [],
  }
  const found = findTalkForIssue({ talkId: 'stored-placeholder' }, [library], [placeholder])
  assert.equal(found?.title, 'Working at Height')
  assert.equal(found?.id, 'TBT-GEN-001')
})


test('placeholder titles match the iOS filler list and bare TBT codes', () => {
  for (const title of ['', 'TBT', 'custom', 'Toolbox talk', 'Untitled', 'TBT-ELE-004', 'tbt-gen-001']) {
    assert.equal(isPlaceholderTalkTitle(title), true, title)
  }
  assert.equal(isPlaceholderTalkTitle('Working at Height'), false)
  assert.equal(isPlaceholderTalkTitle('TBT for the roof edge'), false)
})

test('a storage object name is not shown as the talk title', () => {
  const stored = talk({
    id: 'upload-audit',
    title: 'dul1tDjfQfMX6ruXPHb8kJX5P7g2 1789399717 SiteAudit C983 Pre-Start 2Jun26',
    source: 'uploaded',
    fileURL: 'https://storage.example/siteAudits/dul1tDjfQfMX6ruXPHb8kJX5P7g2%201789399717%20SiteAudit%20C983%20Pre-Start%202Jun26.pdf',
  })
  const merged = mergeToolboxTalks([], [], [stored])
  assert.equal(merged[0]?.title, 'SiteAudit C983 Pre-Start 2Jun26')
  assert.equal(displayTalkTitle('Working at Height'), 'Working at Height')
})

test('file name hint uses the uploaded file name', () => {
  assert.equal(
    talkFileNameHint('https://storage.example/o/organizations%2Forg%2Ftalks%2FSite_induction.pdf?alt=media'),
    'Site induction'
  )
})

test('stored TBT rows are repaired or dropped and the real catalogue stays', () => {
  const catalog = toolboxTalkLibrary()
  const stored = [
    talk({ id: 'TBT-GEN-001', title: 'TBT', purpose: 'TBT', keyPoints: [] }),
    talk({ id: 'junk-1', title: 'TBT' }),
    talk({ id: 'junk-2', title: 'TBT-ELE-004' }),
    talk({
      id: 'upload-1',
      title: 'TBT',
      source: 'uploaded',
      fileURL: 'https://storage.example/talks/Hot_works_permit.pdf',
      purpose: 'Our site permit rules',
      keyPoints: ['Permit first'],
    }),
    talk({ id: 'custom-1', title: 'Site specific induction', isGeneral: false, trades: ['Joinery'] }),
  ]
  const platform = [
    talk({ id: 'TBT-GEN-001', title: 'TBT' }),
    talk({ id: 'platform-1', title: 'TBT' }),
    talk({ id: 'platform-2', title: 'Yard traffic plan', isGeneral: false, trades: ['Plant'] }),
  ]
  const merged = mergeToolboxTalks(catalog, platform, stored)
  assert.equal(merged.length, 568 + 3)
  const height = merged.find((row) => row.id === 'TBT-GEN-001')
  assert.equal(height?.title, 'Working at Height')
  assert.match(height?.purpose || '', /Falls from height/)
  assert.ok((height?.keyPoints.length || 0) > 0)
  assert.equal(merged.some((row) => row.title === 'TBT' || row.title === 'TBT-ELE-004'), false)
  assert.equal(merged.find((row) => row.id === 'upload-1')?.title, 'Hot works permit')
  assert.equal(merged.some((row) => row.id === 'custom-1'), true)
  assert.equal(merged.some((row) => row.id === 'platform-2'), true)
  assert.equal(merged.some((row) => row.id === 'platform-1'), false)
})

test('the talk picker gives every built-in talk without the caller passing them', () => {
  const picker = toolboxTalkPicker()
  assert.equal(picker.total, 568)
  assert.equal(picker.count, 568)
  assert.equal(picker.countText, '568 talks')
  assert.deepEqual(picker.trades.slice(0, 4), ['All', 'General', 'Electrical', 'Mechanical'])
  assert.equal(picker.groups[0].category, 'General')
  assert.equal(picker.groups.reduce((sum, group) => sum + group.talks.length, 0), 568)
  const height = picker.groups[0].talks.find((row) => row.id === 'TBT-GEN-001')
  assert.deepEqual(height, {
    id: 'TBT-GEN-001',
    reference: 'TBT-GEN-001',
    title: 'Working at Height',
    detailText: 'TBT-GEN-001 · library · General',
    hasFile: false,
    purpose: toolboxTalkById({ talkId: 'TBT-GEN-001' })?.purpose,
    tradeText: 'General',
    statusText: 'Approved',
    approved: true,
    uploaded: false,
  })
  assert.ok(height?.purpose)
})

test('the picker shows the job and platform talks too, narrows by search and chip, and says when nothing matches', () => {
  const storedTalks = [
    talk({ id: 'upload-1', title: 'TBT', source: 'uploaded', fileURL: 'https://x.test/Hot_works_permit.pdf', trades: ['Welding'], isGeneral: false }),
  ]
  const platformTalks = toolboxPlatformLibraryTalks({
    toolboxTalks: [{ id: 'platform-2', title: 'Yard traffic plan', isGeneral: false, trades: ['Plant'] }, { title: 'No id' }, 'junk'],
  })
  assert.deepEqual(platformTalks.map((row) => row.id), ['platform-2'])
  const all = toolboxTalkPicker({ storedTalks, platformTalks })
  assert.equal(all.total, 570)
  assert.equal(all.trades.at(-1), 'Welding')
  const found = toolboxTalkPicker({ storedTalks, platformTalks, search: ' HOT works ', trade: 'Welding' })
  assert.equal(found.total, 570)
  assert.deepEqual(found.groups.flatMap((group) => group.talks.map((row) => [row.title, row.hasFile])), [['Hot works permit', true]])
  const none = toolboxTalkPicker({ search: 'no such talk' })
  assert.deepEqual([none.count, none.groups, none.emptyText], [0, [], 'No talks match this search.'])
})

test('P667: a row says what the iPhone’s library row draws, and keeps the fields it had', () => {
  const own = (id: string, over: Partial<ToolboxLibraryTalk>) => talk({ id, referenceCode: id, title: `Talk ${id}`, isGeneral: false, trades: ['Plant'], purpose: '  Why  ', ...over })
  const input = {
    library: [],
    storedTalks: [own('draft', { status: 'draft' }), own('upload', { source: 'uploaded' }), own('file', { fileURL: 'https://x.test/a.pdf' }), own('all', { isGeneral: true }), own('none', { trades: [], purpose: '' })],
  }
  const rows = toolboxTalkPicker(input).groups.flatMap((group) => group.talks)
  // The iPhone: `talk.purpose`, `talk.tradeLabel`, `talk.status == .approved`, `talk.isCustomUpload` (ProjectHealthSafetyView.swift, HSLibraryRow).
  const iphone = (row: ToolboxLibraryTalk) => {
    const trades = row.trades.map((trade) => trade.trim()).filter(Boolean).join(', ')
    return [row.purpose, row.isGeneral ? 'General' : trades || 'General', row.status === 'approved' ? 'Approved' : 'Draft', row.status === 'approved', row.source === 'uploaded']
  }
  for (const row of rows) {
    const whole = toolboxTalkById({ ...input, talkId: row.id })!
    assert.deepEqual([row.purpose, row.tradeText, row.statusText, row.approved, row.uploaded], iphone(whole), row.id)
    assert.deepEqual([row.reference, row.title, row.detailText, row.hasFile], [whole.referenceCode, whole.title, toolboxTalkDetailText(whole), Boolean(whole.fileURL)], row.id)
  }
  const by = (id: string) => rows.find((row) => row.id === id)!
  assert.deepEqual([by('draft').statusText, by('upload').uploaded, by('file').uploaded, by('all').tradeText, by('none').tradeText, by('none').uploaded], ['Draft', true, true, 'General', 'General', false])
  assert.equal(TOOLBOX_TALK_UPLOADED_TEXT, 'Your upload')
})

test('the whole talk is read back by id or code, in any letter case', () => {
  assert.equal(toolboxTalkById({ talkId: 'tbt-gen-001' })?.title, 'Working at Height')
  assert.equal(toolboxTalkById({ talkId: 'gone' }), null)
  assert.equal(toolboxTalkById({ talkId: '' }), null)
  assert.equal(toolboxTalksForJob().length, 568)
})

test('a platform document with no talks, or none at all, gives none', () => {
  assert.deepEqual(toolboxPlatformLibraryTalks(null), [])
  assert.deepEqual(toolboxPlatformLibraryTalks({}), [])
  assert.deepEqual(toolboxPlatformLibraryTalks({ talks: 'x' }), [])
})

test('the job’s talks may be passed as stored: an incomplete row is read, an empty one is skipped', () => {
  const incomplete = { id: 'TBT-GEN-001', title: 'Ladders' }
  for (const storedTalks of [[incomplete], [null], [undefined, 'junk', 7, {}, incomplete]]) {
    assert.equal(toolboxTalkPicker({ storedTalks }).total, 568)
    assert.equal(toolboxTalksForJob({ storedTalks, platformTalks: storedTalks }).length, 568)
  }
  const own = { referenceCode: 'SITE-1', title: ' Site induction ', trades: ['Joinery', null], keyPoints: null, updatedAt: { seconds: 1_790_000_000, nanoseconds: 0 } }
  const raw = { ref: 'YARD-1', title: 'Yard traffic plan', trades: ['Plant'] }
  const input = { storedTalks: [own, null], platformTalks: [raw] }
  const picker = toolboxTalkPicker({ ...input, search: 'site-1' })
  assert.deepEqual([picker.total, picker.groups[0].talks[0]], [
    570,
    {
      id: 'SITE-1', reference: 'SITE-1', title: 'Site induction', detailText: 'SITE-1 · library · Joinery', hasFile: false,
      purpose: '', tradeText: 'Joinery', statusText: 'Approved', approved: true, uploaded: false,
    },
  ])
  assert.equal(toolboxTalkById({ ...input, talkId: 'yard-1' })?.title, 'Yard traffic plan')
})

test('a talk already read comes out exactly as it went in', () => {
  const [read] = parseHealthSafetyDocument({
    talks: [{
      id: 'up-1', referenceCode: 'UP-1', title: 'Hot works', category: 'Welding', isGeneral: false, trades: ['Welding'], purpose: 'Permit', keyPoints: ['One'],
      source: 'uploaded', status: 'draft', version: 3, ownerOrganizationId: 'org', fileURL: 'https://x.test/a.pdf', updatedAt: { seconds: 1_790_000_000, nanoseconds: 0 },
    }],
  }).talks
  assert.equal(read.updatedAtMs, 1_790_000_000_000)
  assert.deepEqual(toolboxTalksForJob({ library: [], storedTalks: [read] }), [read])
  assert.deepEqual(toolboxTalksForJob({ library: [], platformTalks: [read] }), [read])
  assert.deepEqual(toolboxTalkById({ storedTalks: [read], talkId: 'UP-1' }), read)
})

test('the packed script holds the 568 talks itself, and gives a copy of them', () => {
  const context = createContext({})
  runInContext(readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8'), context)
  const answer = JSON.parse(
    runInContext(
      `(() => {
        const lib = ProjectPlannerCanonical
        const first = lib.toolboxTalkLibrary()
        first[0].title = 'Changed'; first[0].keyPoints.length = 0; first.length = 1
        const again = lib.toolboxTalkLibrary()
        return JSON.stringify([lib.toolboxTalkPicker().total, lib.toolboxTalksForJob().length, again.length, again[0].title, again[0].keyPoints.length > 0])
      })()`,
      context
    ) as string
  )
  assert.deepEqual(answer, [568, 568, 568, 'Working at Height', true])
})
