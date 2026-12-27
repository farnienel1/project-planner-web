import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('a slow save of a client, sub contractor or wholesaler never pulls the person back from another page', () => {
  for (const [path, steps] of [
    ['components/clients/ClientsScreen.tsx', 2],
    ['components/subcontractors/SubcontractorsScreen.tsx', 2],
    ['components/wholesalers/WholesalersScreen.tsx', 2],
  ] as const) {
    const source = readFileSync(path, 'utf8')
    assert.match(source, /const pageOpen = usePageOpen\(\)/, path)
    // Every step to a page that follows an awaited save asks first.
    const after = [...source.matchAll(/await (?:create|save|delete)(?:Client|Subcontractor|Wholesaler)\([^]*?(if \(pageOpen\.current\) )?router\.push\(/g)]
    assert.equal(after.length, steps, path)
    for (const step of after) assert.ok(step[1], `${path}: ${step[0].slice(0, 60)}`)
  }
})

test('the words that a client was added are still shown before the page changes', () => {
  const source = readFileSync('components/clients/ClientsScreen.tsx', 'utf8')
  assert.match(source, /setCreatedAlert\(`Client '\$\{created\.name\}' has been created successfully!`\)\s+if \(pageOpen\.current\) router\.push/)
})
