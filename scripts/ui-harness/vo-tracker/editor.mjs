// node editor.mjs <outDir> <shotsDir>
// Owner 7 Dec checks on a built tree (this branch only; origin/main has none of these):
//   - the Materials column (one line per material, "+N more", "No materials") and the "Extra costs" labels;
//   - "Edit items" opens the Variations page's editor over the tracker: drag, ↑ ↓ and Reopen are off while it is
//     open (the overlay is inert), Esc closes it and focus returns to the button, the overlay keeps its scroll;
//   - saving an item from the editor writes `updateVariation` once with the new line, closes the editor and the row
//     refreshes from the live listener;
//   - the editor is not the table's scroll parent (the touch drag's edge scroll still uses the overlay).
// At 1440 / 1024 / 390 in light and dark; screenshots of the editor open over the tracker. Exits 1 on a failure.
import fs from 'node:fs'
import path from 'node:path'
import { serve, launch, open } from './serve.mjs'

const dir = path.resolve(process.argv[2])
const shots = path.resolve(process.argv[3])
fs.mkdirSync(shots, { recursive: true })
const server = await serve(dir)
const browser = await launch()
const region = '[role=region][aria-label="VO tracker"]'
const row = (id) => `tr[data-vo-id="${id}"]`
const failures = []
const check = (label, ok, detail = '') => {
  if (!ok) failures.push(`${label}${detail ? ` — ${detail}` : ''}`)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail && !ok ? ` — ${detail}` : ''}`)
}

for (const width of [1440, 1024, 390]) {
  for (const theme of ['light', 'dark']) {
    const tag = `${width} ${theme}`
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: true })
    const p = await context.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('dialog', (d) => d.accept())
    await open(p, server.url, `state=tracker&theme=${theme}`)

    // Labels and the Materials column.
    const text = await p.locator(region).evaluate((el) => el.textContent)
    check(`${tag}: band tile and header read "Extra costs", no "Total cost"`, text.includes('Extra costs') && !text.includes('Total cost'))
    const labels = await p.locator(`${row('v3')} td[data-label]`).evaluateAll((els) => els.map((el) => el.getAttribute('data-label')))
    // Owner 7 Dec: "Move the materials column inbetween hours and extra costs" — in the DOM and on screen (table, the
    // one-row card grid and the stacked cards at 600px and below): each cell is right of or below the one before.
    check(`${tag}: card labels`, JSON.stringify(labels) === JSON.stringify(['Hours', 'Materials', 'Extra costs']), JSON.stringify(labels))
    const boxes = await p.locator(`${row('v3')} td[data-label]`).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
    const onScreen = boxes.every((r, i) => i === 0 || r.left >= boxes[i - 1].right - 1 || r.top >= boxes[i - 1].bottom - 1)
    check(`${tag}: Hours · Materials · Extra costs in that order on screen`, onScreen, JSON.stringify(boxes.map((r) => [Math.round(r.left), Math.round(r.top)])))
    const v1 = await p.locator(`${row('v1')} .vt-c-m`).evaluate((el) => ({ items: [...el.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()), more: el.querySelector('.vt-mat-more')?.textContent }))
    check(`${tag}: VO-001 shows 4 materials then "+3 more"`, v1.items.length === 4 && v1.more === '+3 more', JSON.stringify(v1))
    check(`${tag}: name and stored quantity`, v1.items[0] === 'Copper cable 2.5mm twin and earth 100m' && v1.items[3] === 'Fire sealant 2box', JSON.stringify(v1.items))
    const v4 = await p.locator(`${row('v4')} .vt-c-m li`).count()
    check(`${tag}: five materials are shown whole`, v4 === 5, String(v4))
    const none = await p.locator(`${row('v8')} .vt-c-m`).innerText()
    check(`${tag}: "No materials" when empty`, none.trim().replace(/^MATERIALS\s*/i, '') === 'No materials', none)
    const chips = await p.locator(`${row('v1')} .vt-chip`).allInnerTexts()
    check(`${tag}: item chips kept`, chips.includes('7 materials'), JSON.stringify(chips))
    if (width > 1100) {
      const th = await p.locator('.vt-table th').evaluateAll((els) => els.map((el) => ({ t: el.textContent, h: el.getBoundingClientRect().height, sw: el.scrollWidth, cw: el.clientWidth })))
      const cost = th.find((h) => h.t === 'Extra costs')
      check(`${tag}: "Extra costs" header on one line, inside its column`, cost && cost.h === th[1].h && cost.sw <= cost.cw, JSON.stringify(cost))
    }

    // Open the editor from VO-003 with the overlay scrolled.
    await p.locator(row('v6')).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const scrollBefore = await p.locator(region).evaluate((el) => el.scrollTop)
    const edit = p.locator(`${row('v6')} button:has-text("Edit items")`)
    await edit.click()
    const dialog = p.locator('[role=dialog][aria-label="Edit variation"]')
    await dialog.waitFor()
    const state = await p.evaluate((sel) => {
      const overlay = document.querySelector(sel)
      const dlg = document.querySelector('[role=dialog][aria-label="Edit variation"]')
      return {
        inert: overlay.inert,
        z: [getComputedStyle(overlay).zIndex, getComputedStyle(dlg).zIndex],
        inside: overlay.contains(dlg),
        focusInDialog: dlg.contains(document.activeElement),
        draggable: [...document.querySelectorAll('tr[data-vo-id]')].filter((tr) => tr.getAttribute('draggable') === 'true').length,
        upEnabled: [...document.querySelectorAll('button[aria-label^="Move "]')].filter((b) => !b.disabled).length,
        title: dlg.textContent.includes('Edit VO-006'),
      }
    }, region)
    check(`${tag}: editor open over the tracker (z ${state.z.join(' < ')}, not inside the overlay)`, Number(state.z[1]) > Number(state.z[0]) && !state.inside && state.title, JSON.stringify(state))
    check(`${tag}: drag and ↑ ↓ off while open, overlay inert, focus in the sheet`, state.inert && state.draggable === 0 && state.upEnabled === 0 && state.focusInDialog, JSON.stringify(state))
    const writes0 = () => p.evaluate(() => window.__CALLS__.filter((c) => !c.name.startsWith('load')).length)
    const writesBefore = await writes0()
    await p.screenshot({ path: path.join(shots, `editor-open-${width}-${theme}.png`) })

    // Esc closes it; focus returns to Edit items; the overlay keeps its scroll.
    await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await p.waitForTimeout(100)
    const after = await p.evaluate((sel) => ({ scroll: document.querySelector(sel).scrollTop, inert: document.querySelector(sel).inert, focus: document.activeElement?.textContent?.trim(), row: document.activeElement?.closest('tr')?.getAttribute('data-vo-id') }), region)
    check(`${tag}: Esc closes, focus back on VO-006 Edit items, scroll kept`, !after.inert && after.focus === 'Edit items' && after.row === 'v6' && Math.abs(after.scroll - scrollBefore) < 1, JSON.stringify({ ...after, scrollBefore }))
    const draggableAgain = await p.locator('tr[data-vo-id][draggable=true]').count()
    check(`${tag}: drag back on after closing`, draggableAgain > 0, String(draggableAgain))

    // Keyboard: Enter on the focused button opens it again; Cancel closes it with no write.
    await p.keyboard.press('Enter')
    await dialog.waitFor()
    await dialog.locator('button:has-text("Cancel")').first().click()
    await dialog.waitFor({ state: 'detached' })
    check(`${tag}: Esc and Cancel write nothing`, writesBefore === 0 && (await writes0()) === 0)

    // Save an item: add "Plasterboard 12.5mm" × 8 to VO-006, Save; one updateVariation, the editor closes, the row updates.
    await edit.click()
    await dialog.waitFor()
    await dialog.locator('input[aria-label="Material name"]').fill('Plasterboard 12.5mm')
    await dialog.locator('input[aria-label="Quantity or length"]').fill('8')
    await dialog.locator('button:has-text("Add material")').click()
    if (width === 1440) await p.screenshot({ path: path.join(shots, `editor-item-added-${width}-${theme}.png`) })
    await dialog.locator('button:has-text("Save")').first().click()
    await dialog.waitFor({ state: 'detached' })
    await p.waitForTimeout(300)
    const writes = await p.evaluate(() => window.__CALLS__.filter((c) => !c.name.startsWith('load')))
    const upd = writes.filter((c) => c.name === 'updateVariation')
    const mats = upd[0]?.args?.[0]?.variation?.materials || []
    check(`${tag}: one updateVariation with the new material line`, upd.length === 1 && writes.length === 1 && mats.some((m) => m.name === 'Plasterboard 12.5mm' && m.quantity === '8' && m.quantityValue === 8 && m.unit === 'no'), JSON.stringify(writes.map((c) => c.name)))
    check(`${tag}: base is the row the editor opened with`, upd[0]?.args?.[0]?.base?.id === 'v6' && upd[0]?.args?.[0]?.base?.materials?.length === 0, JSON.stringify(upd[0]?.args?.[0]?.base?.materials))
    const v6 = await p.locator(`${row('v6')} .vt-c-m li`).allInnerTexts()
    const banner = await p.locator(`${region} [role=status]`).allInnerTexts()
    check(`${tag}: row refreshed from the listener; "VO-006 updated" banner`, v6.map((t) => t.replace(/\s+/g, ' ').trim()).includes('Plasterboard 12.5mm 8') && banner.some((b) => b.includes('VO-006 updated')), JSON.stringify({ v6, banner }))
    const focusRow = await p.evaluate(() => document.activeElement?.closest('tr')?.getAttribute('data-vo-id'))
    check(`${tag}: focus back on Edit items after Save`, focusRow === 'v6', String(focusRow))
    if (width === 1440 || width === 390) await p.screenshot({ path: path.join(shots, `editor-saved-${width}-${theme}.png`) })

    // The table's scroll parent is still the overlay (the edge scroll of a touch drag).
    const parent = await p.evaluate(() => {
      let node = document.querySelector('.vt-table')?.parentElement
      while (node) {
        const o = getComputedStyle(node).overflowY
        if ((o === 'auto' || o === 'scroll') && node.scrollHeight > node.clientHeight) return node.getAttribute('aria-label') || node.className
        node = node.parentElement
      }
      return 'page'
    })
    check(`${tag}: the table's scroll parent is the tracker overlay`, parent === 'VO tracker', parent)
    check(`${tag}: no page errors`, errors.length === 0, errors.join(' | '))
    await context.close()
  }
}
await browser.close()
server.close()
console.log(failures.length ? `${failures.length} failure(s)` : 'all editor / materials checks passed')
process.exit(failures.length ? 1 : 0)
