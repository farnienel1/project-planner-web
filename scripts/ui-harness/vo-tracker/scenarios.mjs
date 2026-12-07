// node scenarios.mjs <outDir> <result.json>
// Runs the same actions on a built tree at 1440px and 390px and records, per action: every write the screen asked
// for (with its arguments), every confirm (wording, accepted or not), the banner text, the controls (role, name,
// title, placeholder, disabled, checked / selected, href, data-vo-id) and the visible words.
import fs from 'node:fs'
import path from 'node:path'
import { serve, launch, open } from './serve.mjs'

const dir = path.resolve(process.argv[2])
const outFile = path.resolve(process.argv[3])
const server = await serve(dir)
const browser = await launch()

const WIDTHS = [1440, 390]
const GLYPHS = new Set(['📌', '⋮⋮', '↑', '↓', '·'])

async function snapshot(page) {
  return page.evaluate((glyphs) => {
    const root = document.querySelector('[role=region][aria-label="VO tracker"]') || document.getElementById('root')
    // Words from the DOM's text nodes in order (independent of CSS, so a header hidden by the card layout still counts).
    const texts = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) texts.push(walker.currentNode.data)
    const words = texts.join(' ').split(/\s+/).filter((w) => w && !glyphs.includes(w))
    // Shown on screen (innerText): kept for the report, not compared (the card layout hides the header row by design).
    const visible = (root.innerText || '').split(/\s+/).filter((w) => w && !glyphs.includes(w)).length
    const controls = [...root.querySelectorAll('a,button,input,textarea,[role],tr[data-vo-id],[title],[aria-label]')].map((el) => {
      const name = el.getAttribute('aria-label') || (el.matches('a,button') ? el.textContent.trim() : '')
      return [
        // A banner is a <div role="status"> now (was <p role="status"> for ok / warn): the role is what counts.
        el.getAttribute('role') === 'status' ? '' : el.tagName.toLowerCase(),
        el.getAttribute('role') || '',
        name,
        el.getAttribute('title') || '',
        el.getAttribute('placeholder') || '',
        el.getAttribute('href') || '',
        el.getAttribute('data-vo-id') || '',
        el.getAttribute('type') || '',
        el.hasAttribute('disabled') ? 'disabled' : '',
        el.getAttribute('aria-checked') || '',
        el.getAttribute('aria-selected') || '',
        el.getAttribute('tabindex') || '',
        el.getAttribute('draggable') || '',
        el.matches('input[type=checkbox]') ? String(el.checked) : '',
        el.matches('textarea,input:not([type=checkbox])') ? el.value : '',
      ].join('|')
    })
    const status = [...root.querySelectorAll('[role=status]')].map((el) => {
      const parts = []
      const w2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      while (w2.nextNode()) parts.push(w2.currentNode.data)
      return parts.join(' ').split(/\s+/).filter((w) => w && !glyphs.includes(w)).join(' ')
    })
    return { words, controls, status, visible }
  }, [...GLYPHS])
}

async function touchDrag(page, cdp, from, to, holdMs = 0) {
  const a = await page.locator(from).first().boundingBox()
  const b = typeof to === 'string' ? await page.locator(to).first().boundingBox() : null
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 }
  const end = b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : to
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
  for (let i = 1; i <= 12; i++) {
    const p = { x: start.x + ((end.x - start.x) * i) / 12, y: start.y + ((end.y - start.y) * i) / 12 }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] })
    await page.waitForTimeout(25)
  }
  if (holdMs) await page.waitForTimeout(holdMs)
  const mid = await snapshot(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  return mid
}

