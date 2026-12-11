// node check.mjs <beforeOut> <afterOut> <shotsDir> [--shots-only]
// 1. Per variant: the visible text, every control (tag, text, href, aria-label, aria-pressed, select options) and the
//    result of clicking every control (handler names and links recorded) must be identical before and after.
// 2. After only: no sideways page scroll and nothing past the screen at 1440/1280/1024/820/390, light and dark;
//    screenshots at 1440/1024/390 light and dark, plus a keyboard-focus shot.
const { chromium } = await import(process.env.HARNESS_PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs')
const CHROME = process.env.HARNESS_CHROME || '/opt/pw-browsers/chromium'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

function serve(dir) {
  const s = http.createServer((req, res) => {
    const p = path.join(dir, req.url.split('?')[0].replace(/^\/$/, '/index.html'))
    if (!fs.existsSync(p)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : 'text/html' }).end(fs.readFileSync(p))
  })
  return new Promise((r) => s.listen(0, () => r(s)))
}
const [beforeDir, afterDir, shots] = process.argv.slice(2).map((p) => path.resolve(p))
fs.mkdirSync(shots, { recursive: true })
const [sb, sa] = await Promise.all([serve(beforeDir), serve(afterDir)])
const browser = await chromium.launch({ args: ['--no-sandbox'] })
const variants = ['admin', 'busy', 'manager', 'managernone', 'operative', 'opmode', 'states', 'empty']

