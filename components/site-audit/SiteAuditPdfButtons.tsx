'use client'

/**
 * Share / Download and Preview PDF for one site audit (the web Audit detail sheet and the job's Site audit tab).
 * Owner report 7 Dec ("doesn't work instantly? very slow?"): both buttons used to make the whole PDF on every click,
 * with nothing on screen until the file arrived, and Preview only downloaded it.
 *
 * - The PDF starts being made when the audit is opened (`prepareSiteAuditPdf`, up to
 *   `SITE_AUDIT_PDF_PRELOAD_MAX_PHOTOS` photos), and is reused while the audit is unchanged (`makeSiteAuditPdf`), so a
 *   click is usually instant. The kept PDFs and photos are emptied on sign-out and company switch.
 * - A click that has to wait shows "Making PDF…" at once and both buttons wait for the same PDF (never two).
 * - Share / Download opens the share sheet where the browser can share a PDF, else downloads it (`sharePdf`). After a
 *   wait the browser may refuse the share sheet (it must open within the click); it then downloads.
 * - Preview PDF opens it in a new tab (opened inside the click, so it is not blocked); a blocked or closed tab
 *   downloads it.
 *
 * Display only: the PDF itself is the rulebook's (`siteAuditReportInput` / `siteAuditReportLayout`, §29).
 */
import { plainErrorReason } from '@/lib/errors/plainError'
import { useEffect, useMemo, useRef, useState } from 'react'
import { openPdfTab, sharePdf, showPdfInTab } from '@/lib/pdf/downloadPdf'
import {
  makeSiteAuditPdf,
  prepareSiteAuditPdf,
  readySiteAuditPdf,
  type SiteAuditPdfContext,
  type SiteAuditPdfResult,
} from '@/lib/siteAudit/siteAuditPdf'
import { siteAuditPdfKey } from '@/lib/siteAudit/siteAuditPdfCache'
import { siteAuditPdfPhotosNotice } from '@/lib/canonical/siteAuditPhotos'
import { watchSiteAuditPdfSession } from '@/lib/siteAudit/siteAuditPdfSession'
import type { SiteAudit } from '@/types'

type Busy = 'share' | 'preview' | null

function failureText(error: unknown): string {
  const reason = plainErrorReason(error)
  return reason ? `The PDF could not be made: ${reason}` : 'The PDF could not be made.'
}

function Spinner() {
  return <span aria-hidden className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
}

export function SiteAuditPdfButtons({
  audit,
  context,
  className = 'grid grid-cols-2 gap-2',
  shareClassName,
  previewClassName,
}: {
  audit: SiteAudit
  context: SiteAuditPdfContext
  className?: string
  shareClassName: string
  previewClassName: string
}) {
  const [busy, setBusy] = useState<Busy>(null)
  const working = useRef(false)
  const key = useMemo(() => siteAuditPdfKey(audit, context), [audit, context])
  const latest = useRef({ audit, context })
  useEffect(() => {
    latest.current = { audit, context }
  })
  useEffect(() => watchSiteAuditPdfSession(), [])

  // Start making the PDF when the audit is opened (or changes), after the sheet has drawn.
  useEffect(() => {
    const { audit: current, context: currentContext } = latest.current
    const timer = setTimeout(() => prepareSiteAuditPdf(current, currentContext), 150)
    return () => clearTimeout(timer)
  }, [key])

  const finish = (result: SiteAuditPdfResult) => {
    const notice = siteAuditPdfPhotosNotice(result)
    if (notice) window.alert(notice)
  }

  const share = () => {
    if (working.current) return
    const ready = readySiteAuditPdf(audit, context)
    if (ready) {
      // Ready: the share sheet opens inside the click (browsers refuse it after a long wait).
      void sharePdf(ready.bytes, ready.fileName).then(() => finish(ready))
      return
    }
    working.current = true
    setBusy('share')
    makeSiteAuditPdf(audit, context)
      .then(async (result) => {
        await sharePdf(result.bytes, result.fileName)
        finish(result)
      })
      .catch((error: unknown) => window.alert(failureText(error)))
      .finally(() => {
        working.current = false
        setBusy(null)
      })
  }

  const preview = () => {
    if (working.current) return
    const tab = openPdfTab()
    const ready = readySiteAuditPdf(audit, context)
    if (ready) {
      showPdfInTab(tab, ready.bytes, ready.fileName)
      finish(ready)
      return
    }
    working.current = true
    setBusy('preview')
    makeSiteAuditPdf(audit, context)
      .then((result) => {
        showPdfInTab(tab, result.bytes, result.fileName)
        finish(result)
      })
      .catch((error: unknown) => {
        tab?.close()
        window.alert(failureText(error))
      })
      .finally(() => {
        working.current = false
        setBusy(null)
      })
  }

  return (
    <div className={className}>
      <button type="button" onClick={share} disabled={busy !== null} aria-busy={busy === 'share'} className={shareClassName}>
        {busy === 'share' ? <Spinner /> : null}
        {busy === 'share' ? 'Making PDF…' : 'Share / Download'}
      </button>
      <button type="button" onClick={preview} disabled={busy !== null} aria-busy={busy === 'preview'} className={previewClassName}>
        {busy === 'preview' ? <Spinner /> : null}
        {busy === 'preview' ? 'Making PDF…' : 'Preview PDF'}
      </button>
    </div>
  )
}
