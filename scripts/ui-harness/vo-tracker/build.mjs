// VO tracker UI harness (docs/design/vo-tracker-ui/, UI only). Not run by CI.
// Builds the real VariationTrackerScreen with fixture stores and a recording stand-in for
// lib/variations/variationStorage (every write the screen asks for is recorded with its arguments), so the same
// actions can be run on the old tree and the new one and compared.
//   node build.mjs <repoRoot> <outDir>              (once for origin/main, once for this branch)
//   node scenarios.mjs <outDir> <result.json>       (same actions: reorder by ↑ ↓, mouse drag and touch drag,
//                                                    status, inline edit, add, remove, pin, reopen, lock, tracker off)
//   node compare.mjs <before.json> <after.json>     (writes, confirms and messages identical; text and controls diff)
//   node shots.mjs <outDir> <shotsDir>              (states × 1440/1024/390 × light/dark; overflow check)
// Env: HARNESS_NODE_MODULES, HARNESS_PLAYWRIGHT, HARNESS_CHROME.
import fs from 'node:fs'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname)
const shared = path.join(here, '../user-profile')
const root = path.resolve(process.argv[2])
const out = path.resolve(process.argv[3])
const nm = path.resolve(process.env.HARNESS_NODE_MODULES || path.join(root, 'node_modules'))
const { build } = await import(path.join(nm, 'esbuild/lib/main.js'))
fs.mkdirSync(out, { recursive: true })

const exts = ['.tsx', '.ts', '.js', '.mjs', '.jsx', '.json', '.css']
function resolveFile(p) {
  if (fs.existsSync(p) && fs.statSync(p).isFile()) return p
  for (const e of exts) if (fs.existsSync(p + e)) return p + e
  for (const e of exts) if (fs.existsSync(path.join(p, 'index' + e))) return path.join(p, 'index' + e)
  return null
}
const storageStub = path.join(here, 'stubs/variationStorage.ts')

const plugin = {
  name: 'harness',
  setup(b) {
    b.onResolve({ filter: /^(firebase|@firebase)(\/|$)/ }, () => ({ path: path.join(shared, 'firebase-stub.cjs') }))
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: path.join(shared, 'stubs/next-navigation.js') }))
    b.onResolve({ filter: /^next\/link$/ }, () => ({ path: path.join(shared, 'stubs/next-link.js') }))
    b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: path.join(shared, 'stubs/next-dynamic.js') }))
    b.onResolve({ filter: /^next\// }, () => ({ path: path.join(shared, 'stubs/next-generic.js') }))
    // The screen's writes go to the recording stand-in; the stand-in itself re-exports the real pure helpers.
    b.onResolve({ filter: /^@\/lib\/variations\/variationStorage$/ }, (args) =>
      args.importer === storageStub ? { path: resolveFile(path.join(root, 'lib/variations/variationStorage')) } : { path: storageStub }
    )
    // `?cost=0` only: the no-cost layout (no tracker user lacks cost access today; layout check only).
    b.onResolve({ filter: /^@\/lib\/variations\/variationAccess$/ }, (args) =>
      args.importer === path.join(here, 'stubs/variationAccess.ts')
        ? { path: resolveFile(path.join(root, 'lib/variations/variationAccess')) }
        : { path: path.join(here, 'stubs/variationAccess.ts') }
    )
    b.onResolve({ filter: /^@\// }, (args) => {
      const p = resolveFile(path.join(root, args.path.slice(2)))
      if (!p) return { errors: [{ text: 'cannot resolve ' + args.path }] }
      return { path: p }
    })
  },
}

await build({
  entryPoints: [path.join(here, 'entry.tsx')],
  bundle: true,
  outdir: out,
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  nodePaths: [nm],
  sourcemap: false,
  logLevel: 'warning',
  plugins: [plugin],
  define: {
    'process.env.NODE_ENV': '"development"',
    'process.env.NEXT_PUBLIC_FIREBASE_API_KEY': '"harness-api-key-0000"',
    'process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID': '"demo"',
  },
  inject: [path.join(shared, 'process-shim.js')],
  loader: { '.woff2': 'file', '.png': 'file', '.svg': 'file' },
})

if (!fs.existsSync(path.join(out, 'entry.css'))) fs.writeFileSync(path.join(out, 'entry.css'), '')
const { createRequire } = await import('node:module')
const requireNm = createRequire(path.join(nm, 'noop.js'))
const postcss = requireNm('postcss')
const tailwindPostcss = requireNm('@tailwindcss/postcss')
const globalsPath = path.join(root, 'app/globals.css')
const compiled = await postcss([tailwindPostcss({ base: root })]).process(fs.readFileSync(globalsPath, 'utf8'), { from: globalsPath })
fs.writeFileSync(path.join(out, 'tw.css'), compiled.css)
fs.copyFileSync(path.join(root, 'app/brand-shell.css'), path.join(out, 'brand-shell.css'))
fs.writeFileSync(
  path.join(out, 'index.html'),
  `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="tw.css"><link rel="stylesheet" href="brand-shell.css"><link rel="stylesheet" href="entry.css">
<style>body{margin:0;font-family:Inter,system-ui,sans-serif;background:var(--bg)}</style></head>
<body><div id="root"></div><script type="module" src="entry.js"></script></body></html>`
)
console.log('built', out)
