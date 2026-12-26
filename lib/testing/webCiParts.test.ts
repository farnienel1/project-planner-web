import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

/**
 * Web CI runs `build-and-test` as two parts at the same time plus a final check. These tests hold the split honest:
 * every step is still there once, `npm test` runs whole, the final check is red unless every part is green, and a new
 * test file cannot sit outside `npm test` unnoticed.
 */
const root = process.cwd()
const workflow = readFileSync(path.join(root, '.github/workflows/web-ci.yml'), 'utf8')
const testScript: string = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.test

/** One job's text: from its `  name:` line to the next job (comment lines between jobs are left out of what is asserted). */
function job(name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`)
  assert.ok(start >= 0, `web-ci.yml has the job ${name}`)
  const rest = workflow.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/)
  return (next < 0 ? rest : rest.slice(0, next + 1)).replace(/^\s*#.*\n/gm, '')
}

const PARTS = ['typecheck-and-tests', 'lint-and-build']
/** Everything the one `build-and-test` job ran before the split. */
const COMMANDS = [
  'npx tsc --noEmit',
  'npm run lint',
  'npm run check:calculators',
  'npm run check:api-bodies',
  'npm run check:rules-budget',
  'npm test',
  'npm run build',
]

test('web CI: every build-and-test step runs exactly once across the parts, and nothing lets a step or part off', () => {
  const runs = PARTS.flatMap((part) => [...job(part).matchAll(/run: (.+)$/gm)].map((m) => m[1].trim()))
  for (const command of COMMANDS) assert.equal(runs.filter((run) => run === command).length, 1, command)
  for (const part of PARTS) {
    assert.doesNotMatch(job(part), /^\s*(- )?if:|continue-on-error|strategy:/m, `${part} has no condition or allowed failure`)
    assert.match(job(part), /^ {6}TZ: UTC$/m)
  }
})

test('web CI: the final check keeps the name build-and-test, always runs and needs every part', () => {
  const final = job('build-and-test')
  assert.match(final, /^ {4}if: always\(\)$/m)
  assert.equal(final.match(/^ {4}needs: \[(.+)\]$/m)?.[1], PARTS.join(', '))
  assert.doesNotMatch(final, /continue-on-error|^ {4}name:/m)
  for (const part of PARTS) assert.ok(final.includes(`\${{ needs.${part}.result }}`), `${part}'s result is read`)
})

test('web CI: the final check passes only when every part is exactly success', () => {
  const script = job('build-and-test')
    .split('run: |\n')[1]
    .replace(/^ {10}/gm, '')
  const status = (tests: string, build: string) =>
    spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, TYPECHECK_AND_TESTS: tests, LINT_AND_BUILD: build } }).status
  const results = ['success', 'failure', 'cancelled', 'skipped', '']
  for (const tests of results) {
    for (const build of results) {
      assert.equal(status(tests, build), tests === 'success' && build === 'success' ? 0 : 1, `"${tests}" + "${build}"`)
    }
  }
})

test('web CI: the Firestore and the Storage rules suites both run on every change', () => {
  const scripts: Record<string, string> = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts
  for (const [name, command] of [['rules-tests', 'test:rules'], ['storage-rules-tests', 'test:rules:storage']]) {
    assert.ok(scripts[command], `package.json has ${command}`)
    assert.match(job(name), new RegExp(`run: npm run ${command}$`, 'm'))
    assert.doesNotMatch(job(name), /^\s*(- )?if:|continue-on-error/m, `${name} has no condition or allowed failure`)
  }
})

/** The file patterns `npm test` names, from package.json itself. */
const patterns = testScript.split(/\s+/).filter((word) => /\.test\.(ts|mjs|js)$/.test(word))

/** Expanded the way npm expands them (sh), so `**` is one folder deep here as it is there. */
function expand(cwd: string): Set<string> {
  const out = execFileSync('sh', ['-c', `for f in ${patterns.join(' ')}; do [ -e "$f" ] && echo "$f"; done; true`], { cwd, encoding: 'utf8' })
  return new Set(out.split('\n').filter(Boolean))
}

function testFiles(cwd: string, dir: string): string[] {
  return readdirSync(path.join(cwd, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : testFiles(cwd, file)
    return /\.test\.(ts|mjs|js)$/.test(entry.name) ? [file] : []
  })
}

test('npm test runs every test file under lib, scripts and functions', () => {
  const run = expand(root)
  // The two *.emulator.test.js files need a Firestore emulator and are run by hand (docs in each file).
  const missed = ['lib', 'scripts', 'functions']
    .flatMap((dir) => testFiles(root, dir))
    .filter((file) => !run.has(file) && !/\.emulator\.test\.js$/.test(file))
  assert.deepEqual(missed, [], 'add these to the "test" script in package.json')
  assert.ok(run.size > 400)
})

test('a new test file in any lib folder is picked up by itself; one nested deeper is reported, not lost', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'web-ci-parts-'))
  try {
    mkdirSync(path.join(dir, 'lib/brandNew/deeper'), { recursive: true })
    writeFileSync(path.join(dir, 'lib/brandNew/first.test.ts'), '')
    writeFileSync(path.join(dir, 'lib/brandNew/deeper/second.test.ts'), '')
    const run = expand(dir)
    assert.deepEqual([...run], ['lib/brandNew/first.test.ts'])
    assert.deepEqual(testFiles(dir, 'lib').filter((file) => !run.has(file)), ['lib/brandNew/deeper/second.test.ts'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
