/** Which shared figure a screen shows (owner, 26 Dec, points 103, 104, 109 and 133): read from the screens' own code. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const code = (path: string) => readFileSync(path, 'utf8')

test('103: "Last submitted" is the audit made last, on the Site Audits page and on a job', () => {
  for (const path of ['components/site-audit/SiteAuditScreen.tsx', 'components/projects/features/ProjectSiteAuditSection.tsx']) {
    assert.match(code(path), /stats\.lastByCreated/, path)
    assert.doesNotMatch(code(path), /stats\.lastByDate/, path)
  }
})

test('a job\'s audits: every list and picker keeps the order of the store (`siteAuditListOrder`), none has its own', () => {
  assert.match(code('lib/stores/siteAuditStore.ts'), /inListOrder\(retainScopedRows\(`siteAudits:/)
  for (const path of [
    'components/site-audit/SiteAuditScreen.tsx',
    'components/projects/features/ProjectSiteAuditSection.tsx',
    'components/projects/features/ProjectDeadlinesSection.tsx',
    'components/tasks/upgrade/TaskForm.tsx',
  ]) {
    assert.doesNotMatch(code(path), /b\.date\.getTime\(\) - a\.date\.getTime\(\)/, path)
  }
})

test('104: a wholesaler\'s "Last order" is the last order, never the last quote', () => {
  const screen = code('components/wholesalers/WholesalersScreen.tsx')
  assert.match(screen, /label="Last order" value=\{activity\?\.lastOrderMs/)
  assert.doesNotMatch(screen, /lastSendMs/)
})

test('109: a line with no day stands under "No date", and saving it writes no day', () => {
  const page = code('components/projects/features/ProjectMaterialsSection.tsx')
  assert.match(page, /undatedMaterials = useMemo\(\(\) => projectMaterials\.filter\(\(line\) => !line\.dayKey\)/)
  assert.match(page, /\{MATERIAL_NO_DATE_TEXT\}/)
  assert.match(code('lib/stores/materialProjectStore.ts'), /if \(noDay\) \{\s+delete payload\.date\s+delete payload\.dayKey/)
})

test('133: the banner goes to the day of `materialDraftSend` with its drafts ticked', () => {
  const page = code('components/projects/features/ProjectMaterialsSection.tsx')
  assert.match(page, /calendarDateOfKey\(draftSend\.dayKey\)[\s\S]{0,160}setSelectedDate\(day\)\s+setSendTickedIds\(draftSend\.lineIds\)/)
})
