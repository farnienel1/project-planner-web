// node number.mjs <outDir> <shotsDir>
// Rulebook 1.107.0 "Change number" checks on a built tree (this branch only; origin/main has no such action), with
// `?removed=1` (a removed never-sent VO-011 and a removed sent VO-012):
//   - offered on open rows only, where a drag is (not on pinned rows, a locked order or a filtered list);
//   - the dialog opens with the field pre-filled and focused; Esc closes it and focus returns to the button;
//   - a refusal is shown inline with the rulebook's words (taken, format) and nothing is written;
//   - a reuse asks the rulebook's question with "Use it again" / Cancel; Cancel goes back to the field;
//   - "Use it again" writes once (confirmedReuse), closes the dialog, shows the drag save's banner, and the row reads
//     the new number with "was VO-003"; 1.108.0: it moves to its number's place, with no pending renumber.
// At 1440 and 390 in light and dark, with screenshots of the dialog, a refusal, the question and the saved row.
// Exits 1 on a failure.
import fs from 'node:fs'
import path from 'node:path'
import { serve, launch, open } from './serve.mjs'

const dir = path.resolve(process.argv[2])
const shots = path.resolve(process.argv[3])
fs.mkdirSync(shots, { recursive: true })
const server = await serve(dir)
const browser = await launch()
const row = (id) => `tr[data-vo-id="${id}"]`
const button = (vo) => `button[aria-label="Change number of ${vo}"]`
const dialog = '[role=dialog][aria-modal=true]'
const failures = []
const check = (label, ok, detail = '') => {
  if (!ok) failures.push(`${label}${detail ? ` — ${detail}` : ''}`)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail && !ok ? ` — ${detail}` : ''}`)
}
const calls = (p, name) => p.evaluate((n) => window.__CALLS__.filter((c) => c.name === n), name)

async function shot(p, name, selector) {
  if (selector) await p.locator(selector).first().evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const box = selector ? await p.locator(selector).first().boundingBox() : null
  const vp = p.viewportSize()
  if (box) {
    const y = Math.max(0, box.y - 60)
    await p.screenshot({ path: path.join(shots, name), clip: { x: 0, y, width: vp.width, height: Math.min(vp.height - y, box.height + 120) } })
  } else {
    await p.screenshot({ path: path.join(shots, name) })
  }
}

async function save(p, typed) {
  await p.fill(`${dialog} input`, typed)
  await p.click(`${dialog} button[type=submit]`)
  await p.waitForTimeout(150)
}

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark']) {
    const tag = `${width} ${theme}`
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: true })
    const p = await context.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await open(p, server.url, `state=tracker&removed=1&theme=${theme}`)

    // Where it is offered.
    check(`${tag}: offered on open rows`, (await p.locator(button('VO-003')).count()) === 1 && (await p.locator(button('VO-004')).count()) === 1)
    check(`${tag}: not on pinned rows (VO-001 submitted, VO-005 closed)`, (await p.locator(button('VO-001')).count()) === 0 && (await p.locator(button('VO-005')).count()) === 0)
    check(`${tag}: removed variations are not shown`, (await p.locator(row('v11')).count()) === 0)

    // Open: pre-filled and focused; the tracker behind is inert.
    await p.locator(row('v3')).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await p.click(button('VO-003'))
    await p.waitForSelector(dialog)
    check(`${tag}: the field is pre-filled with VO-003`, (await p.inputValue(`${dialog} input`)) === 'VO-003')
    check(`${tag}: the field has the focus`, await p.evaluate((sel) => document.activeElement === document.querySelector(`${sel} input`), dialog))
    check(`${tag}: the tracker is inert while the dialog is open`, await p.locator('[role=region][aria-label="VO tracker"]').evaluate((el) => el.hasAttribute('inert')))
    check(`${tag}: the dialog is named by its title`, (await p.locator(dialog).getAttribute('aria-labelledby')) !== null && (await p.locator(`${dialog} h2`).textContent()) === 'Change number')
    await p.waitForTimeout(150)
    await p.screenshot({ path: path.join(shots, `num-open-${width}-${theme}.png`) })

    // Esc closes it; focus returns to the button.
    await p.keyboard.press('Escape')
    await p.waitForTimeout(150)
    check(`${tag}: Esc closes the dialog`, (await p.locator(dialog).count()) === 0)
    check(`${tag}: focus returns to Change number`, await p.evaluate((sel) => document.activeElement === document.querySelector(sel), button('VO-003')))

    // Refusals, inline, nothing written.
    await p.click(button('VO-003'))
    await p.waitForSelector(dialog)
    await save(p, '2')
    check(`${tag}: taken`, (await p.locator(`${dialog} [role=alert]`).textContent()).includes('VO-002 is already used on this job. Pick another number.'))
    await save(p, 'AB-4')
    check(`${tag}: format`, (await p.locator(`${dialog} [role=alert]`).textContent()).includes('Enter the number like VO-004 (or just 4).'))
    await save(p, '1')
    // 1.109.0: a number a live Submitted variation holds now is taken (it used to read "retired").
    check(`${tag}: taken (submitted)`, (await p.locator(`${dialog} [role=alert]`).textContent()).includes('VO-001 is already used on this job.'))
    await p.screenshot({ path: path.join(shots, `num-refused-${width}-${theme}.png`) })
    check(`${tag}: a refusal writes nothing`, (await calls(p, 'changeVariationNumber')).length === 0)

    // 1.109.0 (owner 7 Dec): a removed variation's number that was sent to the client asks the sent question.
    await save(p, '12')
    const sentQuestion = (await p.locator(`${dialog} .vt-dlg-confirm p`).textContent()) || ''
    check(`${tag}: the sent question is the rulebook's`, sentQuestion === 'VO-012 was on a variation sent to the client that has since been removed. The client may already have a VO-012. Use VO-012 again for this variation?', sentQuestion)
    await p.click(`${dialog} .vt-dlg-confirm button:has-text("Cancel")`)
    await p.waitForTimeout(100)
    check(`${tag}: nothing written after Cancel`, (await calls(p, 'changeVariationNumber')).length === 0)

    // Reuse: the question, Cancel back to the field, then Use it again.
    await save(p, 'vo 11')
    const question = (await p.locator(`${dialog} .vt-dlg-confirm p`).textContent()) || ''
    check(`${tag}: the reuse question is the rulebook's`, question === 'VO-011 belonged to a removed variation that was never sent to the client. Use VO-011 again for this variation?', question)
    check(`${tag}: the question offers Use it again`, (await p.locator(`${dialog} button:has-text("Use it again")`).count()) === 1)
    check(`${tag}: nothing written before the answer`, (await calls(p, 'changeVariationNumber')).length === 0)
    await p.screenshot({ path: path.join(shots, `num-confirm-${width}-${theme}.png`) })
    await p.click(`${dialog} .vt-dlg-confirm button:has-text("Cancel")`)
    await p.waitForTimeout(100)
    check(`${tag}: Cancel goes back to the field`, (await p.locator(dialog).count()) === 1 && (await p.locator(`${dialog} .vt-dlg-confirm`).count()) === 0)
    await save(p, 'vo 11')
    await p.click(`${dialog} button:has-text("Use it again")`)
    await p.waitForTimeout(400)
    const written = await calls(p, 'changeVariationNumber')
    check(`${tag}: one write, with the answer`, written.length === 1 && written[0].args[0].confirmedReuse === true && written[0].args[0].typed === 'vo 11' && written[0].args[0].variationId === 'v3', JSON.stringify(written.map((c) => c.args[0])))
    check(`${tag}: removed rows are passed to the rule (screenRows)`, written[0]?.args[0].screenRows.includes('v11'))
    check(`${tag}: the dialog closes`, (await p.locator(dialog).count()) === 0)
    const banner = (await p.locator('[role=status].vt-banner-green').textContent()) || ''
    check(`${tag}: the drag save's banner`, banner.includes('Saved: VO-003 → VO-011.'), banner)
    const cell = (await p.locator(`${row('v3')} td.vt-c-vo`).textContent()) || ''
    check(`${tag}: the row shows the new number and "was VO-003"`, cell.includes('VO-011') && cell.includes('was VO-003'), cell)
    const writes = await p.evaluate(() => window.__WRITES__)
    // 1.108.0: with `sequence` (10: after VO-010, where VO-011 belongs).
    check(`${tag}: the rulebook's write set (number, place, history, stamps)`, writes?.[0]?.variation?.voNumber === 'VO-011' && writes[0].variation.sequence === 10 && writes[0].variation.numberHistory.at(-1).from === 'VO-003' && writes[0].variation.updatedFrom === 'web', JSON.stringify(writes))
    check(`${tag}: focus returns to Change number`, await p.evaluate((sel) => document.activeElement === document.querySelector(sel), button('VO-011')))
    // 1.108.0: the write moves the row to its new number's place, so nothing shows as a pending renumber.
    check(`${tag}: the write carries an integer sequence`, Number.isInteger(writes?.[0]?.variation?.sequence), JSON.stringify(writes?.[0]?.variation))
    check(`${tag}: no pending renumber after the change`, (await p.locator('.vt-vonew').count()) === 0)
    const ids = await p.locator('tr[data-vo-id]').evaluateAll((els) => els.map((el) => el.getAttribute('data-vo-id')))
    check(`${tag}: the row sits in number order (after VO-010)`, ids.indexOf('v3') === ids.indexOf('v10') + 1, ids.join(','))
    await shot(p, `num-saved-${width}-${theme}.png`, row('v3'))
    check(`${tag}: no page errors`, errors.length === 0, errors.join(' | '))
    await context.close()
  }
}

// Not offered on a locked order or a filtered list.
for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: true })
  const p = await context.newPage()
  await open(p, server.url, 'state=locked')
  check(`${width}: locked order: not offered`, (await p.locator('button[aria-label^="Change number of"]').count()) === 0)
  await open(p, server.url, 'state=tracker')
  await p.click('[role=tab]:has-text("Open")')
  await p.waitForTimeout(100)
  check(`${width}: filtered list: not offered`, (await p.locator('button[aria-label^="Change number of"]').count()) === 0)
  await p.click('[role=tab]:has-text("All")')
  await p.waitForTimeout(100)
  check(`${width}: All again: offered`, (await p.locator('button[aria-label^="Change number of"]').count()) > 0)
  await context.close()
}

await browser.close()
server.close()
console.log(failures.length ? `${failures.length} failure(s)` : 'all checks passed')
process.exit(failures.length ? 1 : 0)
