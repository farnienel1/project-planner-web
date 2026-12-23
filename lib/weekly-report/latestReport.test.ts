/**
 * Pressing Generate, then changing the period before the answer arrives: the late answer (or error) belongs to the old
 * period and must never open or stop the new one.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { createReportRequests, runReportRequest } from './latestReport'

type Answer = { message: string | null; period: string }

function screen() {
  const seen: string[] = []
  const requests = createReportRequests()
  const generate = (load: () => Promise<Answer>) =>
    runReportRequest(requests, load, {
      ready: (answer) => seen.push(`open ${answer.period}`),
      stopped: (message) => seen.push(`stop ${message}`),
      failed: () => seen.push('failed'),
      settled: () => seen.push('settled'),
    })
  return { seen, requests, generate }
}

function later<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

test('an answer for the period still chosen opens the report, stops it or says it failed', async () => {
  const { seen, generate } = screen()
  await generate(async () => ({ message: null, period: '16-22 Nov' }))
  await generate(async () => ({ message: 'Could not load Jo', period: '16-22 Nov' }))
  await generate(async () => {
    throw new Error('x')
  })
  assert.deepEqual(seen, ['open 16-22 Nov', 'settled', 'stop Could not load Jo', 'settled', 'failed', 'settled'])
})

test('16-22 Nov answered after "Last Week" was clicked: ignored, whether it is an answer, a stop or an error', async () => {
  for (const finish of [
    (late: ReturnType<typeof later<Answer>>) => late.resolve({ message: null, period: '16-22 Nov' }),
    (late: ReturnType<typeof later<Answer>>) => late.resolve({ message: 'Could not load Jo', period: '16-22 Nov' }),
    (late: ReturnType<typeof later<Answer>>) => late.reject(new Error('offline')),
  ]) {
    const { seen, requests, generate } = screen()
    const late = later<Answer>()
    const first = generate(() => late.promise)
    requests.cancel()
    finish(late)
    await first
    assert.deepEqual(seen, [])
  }
})

test('the new period generated before the old answer arrives: only the new one is shown, and it alone ends the wait', async () => {
  const { seen, requests, generate } = screen()
  const old = later<Answer>()
  const next = later<Answer>()
  const first = generate(() => old.promise)
  requests.cancel()
  const second = generate(() => next.promise)
  old.resolve({ message: null, period: '16-22 Nov' })
  await first
  assert.deepEqual(seen, [], 'still waiting for the new period')
  next.resolve({ message: null, period: '9-15 Nov' })
  await second
  assert.deepEqual(seen, ['open 9-15 Nov', 'settled'])
})

test('other work on the open report (un-approving a clash) knows when its period has changed', () => {
  const { requests } = screen()
  const still = requests.watch()
  assert.equal(still(), true)
  requests.cancel()
  assert.equal(still(), false)
})
