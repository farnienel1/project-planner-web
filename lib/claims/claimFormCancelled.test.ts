/**
 * Cancel on an expense or price work form while its photos go up: the form closed, and the item was saved behind it.
 * Typed again, it was there twice; and the first save closed the second form with what was in it.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import type { PayeClaimEvidence } from '@/lib/canonical'
import { resolveEvidenceSlots, type EvidenceSlot } from '@/components/claims/ClaimEvidencePicker'

const file = (name: string): PayeClaimEvidence => ({ path: `claims/${name}`, name, kind: 'photo', contentType: 'image/jpeg', auditId: null })

function form(names: string[]) {
  const state = { cancelled: false, sent: [] as string[], uploaded: [] as PayeClaimEvidence[] }
  const slots: EvidenceSlot[] = names.map((name) => ({
    key: name, label: name, kind: 'photo', saved: null,
    upload: async () => {
      state.sent.push(name)
      return file(name)
    },
  }))
  return { state, slots, resolve: () => resolveEvidenceSlots(slots, state.uploaded, () => state.cancelled) }
}

test('Cancel while the files go up: nothing goes on to be saved, no further file is sent, and the one that was is known', async () => {
  const { state, slots, resolve } = form(['a.jpg', 'b.jpg'])
  slots[0].upload = async () => {
    state.sent.push('a.jpg')
    state.cancelled = true
    return file('a.jpg')
  }
  await assert.rejects(resolve())
  assert.deepEqual(state.sent, ['a.jpg'])
  assert.deepEqual(state.uploaded, [file('a.jpg')], 'the caller discards it')
})

test('without Cancel every file is on the item, in order', async () => {
  const { resolve } = form(['a.jpg', 'b.jpg'])
  assert.deepEqual(await resolve(), [file('a.jpg'), file('b.jpg')])
})

test('both forms say so when Cancel is pressed', () => {
  const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  assert.match(source('components/overtime/PayeClaimsScreen.tsx'), /cancelled\.current = true\s+props\.onClose\(\)/)
  assert.match(source('components/overtime/PayeClaimsScreen.tsx'), /if \(!cancelled\.current\) props\.onClose\(\)/)
  assert.match(source('components/timesheets/TimesheetPeriodPage.tsx'), /cancelled\.current = true\s+onCancel\(\)/)
})
