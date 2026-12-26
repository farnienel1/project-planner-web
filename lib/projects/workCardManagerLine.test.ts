/**
 * Rulebook 1.122.1 §21 (owner 8 Dec, review of #553): every `WorkCard` — Projects, Small works and Clients — names
 * the job's managers with `jobManagerDisplayName`, never the stored legacy label. Before, Clients passed no manager
 * name and the card showed `project.manager.name` ("Project Manager", "Custom" or a former manager).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { projectFromJobDocument } from '../ios-parity/converters.ts'
import { jobManagerDisplayName } from '../canonical/worksCards.ts'

const managers = [
  { id: 'mgr-ada', firstName: 'Ada', lastName: 'North', email: 'ada@example.test', isActive: true },
  { id: 'mgr-ben', firstName: 'Ben', lastName: 'South', email: 'ben@example.test', isActive: true },
]
const users = [
  { id: 'mgr-ada', firstName: 'Ada', surname: 'North', email: 'ada@example.test', isActive: true, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
  { id: 'mgr-ben', firstName: 'Ben', surname: 'South', email: 'ben@example.test', isActive: false, passwordSet: true, organizationId: 'org-1', permissions: { manager: true } },
]
const roster = { managers, users, organizationId: 'org-1' }
const line = (data: Record<string, unknown>) =>
  jobManagerDisplayName(projectFromJobDocument('job-1', { siteName: 'Site', ...data }, 'org-1'), roster) || '—'

test('Clients cards: what the store reads gives the current managers or "—", never the legacy label', () => {
  // No manager stored: the store default is "Project Manager"; the card shows "—".
  assert.equal(projectFromJobDocument('job-1', { siteName: 'Site' }, 'org-1').manager.name, 'Project Manager')
  assert.equal(line({}), '—')
  // Stored "Custom" with a current manager: the manager's name.
  assert.equal(line({ manager: 'Custom', managerIds: ['mgr-ada'] }), 'Ada North')
  // Only a former (inactive) manager, stored name theirs: "—", not the former name.
  assert.equal(line({ manager: 'Ben South', managerIds: ['mgr-ben'] }), '—')
  // A current and a former manager: only the current one.
  assert.equal(line({ managerIds: ['mgr-ada', 'mgr-ben'] }), 'Ada North')
})

test('The cards work out the manager line themselves (`worksCards`), and every screen that shows them loads both lists', () => {
  const card = readFileSync(new URL('../../components/projects/WorkCard.tsx', import.meta.url), 'utf8')
  assert.match(card, /worksCards\(\{ jobs: projects, roster: \{ managers, users, organizationId \},/)
  assert.match(card, /managerName \|\| '—'/)
  assert.doesNotMatch(card, /project\.manager\?\.name/)
  for (const screen of ['components/projects/ProjectsListScreen.tsx', 'components/small-works/SmallWorksListScreen.tsx', 'components/clients/ClientsScreen.tsx']) {
    const source = readFileSync(new URL(`../../${screen}`, import.meta.url), 'utf8')
    assert.match(source, /<WorkCards/, screen)
    assert.match(source, /loadManagers\(organization\.id\)/, `${screen} loads the managers list`)
    assert.match(source, /loadUsers\(organization\.id\)/, `${screen} loads the users documents`)
    assert.doesNotMatch(source, /managerName=/, `${screen} passes no manager name`)
  }
})
