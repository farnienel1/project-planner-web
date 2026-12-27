/**
 * A button that shows only a sign (✕, ‹, +) says nothing to a screen reader, or "multiplication sign". Every such button
 * in the website carries a name (`aria-label`).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const files = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    return entry.isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : []
  })

/** Where the opening tag that starts at `from` ends: a ">" outside quotes and braces. */
function tagEnd(source: string, from: number): number {
  let depth = 0
  let quote = ''
  for (let i = from; i < source.length; i += 1) {
    const c = source[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{') depth += 1
    else if (c === '}') depth -= 1
    else if (c === '>' && depth === 0) return i
  }
  return source.length
}

function namelessSymbolButtons(source: string): number[] {
  const lines: number[] = []
  for (const match of source.matchAll(/<(button|Button)\b/g)) {
    const end = tagEnd(source, match.index + match[0].length)
    const head = source.slice(match.index, end + 1)
    if (head.endsWith('/>') || head.includes('aria-label')) continue
    const shown = source.slice(end + 1, source.indexOf(`</${match[1]}>`, end)).replace(/<[^>]*>/g, '').trim()
    if (shown && /^[\s✕×✖✓‹›←→+\-−⚙…⋯]+$/.test(shown)) lines.push(source.slice(0, match.index).split('\n').length)
  }
  return lines
}

test('a button that shows only a sign has a name', () => {
  const nameless = ['components', 'app'].flatMap(files).flatMap((path) => namelessSymbolButtons(readFileSync(path, 'utf8')).map((line) => `${path}:${line}`))
  assert.deepEqual(nameless, [])
})

test('the check itself finds one', () => {
  assert.deepEqual(namelessSymbolButtons('<div>\n<button onClick={() => (a > b ? go() : stay())}>\n ✕\n</button></div>'), [2])
  assert.deepEqual(namelessSymbolButtons('<button aria-label="Close" onClick={close}>✕</button>'), [])
  assert.deepEqual(namelessSymbolButtons('<button onClick={close}>Close</button>'), [])
})
