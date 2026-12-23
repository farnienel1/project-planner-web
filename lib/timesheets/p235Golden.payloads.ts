/** P235: the email each pay run sends, as `TimesheetsScreen` builds it (`timesheetExportRunGroups`, `timesheetExportEmailData`). */
import { timesheetExportEmailData, timesheetExportRunGroups } from '../canonical'
import { dayKey } from '../ios-parity/londonTime'

type Row = [{ start: Date; end: Date }, { link: { fileName: string; url: string } | null; attachment: { fileName: string; content: string } | null }]

export function exportEmailPayloads(rows: ReadonlyArray<Row>, timeZone: string) {
  const groups = timesheetExportRunGroups(rows.map(([period]) => ({ startDayKey: dayKey(period.start, timeZone), endDayKey: dayKey(period.end, timeZone) })))
  return groups.flatMap((group) => {
    const runBuilt = group.indexes.map((index) => rows[index][1])
    const email = timesheetExportEmailData({
      run: group,
      files: runBuilt.map((result) => (result.attachment ? { fileName: result.attachment.fileName, downloadUrl: result.link?.url } : null)),
    })
    if (!email) return []
    const { weekTitle, paymentRunStamp, timesheetCount, attachmentNames, downloadLinks } = email
    return [{ weekTitle, paymentRunStamp, timesheetCount, attachmentNames, downloadLinks, pdfAttachments: email.fileIndexes.map((index) => runBuilt[index].attachment) }]
  })
}