const rowSel = (id) => `tr[data-vo-id="${id}"]`
const grip = (id) => `${rowSel(id)} td:first-child span[aria-hidden]`
const scenarios = {
  load: async () => {},
  up: async (p) => p.click('button[aria-label="Move VO-003 up"]'),
  down: async (p) => p.click('button[aria-label="Move VO-002 down"]'),
  upFirstDisabled: async (p) => p.click('button[aria-label="Move VO-002 up"]', { force: true, trial: false }).catch(() => {}),
  // Mouse: the browser's own drag and drop on the row (VO-004 onto VO-003, both on screen so nothing scrolls mid-drag).
  mouseDrag: async (p) => {
    await p.locator(rowSel('v3')).evaluate((el) => el.scrollIntoView({ block: 'start' }))
    const from = await p.locator(rowSel('v4')).boundingBox()
    const to = await p.locator(rowSel('v3')).boundingBox()
    await p.mouse.move(from.x + 20, from.y + 20)
    await p.mouse.down()
    for (let i = 1; i <= 10; i++) await p.mouse.move(from.x + 20, from.y + 20 + ((to.y + 20 - from.y - 20) * i) / 10)
    await p.mouse.up()
  },
  // Touch: drag VO-004 by its handle onto VO-003 (both on screen first); `during` is the screen mid-drag (renumber preview).
  touchDrag: async (p, cdp, out) => {
    await p.locator(rowSel('v3')).evaluate((el) => el.scrollIntoView({ block: 'start' }))
    // The finger stops just inside VO-003's bottom edge: once VO-004 takes VO-003's place the finger is over VO-004
    // itself in both layouts, so the same gesture means the same drop whatever the row heights.
    const g = await p.locator(grip('v4')).boundingBox()
    const t = await p.locator(rowSel('v3')).boundingBox()
    out.during = await touchDrag(p, cdp, grip('v4'), { x: g.x + g.width / 2, y: t.y + t.height - 10 })
  },
  edgeScroll: async (p, cdp, out) => {
    const region = '[role=region][aria-label="VO tracker"]'
    await p.locator(rowSel('v3')).evaluate((el) => el.scrollIntoView({ block: 'start' }))
    const before = await p.locator(region).evaluate((el) => el.scrollTop)
    const vh = p.viewportSize().height
    await touchDrag(p, cdp, grip('v3'), { x: 30, y: vh - 4 }, 900)
    const after = await p.locator(region).evaluate((el) => el.scrollTop)
    out.edgeScrolled = after > before
    out.calls = (await p.evaluate(() => window.__CALLS__)).map((c) => c.name) // the row under the finger depends on layout
  },
  statusSubmitAccept: async (p) => p.click('[role=radiogroup][aria-label="Status of VO-003"] [role=radio]:has-text("Submitted")'),
  statusSubmitDismiss: async (p, _c, _o, dialogs) => {
    dialogs.mode = 'dismiss'
    await p.click('[role=radiogroup][aria-label="Status of VO-003"] [role=radio]:has-text("Submitted")')
  },
  statusClose: async (p) => p.click('[role=radiogroup][aria-label="Status of VO-004"] [role=radio]:has-text("Closed")'),
  statusKeys: async (p) => {
    await p.focus('[role=radiogroup][aria-label="Status of VO-003"] [role=radio][aria-checked=true]')
    await p.keyboard.press('ArrowRight')
    await p.keyboard.press('ArrowRight')
    await p.keyboard.press('Space')
  },
  editHeading: async (p) => {
    await p.click('textarea[aria-label="Heading of VO-003"]')
    await p.keyboard.press('ControlOrMeta+a')
    await p.keyboard.type('New heading')
    await p.keyboard.press('Enter')
  },
  editDescription: async (p) => {
    await p.fill('textarea[aria-label="Description of VO-004"]', 'Line one\nLine two ')
    await p.click('h1')
  },
  escapeReverts: async (p) => {
    await p.click('textarea[aria-label="Heading of VO-003"]')
    await p.keyboard.type(' extra')
    await p.keyboard.press('Escape')
    await p.click('h1')
  },
  add: async (p) => {
    await p.fill('input[aria-label="Heading of the new variation"]', 'Added from the tracker')
    await p.click('button[type=submit]')
  },
  removeAccept: async (p) => p.click(`${rowSel('v4')} button:has-text("Remove")`),
  removeDismiss: async (p, _c, _o, dialogs) => {
    dialogs.mode = 'dismiss'
    await p.click(`${rowSel('v4')} button:has-text("Remove")`)
  },
  pinCellPointer: async (p) => {
    const box = await p.locator(`${rowSel('v1')} td:first-child`).boundingBox()
    await p.mouse.move(box.x + 4, box.y + 4)
    await p.mouse.down()
    await p.mouse.up()
  },
  pinButtonThenReopen: async (p) => {
    await p.click('button[aria-label="VO-001 is locked"]')
    await p.waitForTimeout(100)
    await p.locator('[role=status] button').nth(0).click() // Reopen (no Reload here), then OK
  },
  pinThenOk: async (p) => {
    await p.click('button[aria-label="VO-005 is locked"]')
    await p.waitForTimeout(100)
    await p.click('[role=status] button:has-text("OK")')
  },
  lockOrder: async (p) => p.locator('label', { hasText: 'Lock order' }).locator('input').click(),
  trackerOff: async (p) => p.locator('label', { hasText: 'Tracker on' }).locator('input').click(),
  trackerOffThenOn: async (p) => {
    await p.locator('label', { hasText: 'Tracker on' }).locator('input').click()
    await p.waitForTimeout(200)
    await p.locator('label', { hasText: 'Tracker on' }).locator('input').click()
  },
  warnBanner: async (p) => {
    await p.evaluate(() => (window.__FAIL__ = 'updateVariation'))
    await p.click('textarea[aria-label="Heading of VO-003"]')
    await p.keyboard.type('!')
    await p.keyboard.press('Enter')
  },
  filterOpen: async (p) => p.click('[role=tab]:has-text("Open")'),
  filterClosedThenAll: async (p) => {
    await p.click('[role=tab]:has-text("Closed")')
    await p.click('[role=tab]:has-text("All")')
  },
}
const STATES = { lockedState: 'state=locked', offState: 'state=off', emptyState: 'state=empty', noAccess: 'state=noaccess' }

const result = {}
for (const width of WIDTHS) {
  for (const [name, run] of [...Object.entries(scenarios), ...Object.keys(STATES).map((k) => [k, async () => {}])]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const dialogs = { mode: 'accept', seen: [] }
    page.on('dialog', async (d) => {
      dialogs.seen.push({ type: d.type(), message: d.message(), answer: dialogs.mode })
      if (dialogs.mode === 'accept') await d.accept()
      else await d.dismiss()
    })
    await open(page, server.url, STATES[name] || 'state=tracker')
    const cdp = await context.newCDPSession(page)
    const out = {}
    await run(page, cdp, out, dialogs)
    await page.waitForTimeout(400)
    const calls = out.calls || (await page.evaluate(() => window.__CALLS__))
    result[`${width}:${name}`] = { calls, dialogs: dialogs.seen, ...out, after: await snapshot(page), errors }
    await context.close()
  }
}
fs.writeFileSync(outFile, JSON.stringify(result, null, 1))
await browser.close()
server.close()
console.log('wrote', outFile, Object.keys(result).length, 'runs')
