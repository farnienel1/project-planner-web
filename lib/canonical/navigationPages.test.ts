/** Rulebook 1.119.0 §35 (P17): `navigationPages` gives the owner-approved pages for every sample. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { NAVIGATION_PAGE_KEYS, canOpenNavigationPage, navigationPages, type NavigationPageKey } from './navigationPages.ts'

type Sample = { name: string; user: unknown; options?: { profileLoading?: boolean }; expected: NavigationPageKey[] }
const samples: Sample[] = JSON.parse(readFileSync(new URL('./navigation-pages-samples.json', import.meta.url), 'utf8'))

for (const sample of samples) {
  test(`1.119.0 §35 navigationPages: ${sample.name}`, () => {
    assert.deepEqual(navigationPages(sample.user, sample.options), sample.expected)
    for (const page of NAVIGATION_PAGE_KEYS) {
      assert.equal(canOpenNavigationPage(sample.user, page, sample.options), sample.expected.includes(page), page)
    }
  })
}

test('1.119.0 §35: everyone keeps Home, Projects, Small Works, Annual Leave and Settings, whoever they are', () => {
  for (const sample of samples) {
    for (const page of ['home', 'projects', 'smallWorks', 'annualLeave', 'settings'] as const) {
      assert.ok(navigationPages(sample.user, sample.options).includes(page), `${sample.name}: ${page}`)
    }
  }
})

test('1.119.0 §35: odd input never throws and reads as "not known yet"', () => {
  for (const user of [undefined, 0, 'admin', [], true]) {
    assert.deepEqual(navigationPages(user), ['home', 'projects', 'smallWorks', 'annualLeave', 'settings', 'help'])
  }
})
