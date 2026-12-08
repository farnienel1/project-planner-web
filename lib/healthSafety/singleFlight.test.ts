import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyedSingleFlight } from './singleFlight.ts'

test('a double click on Add recipients runs the save (and its notices) once', async () => {
  const run = keyedSingleFlight()
  let runs = 0
  let release: () => void = () => {}
  const task = () =>
    new Promise<void>((resolve) => {
      runs += 1
      release = resolve
    })
  const first = run('issue-1', task)
  const second = run('issue-1', task)
  assert.equal(first, second)
  release()
  await Promise.all([first, second])
  assert.equal(runs, 1)
  // Once it has finished, a later add runs again; another issue is never blocked.
  await Promise.all([run('issue-1', async () => void (runs += 1)), run('issue-2', async () => void (runs += 1))])
  assert.equal(runs, 3)
})

test('a failed save frees the key', async () => {
  const run = keyedSingleFlight()
  await assert.rejects(run('k', async () => { throw new Error('offline') }))
  let ran = false
  await run('k', async () => { ran = true })
  assert.equal(ran, true)
})
