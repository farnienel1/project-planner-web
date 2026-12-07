// Shared by scenarios.mjs and shots.mjs: a static server for a built harness and a Chrome launcher.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

export async function serve(dir) {
  const server = http.createServer((req, res) => {
    const p = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'))
    if (!fs.existsSync(p)) return res.writeHead(404).end()
    const type = p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : 'text/html'
    res.writeHead(200, { 'content-type': type }).end(fs.readFileSync(p))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }
}

export async function launch() {
  const nm = process.env.HARNESS_NODE_MODULES || path.resolve('node_modules')
  const { chromium } = await import(process.env.HARNESS_PLAYWRIGHT || path.join(nm, 'playwright/index.mjs'))
  const executablePath = process.env.HARNESS_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return chromium.launch({ executablePath, args: ['--no-sandbox'] })
}

/** Opens a state and waits for the rows (or the empty / no-access state). */
export async function open(page, base, query) {
  await page.goto(`${base}?${query}`)
  await page.waitForFunction(() => window.__READY__ === true)
  await page.waitForSelector('tr[data-vo-id], td[colspan], h3', { timeout: 10000 })
  await page.waitForTimeout(150)
}
