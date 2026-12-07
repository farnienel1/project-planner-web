// node shots.mjs <outDir> <shotsDir>
// Screenshots of every state at 1440 / 1024 / 390 in light and dark, two keyboard-focus shots, and an overflow check
// of every state at 1440 / 1280 / 1024 / 820 / 390 in light and dark (no sideways scroll of the page or the overlay;
// below 1100px the table card does not scroll either). Prints the overflow table; exits 1 on any overflow.
import fs from 'node:fs'
import path from 'node:path'
import { serve, launch, open } from './serve.mjs'

const dir = path.resolve(process.argv[2])
const shots = path.resolve(process.argv[3])
fs.mkdirSync(shots, { recursive: true })
const server = await serve(dir)
const browser = await launch()
const region = '[role=region][aria-label="VO tracker"]'

async function hold(page, cdp) {
  // A touch drag held mid-gesture: VO-004 over VO-003 (dragging tint, other rows 0.92, the renumber preview).
  await page.locator('tr[data-vo-id="v3"]').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const g = await page.locator('tr[data-vo-id="v4"] td:first-child span[aria-hidden]').boundingBox()
  const t = await page.locator('tr[data-vo-id="v3"]').boundingBox()
  const start = { x: g.x + g.width / 2, y: g.y + g.height / 2 }
  const end = { x: start.x, y: t.y + t.height - 10 }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x, y: start.y + ((end.y - start.y) * i) / 10 }] })
    await page.waitForTimeout(25)
  }
}
const STATES = {
  tracker: { q: 'state=tracker' },
  drag: { q: 'state=tracker', run: hold, viewportOnly: true },
  'msg-ok': { q: 'state=tracker', run: async (p) => { await p.fill('textarea[aria-label="Heading of VO-003"]', 'TEST (edited)'); await p.click('h1') } },
  'msg-warn': { q: 'state=tracker', run: async (p) => { await p.evaluate(() => (window.__FAIL__ = 'updateVariation')); await p.fill('textarea[aria-label="Heading of VO-003"]', 'TEST!'); await p.click('h1') } },
  'msg-locked': { q: 'state=tracker', run: async (p) => p.click('button[aria-label="VO-001 is locked"]') },
  locked: { q: 'state=locked' },
  filtered: { q: 'state=tracker', run: async (p) => p.click('[role=tab]:has-text("Open")') },
  nocost: { q: 'state=tracker&cost=0' },
  off: { q: 'state=off' },
  empty: { q: 'state=empty' },
  noaccess: { q: 'state=noaccess' },
}

async function page(width, theme, key, height = 900) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true })
  const p = await context.newPage()
  p.on('pageerror', (e) => console.log('pageerror', key, e.message))
  await open(p, server.url, `${STATES[key].q}&theme=${theme}`)
  return { context, p, cdp: await context.newCDPSession(p) }
}

// Screenshots
for (const width of [1440, 1024, 390]) {
  for (const theme of ['light', 'dark']) {
    for (const key of Object.keys(STATES)) {
      let { context, p, cdp } = await page(width, theme, key)
      if (!STATES[key].viewportOnly) {
        // The overlay scrolls on its own, so the viewport is made as tall as its content for a whole-page shot.
        const h = await p.evaluate((sel) => (document.querySelector(sel) || document.body).scrollHeight, region)
        await p.setViewportSize({ width, height: Math.min(Math.max(h, 600), 7000) })
      }
      if (STATES[key].run) await STATES[key].run(p, cdp)
      await p.waitForTimeout(450)
      await p.screenshot({ path: path.join(shots, `${key}-${width}-${theme}.png`) })
      await context.close()
    }
  }
}
// Keyboard focus: Tab from the start to the back link, and on to a status option.
for (const theme of ['light', 'dark']) {
  const { context, p } = await page(1440, theme, 'tracker')
  await p.keyboard.press('Tab')
  await p.screenshot({ path: path.join(shots, `focus-back-link-1440-${theme}.png`), clip: { x: 0, y: 0, width: 1440, height: 320 } })
  await p.focus('[role=radiogroup][aria-label="Status of VO-003"] [role=radio][aria-checked=true]')
  await p.keyboard.press('ArrowRight')
  const box = await p.locator('tr[data-vo-id="v3"]').boundingBox()
  await p.screenshot({ path: path.join(shots, `focus-status-1440-${theme}.png`), clip: { x: 0, y: Math.max(0, box.y - 40), width: 1440, height: box.height + 80 } })
  await p.focus('textarea[aria-label="Heading of VO-003"]')
  await p.screenshot({ path: path.join(shots, `focus-heading-1440-${theme}.png`), clip: { x: 0, y: Math.max(0, box.y - 40), width: 1440, height: box.height + 80 } })
  await context.close()
}

// Overflow
const rows = []
let bad = 0
for (const width of [1440, 1280, 1024, 820, 390]) {
  for (const theme of ['light', 'dark']) {
    for (const key of Object.keys(STATES)) {
      const { context, p, cdp } = await page(width, theme, key)
      if (STATES[key].run) await STATES[key].run(p, cdp)
      await p.waitForTimeout(300)
      const r = await p.evaluate((sel) => {
        const doc = document.documentElement
        const overlay = document.querySelector(sel)
        const card = document.querySelector('.vt-tcard')
        const limit = (overlay || doc).getBoundingClientRect().right
        const out = []
        for (const el of (overlay || document.getElementById('root')).querySelectorAll('*')) {
          if (card && card.contains(el) && window.innerWidth > 1100) continue // the card scrolls sideways above 1100px
          const b = el.getBoundingClientRect()
          if (b.width && b.right > limit + 0.5) out.push(`${el.tagName.toLowerCase()}.${el.className?.baseVal ?? el.className}`.slice(0, 60))
        }
        return {
          page: doc.scrollWidth > window.innerWidth,
          overlay: overlay ? overlay.scrollWidth > overlay.clientWidth : false,
          cardScrolls: card ? card.scrollWidth > card.clientWidth : false,
          outside: out.slice(0, 5),
        }
      }, region)
      const fail = r.page || r.overlay || r.outside.length > 0 || (width <= 1100 && r.cardScrolls)
      if (fail) bad++
      rows.push(`${String(width).padEnd(5)} ${theme.padEnd(5)} ${key.padEnd(10)} page:${r.page} overlay:${r.overlay} cardScrolls:${r.cardScrolls} ${r.outside.join(' ')}${fail ? '  <-- FAIL' : ''}`)
      await context.close()
    }
  }
}
fs.writeFileSync(path.join(shots, 'overflow.txt'), rows.join('\n') + '\n')
console.log(rows.join('\n'))
console.log(bad ? `${bad} overflow failure(s)` : 'no overflow')
await browser.close()
server.close()
process.exit(bad ? 1 : 0)
