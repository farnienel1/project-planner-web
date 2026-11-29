/**
 * Timesheet documents whose `exportedAt` is stored as text (a string), not a Firestore timestamp. The apps read such a
 * sheet as exported (frozen), the security rules do not (rulebook §16, 1.54.1: "An `exportedAt` stored as a date text is
 * read as exported by the apps and not by the rules"). Counts only; pure (no Firestore). Owner steps:
 * docs/scripts/report-timesheet-exportedat-text.md.
 */

/** Counts for one organisation's settings documents (`{ id, data }`). Only `timesheet_*` documents are checked. */
export function exportedAtTextCounts({ sheets }) {
  const counts = { sheetsChecked: 0, exportedAtText: 0, blankText: 0, ids: [] }
  for (const sheet of sheets ?? []) {
    const id = String(sheet?.id ?? '')
    if (!id.startsWith('timesheet_')) continue
    counts.sheetsChecked += 1
    const value = sheet?.data && typeof sheet.data === 'object' ? sheet.data.exportedAt : undefined
    if (typeof value !== 'string') continue
    counts.exportedAtText += 1
    if (value.trim() === '') counts.blankText += 1
    counts.ids.push({ id, value: value.slice(0, 40) })
  }
  return counts
}
