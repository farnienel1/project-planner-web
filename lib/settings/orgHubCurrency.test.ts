/** Organisation settings shows the company's own currency beside its country, as Company details and every amount do. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { resolveOrganizationCurrency } from '../canonical/index.ts'

test('Currency & region shows the currency of the company', () => {
  const hub = readFileSync(new URL('../../components/settings/panels/OrganisationHubPanel.tsx', import.meta.url), 'utf8')
  const row = hub.slice(hub.indexOf('label="Currency & region"')).split('/>')[0]
  assert.match(row, /resolveOrganizationCurrency\(data\)/)
  assert.doesNotMatch(hub, /GBP/)
  assert.equal(resolveOrganizationCurrency({ countryCode: 'IE' }), 'EUR')
  assert.equal(resolveOrganizationCurrency({ countryCode: 'IE', settings: { currencyCode: 'USD' } }), 'USD')
})
