import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isChunkLoadError, retryScreen } from './chunkLoadError.ts'

test('detects Next/Turbopack failed-to-load-chunk errors', () => {
  assert.equal(
    isChunkLoadError(new Error('Failed to load chunk /_next/static/chunks/30kjy4zzj9grr.js from module 89014')),
    true
  )
  assert.equal(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 123 failed' }), true)
  assert.equal(isChunkLoadError(new Error('Permission denied')), false)
})

test('Retry loads the page again when a script did not arrive, and only draws the screen again otherwise', () => {
  const retried = (error: unknown) => {
    const done: string[] = []
    retryScreen(error, () => done.push('draw'), () => done.push('load'))
    return done
  }
  assert.deepEqual(retried(Object.assign(new Error('Loading chunk 123 failed.'), { name: 'ChunkLoadError' })), ['load'])
  assert.deepEqual(retried(new Error('x is undefined')), ['draw'])
  assert.match(readFileSync('app/dashboard/error.tsx', 'utf8'), /onClick=\{\(\) => retryScreen\(error, reset\)\}/)
})
