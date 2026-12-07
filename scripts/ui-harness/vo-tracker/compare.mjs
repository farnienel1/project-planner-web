// node compare.mjs <before.json> <after.json> [--writes-only]
// Writes, confirms, banners, controls and visible words must be identical for every action at every width.
// `--writes-only` compares the writes, confirms, edge scroll and page errors only: for a change that adds words or
// columns on purpose (owner 7 Dec: Materials column, "Extra costs", Edit items as a button), where the same actions
// must still write the same things. Exits 1 on any difference and prints it.
import fs from 'node:fs'
const writesOnly = process.argv.includes('--writes-only')
const [a, b] = process.argv.slice(2).filter((arg) => !arg.startsWith('--')).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
let failed = 0
const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
for (const key of keys) {
  // Edge scroll: the row under the finger after the page has scrolled depends on the row heights (the layout), so only
  // "it scrolled" and "a reorder was saved" are compared there, not which order.
  const fields = key.endsWith(':edgeScroll') || writesOnly ? ['calls', 'dialogs', 'edgeScrolled', 'errors'] : ['calls', 'dialogs', 'edgeScrolled', 'errors', 'after', 'during']
  for (const field of fields) {
    const strip = (v) => (v && typeof v === 'object' && 'visible' in v ? { ...v, visible: undefined } : v)
    const x = JSON.stringify(strip(a[key]?.[field]) ?? null)
    const y = JSON.stringify(strip(b[key]?.[field]) ?? null)
    if (x !== y) {
      failed++
      console.log(`DIFF ${key} ${field}`)
      if (field === 'after' || field === 'during') {
        for (const part of ['words', 'controls', 'status']) {
          const p = a[key]?.[field]?.[part] || []
          const q = b[key]?.[field]?.[part] || []
          if (JSON.stringify(p) === JSON.stringify(q)) continue
          console.log(`  ${part}: only before:`, p.filter((v) => !q.includes(v)).slice(0, 12))
          console.log(`  ${part}: only after: `, q.filter((v) => !p.includes(v)).slice(0, 12))
          if (p.length === q.length) {
            const i = p.findIndex((v, n) => v !== q[n])
            if (i >= 0) console.log(`  ${part}: first order difference at ${i}:`, p[i], '≠', q[i])
          }
        }
      } else {
        console.log('  before:', x.slice(0, 600))
        console.log('  after: ', y.slice(0, 600))
      }
    }
  }
}
const writes = keys.reduce((n, k) => n + (a[k]?.calls?.length || 0), 0)
console.log(`${keys.length} runs compared, ${writes} recorded writes on the old tree, ${failed} difference(s)`)
process.exit(failed ? 1 : 0)
