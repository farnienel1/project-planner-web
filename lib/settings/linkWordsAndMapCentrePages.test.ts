/** P110 and P111 (e): the settings pages show the rulebook's line for a share link and store its map centre. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('the pages show the rulebook\'s texts and centre, with no copy of their own', () => {
  const links = readFileSync(new URL('../../components/settings/panels/InsuranceAccreditationsPanel.tsx', import.meta.url), 'utf8')
  assert.match(links, /orgComplianceShareLinkRowText\(link, timeZone\)/)
  assert.doesNotMatch(links, /Intl\.DateTimeFormat/)
  const company = readFileSync(new URL('../../components/settings/panels/CompanyDetailsPanel.tsx', import.meta.url), 'utf8')
  assert.match(company, /companyMapCentreStays\(\{ \.\.\.input, countryCode: country \}, savedCompany\)/)
  assert.match(company, /companyMapCentreQuery\(input\)/)
  assert.match(company, /companyMapCentre\(\{ geocoded, countryCode: country \}\)/)
})
