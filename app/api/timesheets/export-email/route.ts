import { NextRequest } from 'next/server'
import { randomUUID } from 'node:crypto'
import { bearerToken, firestoreGet, restFieldsToPlain } from '@/lib/owner/firestoreRest'
import { safeExternalUrl, timesheetExportEmailRetry, TIMESHEET_EXPORT_MAX_ATTACHMENT_BASE64_CHARS, TIMESHEET_EXPORT_MAX_ATTACHMENTS } from '@/lib/canonical'
import { timesheetExportRecipientCheck } from '@/lib/timesheets/exportEmailRecipients'
import { EXPORT_EMAIL_MAX_BODY_BYTES, EXPORT_EMAIL_RATE_LIMIT, EXPORT_EMAIL_RATE_WINDOW_MS } from '@/lib/timesheets/exportEmailSend'
import { sendProjectPlannerEmail, type ProjectPlannerEmailAttachment } from '@/lib/email/resendClient'
import { managerExportEmailHTML } from '@/lib/timesheets/timesheetExport'
import {
  clientSafeMessage,
  enforceRateLimit,
  jsonError,
  readJsonBody,
} from '@/lib/security/apiGuard'
import { clampString, isValidEmail } from '@/lib/security/validation'
import { sanitizeEmailHeader } from '@/lib/security/htmlEscape'
import { requireOrgAccess } from '@/lib/security/requireOrgAccess'

export const runtime = 'nodejs'

type DownloadLink = { fileName?: string; url?: string }
type PdfAttachment = { fileName?: string; filename?: string; content?: string }

type ExportBody = {
  organizationId?: string
  recipientEmail?: string
  recipientName?: string
  organizationName?: string
  weekTitle?: string
  paymentRunStamp?: string
  timesheetCount?: number
  attachmentNames?: string[]
  downloadLinks?: DownloadLink[]
  pdfAttachments?: PdfAttachment[]
}


function parsePdfAttachments(raw: PdfAttachment[] | undefined): ProjectPlannerEmailAttachment[] {
  if (!Array.isArray(raw)) return []
  const attachments: ProjectPlannerEmailAttachment[] = []
  for (const row of raw.slice(0, TIMESHEET_EXPORT_MAX_ATTACHMENTS)) {
    const filename = clampString(row.fileName || row.filename, 200)
    const content = typeof row.content === 'string' ? row.content.replace(/\s+/g, '') : ''
    if (!filename || !content) continue
    if (/[\\/]/.test(filename) || !filename.toLowerCase().endsWith('.pdf')) continue
    if (content.length > TIMESHEET_EXPORT_MAX_ATTACHMENT_BASE64_CHARS) continue
    if (content.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(content)) continue
    attachments.push({
      filename,
      content,
      type: 'application/pdf',
      content_type: 'application/pdf',
    })
  }
  return attachments
}

export async function POST(request: NextRequest) {
  // 1.134.0 (review of #576): one Export sends one email per pay run, so the limit fits a large backlog.
  const limited = enforceRateLimit(request, 'timesheet-export-email', EXPORT_EMAIL_RATE_LIMIT, EXPORT_EMAIL_RATE_WINDOW_MS)
  if (limited) return limited

  const body = await readJsonBody<ExportBody>(request, EXPORT_EMAIL_MAX_BODY_BYTES)
  if (!body.ok) return body.response

  const access = await requireOrgAccess(request, body.value.organizationId, 'staff')
  if (!access.ok) return access.response

  // Rulebook 1.54.1 (platform scan 16 Nov): the export (every person's invoice PDF) is sent to the email on the caller's
  // ID token (their sign-in address; whether it is verified is not checked) — never another address the request names
  // (`timesheetExportRecipientCheck` refuses one that differs).
  const recipient = timesheetExportRecipientCheck({
    requested: clampString(body.value.recipientEmail, 254),
    callerEmail: access.user.email,
  })
  if (!recipient.allowed) return jsonError(recipient.message, 403)
  const recipientEmail = recipient.recipient
  const recipientName = clampString(body.value.recipientName, 120) || 'there'
  // The organisation's own name, never one the request gives (it is in the subject and body).
  let storedName: string | null = null
  try {
    const token = bearerToken(request)
    const orgDoc = token ? await firestoreGet(token, `organizations/${access.organizationId}`) : null
    const plain = orgDoc ? restFieldsToPlain(orgDoc.fields) : {}
    storedName = clampString(plain.name, 200)
  } catch {
    storedName = null
  }
  const organizationName = storedName || 'Organisation'
  const weekTitle = clampString(body.value.weekTitle, 120)
  const paymentRunStamp = clampString(body.value.paymentRunStamp, 80)
  if (!recipientEmail || !isValidEmail(recipientEmail) || !organizationName || !weekTitle || !paymentRunStamp) {
    return jsonError('recipientEmail, organizationName, weekTitle, and paymentRunStamp are required', 400)
  }

  const attachments = parsePdfAttachments(body.value.pdfAttachments)
  const names = Array.isArray(body.value.attachmentNames)
    ? body.value.attachmentNames.map((name) => clampString(name, 200)).filter((name): name is string => Boolean(name))
    : attachments.map((row) => row.filename)
  const downloadLinks = Array.isArray(body.value.downloadLinks)
    ? body.value.downloadLinks
        .map((link) => {
          const fileName = clampString(link.fileName, 200)
          const url = clampString(link.url, 2000)
          // 1.50.0 §24: only an https link is put in the email (`safeExternalUrl`).
          const safe = url ? safeExternalUrl(url) : null
          if (!fileName || !safe) return null
          return { fileName, url: safe }
        })
        .filter((link): link is { fileName: string; url: string } => Boolean(link))
    : []
  // Over the attachment limit the files are links, so the count may be higher than what one email attaches.
  const timesheetCount =
    typeof body.value.timesheetCount === 'number' && Number.isFinite(body.value.timesheetCount)
      ? Math.max(1, Math.min(Math.round(body.value.timesheetCount), Math.max(TIMESHEET_EXPORT_MAX_ATTACHMENTS, names.length)))
      : Math.max(1, attachments.length || downloadLinks.length || names.length)

  if (names.length === 0 && downloadLinks.length === 0 && attachments.length === 0) {
    return jsonError('At least one timesheet file is required', 400)
  }

  const html = managerExportEmailHTML({
    recipientName,
    weekTitle,
    paymentRunStamp,
    organizationName,
    attachmentNames: names.length > 0 ? names : downloadLinks.map((link) => link.fileName),
    downloadLinks,
    timesheetCount,
    attached: attachments.length > 0 || downloadLinks.length === 0,
  })
  const mail = {
    to: recipientEmail.toLowerCase(),
    subject: sanitizeEmailHeader(`Signed timesheets for filing — ${paymentRunStamp} — ${organizationName}`, 180),
    html,
    orgId: access.organizationId,
    idToken: bearerToken(request),
    // One id for the send and its retry, so a first attempt that did send is never delivered twice.
    requestId: randomUUID(),
  }

  for (let sends = 1; ; sends += 1) {
    try {
      await sendProjectPlannerEmail({ ...mail, attachments })
      break
    } catch (error) {
      // The email service gives no status here, so every failure is asked again once, at once.
      if (timesheetExportEmailRetry({ status: null, sends, nowMs: Date.now() }).askAgain) continue
      console.error('[timesheets/export-email]', error)
      return jsonError(clientSafeMessage(error, 'Failed to send timesheet export email'), 500)
    }
  }

  return Response.json({ ok: true, emailed: timesheetCount, attached: attachments.length })
}
