/** What the PDF buttons say (the same words as the iPhone, `SiteAuditPDFBuilder.photosNotDrawnNotice`) when some photos could not be drawn (null when every photo is in the PDF). */
export function siteAuditPdfPhotosNotice(result: { photos: number; photosNotDrawn: number; photosUnreadable?: number }): string | null {
  if (result.photosNotDrawn <= 0) return null
  const unreadable = Math.min(result.photosNotDrawn, Math.max(0, result.photosUnreadable ?? 0))
  if (unreadable === result.photosNotDrawn) {
    // Review of #527: a missing, malformed or too large file, or one the browser cannot show, does not load on a retry.
    const what = unreadable === result.photos ? (result.photos === 1 ? 'The photo' : `All ${result.photos} photos`) : `${unreadable} of ${result.photos} photos`
    return `The PDF was made, but ${what} could not be read (the file is missing, too large, or not a picture this browser can show) and ${unreadable === 1 ? 'is' : 'are'} shown as grey boxes.`
  }
  const all = result.photosNotDrawn === result.photos
  const what = all ? (result.photos === 1 ? 'The photo' : `All ${result.photos} photos`) : `${result.photosNotDrawn} of ${result.photos} photos`
  return `The PDF was made, but ${what} could not be loaded and ${result.photosNotDrawn === 1 ? 'is' : 'are'} shown as grey boxes. Check the connection and try again.`
}
