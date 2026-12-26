import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EXPORT_EMAIL_RATE_LIMIT,
  EXPORT_EMAIL_RATE_WINDOW_MS,
  sendExportEmailWithRetry,
} from './exportEmailSend.ts'
import { TIMESHEET_EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS as EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS, retryAfterMs } from '../canonical/timesheetExport.ts'
import { rateLimit } from '../security/rateLimit.ts'

function reply(status: number, retryAfter?: string): Response {
  return new Response(JSON.stringify({}), { status, headers: retryAfter ? { 'Retry-After': retryAfter } : {} })
}

test('review of #576: two exports of a 26-run backlog in one window fit the export email limit', () => {
  assert.ok(EXPORT_EMAIL_RATE_LIMIT >= 52)
  const key = `timesheet-export-email:test-${Math.random()}`
  for (let i = 0; i < 52; i += 1) assert.equal(rateLimit(key, EXPORT_EMAIL_RATE_LIMIT, EXPORT_EMAIL_RATE_WINDOW_MS).ok, true)
})

test('review of #576: a 429 is waited out per Retry-After and sent once more', async () => {
  const replies = [reply(429, '7'), reply(200)]
  const waits: number[] = []
  let calls = 0
  const result = await sendExportEmailWithRetry(async () => { calls += 1; return replies.shift()! }, { sleep: async (ms) => { waits.push(ms) } })
  assert.equal(result.status, 200)
  assert.equal(calls, 2)
  assert.deepEqual(waits, [7000])
})

test('review of #576: only one retry; a second 429 is returned; no Retry-After waits the default', async () => {
  let calls = 0
  const waits: number[] = []
  const result = await sendExportEmailWithRetry(async () => { calls += 1; return reply(429) }, { sleep: async (ms) => { waits.push(ms) } })
  assert.equal(result.status, 429)
  assert.equal(calls, 2)
  assert.deepEqual(waits, [EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS])
})

test('review of #576: a Retry-After over two minutes is not waited for; other answers are not retried', async () => {
  let calls = 0
  assert.equal((await sendExportEmailWithRetry(async () => { calls += 1; return reply(429, '600') }, { sleep: async () => {} })).status, 429)
  assert.equal(calls, 1)
  calls = 0
  assert.equal((await sendExportEmailWithRetry(async () => { calls += 1; return reply(500) }, { sleep: async () => {} })).status, 500)
  assert.equal(calls, 1)
  assert.equal(retryAfterMs('Thu, 01 Jan 1970 00:00:10 GMT', 0), 10_000)
  assert.equal(retryAfterMs('soon', 0), null)
})
