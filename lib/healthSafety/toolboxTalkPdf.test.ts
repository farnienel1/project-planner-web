import { inflateSync } from 'node:zlib'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import type { HSToolboxTalk } from '../../types/index.ts'
import { buildToolboxTalkPdf, isCustomUploadedTalk, toolboxTalkPdfFilename } from './toolboxTalkPdf.ts'

function pdfPlainText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes)
  const chunks: Buffer[] = [raw]
  const stream = Buffer.from('stream\n')
  const end = Buffer.from('\nendstream')
  let offset = 0
  while (offset < raw.length) {
    const start = raw.indexOf(stream, offset)
    if (start < 0) break
    const dataStart = start + stream.length
    const stop = raw.indexOf(end, dataStart)
    if (stop < 0) break
    try {
      chunks.push(inflateSync(raw.subarray(dataStart, stop)))
    } catch {
      // Leave non-flate streams as raw bytes.
    }
    offset = stop + end.length
  }
  const inflated = Buffer.concat(chunks).toString('latin1')
  return inflated.replace(/<([0-9A-Fa-f]+)>/g, (_match, hex: string) => {
    let text = ''
    for (let index = 0; index < hex.length; index += 2) {
      text += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16))
    }
    return text
  })
}

function talk(partial: Partial<HSToolboxTalk> = {}): HSToolboxTalk {
  return {
    id: 'TBT-GEN-001',
    referenceCode: 'TBT-GEN-001',
    title: 'Working at Height',
    category: 'General',
    isGeneral: true,
    trades: [],
    purpose: 'Falls from height are the single biggest cause of fatal injury.',
    keyPoints: ['Use edge protection.', 'Do not overreach.'],
    source: 'library',
    status: 'approved',
    version: 1,
    updatedAt: new Date('2026-01-01'),
    ...partial,
  }
}

test('toolbox talk download is a PDF named like the iOS share sheet', async () => {
  const bytes = await buildToolboxTalkPdf({
    talk: talk(),
    projectLabel: 'Library talk',
    signatures: [
      {
        id: 'sig-1',
        issueId: 'issue-1',
        userId: 'user-1',
        status: 'signed',
        readConfirmed: true,
        signedAt: new Date('2026-09-23T08:35:00Z'),
        signatureImageBase64:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      },
    ],
    users: [
      {
        id: 'user-1',
        firstName: 'Alex',
        surname: 'Mason',
        email: 'alex@example.com',
        tradeTypePreset: 'Scaffolder',
      } as never,
    ],
  })
  assert.equal(Buffer.from(bytes.subarray(0, 5)).toString(), '%PDF-')
  const raw = pdfPlainText(bytes)
  assert.match(raw, /Working at Height/)
  assert.match(raw, /KEY CONTROL POINTS/)
  assert.match(raw, /ATTENDEE SIGN-OFF/)
  assert.match(raw, /Library talk/)
  assert.match(raw, /Alex Mason/)
  const doc = await PDFDocument.load(bytes)
  assert.equal(doc.getTitle(), 'Working at Height')
  assert.equal(doc.getPageCount(), 1)
  const stamp = new Date('2026-09-23T08:35:00Z').getTime()
  assert.equal(toolboxTalkPdfFilename(talk(), stamp), `ToolboxTalk-Working_at_Height-${Math.floor(stamp / 1000)}.pdf`)
})

test('an uploaded site audit file is the talk document', () => {
  assert.equal(
    isCustomUploadedTalk({
      source: 'uploaded',
      fileURL: 'https://storage.example/siteAudits/audit.pdf',
    }),
    true
  )
  assert.equal(
    isCustomUploadedTalk({
      source: 'library',
      fileURL: 'https://storage.example/siteAudits/audit.pdf',
    }),
    false
  )
  assert.equal(isCustomUploadedTalk({ source: 'uploaded', fileURL: '  ' }), false)
})

test('a long talk paginates instead of clipping the sign-off table', async () => {
  const bytes = await buildToolboxTalkPdf({
    talk: talk({
      keyPoints: Array.from({ length: 40 }, (_, index) => `Control point ${index + 1} stays on the page with the rest of the briefing.`),
    }),
  })
  const doc = await PDFDocument.load(bytes)
  assert.ok(doc.getPageCount() > 1)
})

test('a signature picture that cannot be read leaves a line to sign on, never a grey box', async () => {
  const page = async (signatureImageBase64?: string) =>
    pdfPlainText(await buildToolboxTalkPdf({
      talk: talk(),
      signatures: [{ id: 's1', issueId: 'i1', userId: 'u1', status: 'signed', signedAt: new Date('2026-03-02T09:00:00Z'), signatureImageBase64 }],
    })).match(/q[\s\S]*S of|BT[\s\S]*ET/g)?.join('') ?? ''
  const none = await page()
  assert.ok(none.includes('1 of 1 operatives signed.'))
  // Not a picture; and one that starts as a PNG and is cut off.
  const cut = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 2, 8, 0, 0, 0, 130, 8, 6, 0, 0, 0])])
  for (const broken of [Buffer.from('not a picture').toString('base64'), cut.toString('base64')]) assert.equal(await page(broken), none)
})

test('a signature picture in a document of its own is loaded before the page is made (rulebook 1.198.0)', async () => {
  const ink = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const id = 'healthSafety_projects_JOB1_signature_i1__u1_1000'
  const at = new Date('2026-03-02T09:00:00Z')
  const signed = (more: object) => ({ id: 's1', issueId: 'i1', userId: 'u1', status: 'signed', readConfirmed: true, signedAt: at, ...more })
  const page = async (signatures: ReturnType<typeof signed>[], readPicture: (path: string) => Promise<string | null>) =>
    pdfPlainText(await buildToolboxTalkPdf({ talk: talk(), signatures, readPicture })).match(/q[\s\S]*S of|BT[\s\S]*ET/g)?.join('') ?? ''
  const never = async (): Promise<string | null> => assert.fail('nothing to load')
  const here = await page([signed({ signatureImageBase64: ink })], never)
  const without = await page([signed({})], never)
  assert.notEqual(here, without)

  const asked: string[] = []
  const elsewhere = [signed({ signatureImageId: id })]
  assert.equal(await page(elsewhere, async (path) => (asked.push(path), ink)), here)
  // One picture for two rows of one signing is read once.
  await page([...elsewhere, { ...signed({ signatureImageId: id }), id: 's2', userId: 'old' }], async (path) => (asked.push(path), ink))
  assert.deepEqual(asked, [`settings/${id}`, `settings/${id}`])
  // Not there: signed without a picture. Not readable: no page, never one that looks as if nobody signed.
  assert.equal(await page(elsewhere, async () => null), without)
  await assert.rejects(page(elsewhere, async () => { throw new Error('offline') }), /offline/)
})