async function open(port, q, width = 1280, theme = 'light') {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.dismiss())
  await page.goto(`http://localhost:${port}/?${q}&theme=${theme}`)
  await page.waitForTimeout(500)
  return { page, errors }
}
const CTRL = '#harness-page a, #harness-page button, #harness-page select, #harness-page input'
async function inventory(page) {
  return page.evaluate((CTRL) => {
    const texts = []
    const walker = document.createTreeWalker(document.getElementById('harness-page'), NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const n = walker.currentNode
      const t = n.textContent.replace(/\s+/g, ' ').trim()
      const el = n.parentElement
      if (!t || !el || el.closest('option')) continue
      // Decorative, aria-hidden additions allowed by the spec (initials circles) are not page text.
      if (el.closest('[aria-hidden="true"]')) continue
      const st = getComputedStyle(el)
      if (st.display === 'none' || st.visibility === 'hidden') continue
      texts.push(t)
    }
    const aria = [...document.querySelectorAll('#harness-page [aria-label], #harness-page [role]')].map(
      (e) => `${e.getAttribute('role') || ''}|${e.getAttribute('aria-label') || ''}|${e.getAttribute('aria-hidden') || ''}`
    )
    const controls = [...document.querySelectorAll(CTRL)].map((e) => {
      const tag = e.tagName.toLowerCase()
      const a = `aria-label=${e.getAttribute('aria-label')} aria-pressed=${e.getAttribute('aria-pressed')}`
      if (tag === 'select') return `select[${[...e.options].map((o) => o.value + '=' + o.text).join('|')}] ${a}`
      if (tag === 'input') return `input ${e.type} ${a}`
      if (tag === 'a') return `a href=${e.getAttribute('href')} "${e.textContent.replace(/\s+/g, ' ').trim()}" ${a}`
      return `button "${e.textContent.replace(/\s+/g, ' ').trim()}" type=${e.type} disabled=${e.disabled} ${a}`
    })
    return { texts, aria, controls }
  }, CTRL)
}
async function clicks(port, q) {
  // Click every control once, in order, on a fresh page each time; record what each click did.
  const { page } = await open(port, q)
  const n = await page.locator(CTRL).count()
  await page.close()
  const out = []
  for (let i = 0; i < n; i++) {
    const { page: p } = await open(port, q)
    const el = p.locator(CTRL).nth(i)
    const tag = await el.evaluate((e) => e.tagName.toLowerCase())
    if (tag === 'select') {
      const values = await el.evaluate((e) => [...e.options].map((o) => o.value))
      for (const value of values) {
        await el.selectOption(value)
        const rows = await p.evaluate(() =>
          [...document.querySelectorAll('#harness-page table tbody tr td:first-child')]
            .map((td) => {
              const c = td.cloneNode(true)
              c.querySelectorAll('[aria-hidden="true"]').forEach((x) => x.remove())
              return c.textContent.trim()
            })
            .join(',')
        )
        out.push(`select#${i}=${value}: ${rows}`)
      }
    } else {
      await el.click({ force: true })
      await p.waitForTimeout(80)
      const rec = await p.evaluate(() => ({ c: window.__CLICKS__ || [], n: (window.__NAV__ || []).map((x) => x.op + ':' + x.href) }))
      out.push(`#${i} ${tag}: ${rec.c.join(',')} ${rec.n.join(',')}`)
    }
    await p.close()
  }
  return out
}
let fail = 0
const diff = (name, b, a) => {
  const sb2 = JSON.stringify(b), sa2 = JSON.stringify(a)
  if (sb2 === sa2) return
  fail++
  console.log(`DIFF ${name}`)
  console.log('  only before:', b.filter((x) => !a.includes(x)).slice(0, 12))
  console.log('  only after: ', a.filter((x) => !b.includes(x)).slice(0, 12))
  if (b.length === a.length) console.log('  (same items, different order)')
}
if (!process.argv.includes('--shots-only')) {
  for (const v of variants) {
    const q = `variant=${v}`
    const B = await open(sb.address().port, q)
    const A = await open(sa.address().port, q)
    const ib = await inventory(B.page), ia = await inventory(A.page)
    // Text: the same strings, the same number of times. Order is reported, not failed: the spec moves Labour
    // Summary's three figures below the ring (spec §3), the only reorder allowed.
    diff(`${v} text`, [...ib.texts].sort(), [...ia.texts].sort())
    if (JSON.stringify(ib.texts) !== JSON.stringify(ia.texts)) {
      const moved = ib.texts.filter((t, i) => ia.texts[i] !== t)
      console.log(`  ${v}: text order changed for ${moved.length} strings, first: ${JSON.stringify(moved.slice(0, 8))}`)
    }
    diff(`${v} aria`, [...ib.aria].sort(), [...ia.aria].sort())
    diff(`${v} controls`, ib.controls, ia.controls)
    if (B.errors.length || A.errors.length) { fail++; console.log(`ERRORS ${v}`, B.errors, A.errors) }
    await B.page.close(); await A.page.close()
    diff(`${v} clicks`, await clicks(sb.address().port, q), await clicks(sa.address().port, q))
    console.log(`checked ${v}: ${ib.texts.length} texts, ${ib.controls.length} controls`)
  }
}
let over = 0
for (const theme of ['light', 'dark']) {
  for (const v of variants) {
    for (const width of [1440, 1280, 1024, 820, 390]) {
      const { page, errors } = await open(sa.address().port, `variant=${v}`, width, theme)
      const problems = await page.evaluate(() => {
        const out = []
        const de = document.documentElement
        if (de.scrollWidth > de.clientWidth) out.push(`page scrolls sideways: ${de.scrollWidth} > ${de.clientWidth}`)
        const vw = de.clientWidth
        for (const e of document.querySelectorAll('#harness-page *')) {
          const st = getComputedStyle(e)
          if (st.display === 'none' || st.visibility === 'hidden') continue
          const r = e.getBoundingClientRect()
          if (r.width <= 1 || r.height <= 1) continue
          if (e.closest('.dash-tw')) continue // the table scrolls inside its own box by design
          if (r.right > vw + 0.5) out.push(`past screen (${Math.round(r.right)} > ${vw}): ${e.tagName} ${e.className}`)
          if (e.matches('.dash-qa a span, .dash-btn, .dash-stat .l') && e.scrollWidth > e.clientWidth + 1) out.push(`cut off: ${e.textContent.trim()}`)
        }
        return [...new Set(out)].slice(0, 6)
      })
      if (problems.length || errors.length) { over++; console.log(`OVERFLOW ${v} ${width} ${theme}`, problems, errors) }
      if ([1440, 1024, 390].includes(width)) await page.screenshot({ path: path.join(shots, `${v}-${width}-${theme}.png`), fullPage: true })
      await page.close()
    }
  }
}
// Keyboard focus: tab to the fifth stop on the busy admin page.
for (const theme of ['light', 'dark']) {
  const { page } = await open(sa.address().port, 'variant=busy', 1440, theme)
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab')
  await page.screenshot({ path: path.join(shots, `focus-${theme}.png`) })
  await page.close()
}
console.log(`\n${fail} behaviour differences; ${over} overflow problems`)
await browser.close(); sb.close(); sa.close()
process.exit(fail || over ? 1 : 0)
