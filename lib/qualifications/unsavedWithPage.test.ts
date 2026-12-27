/**
 * A chosen certificate or a typed expiry date is never dropped on the way: "Add qualifications" saves it too, and the
 * Save of the person's page saves it before the page closes. The screens are read here: there is no browser in CI.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(new URL(`../../components/${path}`, import.meta.url), 'utf8')
const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from)
  assert.ok(start >= 0, from)
  return text.slice(start, text.indexOf(to, start))
}

test('"Add qualifications" saves the row through the one save that uploads the certificates', () => {
  const editor = read('qualifications/OperativeQualificationsEditor.tsx')
  const picker = between(editor, 'const handlePickerSave', 'const picker =')
  assert.match(picker, /await saveRow\(next\)/)
  assert.doesNotMatch(picker, /onSave\(|setDirty\(false\)/)
  assert.match(between(editor, 'const writeRow', 'useEffect('), /pending: pendingFiles/)
  assert.match(between(editor, 'const saveRow', 'const writeRow'), /running\.current \?\?= writeRow\(row\)/, 'one save at a time')
  assert.match(editor, /setDirty\(false\)\s*onDiscard\?\.\(\)\s*\}\}\s*className=[^>]*>\s*Discard these changes/, 'a way out when a file keeps being refused')
})

test("the page's own Save takes the qualifications along, and stays open when they did not save", () => {
  const page = read('users/EditUserProfile.tsx')
  const save = page.slice(page.indexOf('const runSave = '))
  const asked = save.indexOf('!(await unsavedQualifications.current())')
  assert.ok(asked > save.indexOf('editUserTradeError(') && asked < save.indexOf('await prepareSaveUser('), 'after the checks, before the profile')
  assert.match(save.slice(asked), /^[^{]*\{\s*setSaving\(false\)\s*setError\(QUALIFICATIONS_NOT_SAVED\)\s*return/)
  assert.match(page, /unsavedSave=\{unsavedQualifications\}/)
  assert.match(read('users/PersonQualificationsSection.tsx'), /unsavedSave=\{unsavedSave\}/)
  assert.match(page, /employmentEffectiveLabel\(target, new Date\(\), organizationTimeZone\)/, "the company's own day")
})
