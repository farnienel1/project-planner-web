'use client'

import { NOTICE_PERSON_UNKNOWN_NAME, TOOLBOX_TAKE_BACK_COPY, personSignatureName, toolboxRowsStillToSign } from '@/lib/canonical'
import { rulebookRoster } from '@/lib/staff/rulebookPeople'
import { useEffect, useState } from 'react'
import { organizationTimeText, weekCommencingLabel } from '@/lib/orgTime/organizationWeek'
import {
  ArrowDownTrayIcon,
  BellAlertIcon,
  ChevronRightIcon,
  EyeIcon,
  PencilSquareIcon,
  TrashIcon,
  UserPlusIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline'
import type { HSToolboxIssue, HSToolboxSignature, HSToolboxTalk, User } from '@/types'
import { signedPercent } from '@/lib/healthSafety/hsTracking'
import { isCustomUploadedTalk } from '@/lib/healthSafety/toolboxTalkFiles'
import { FeatureCard, FeatureSectionLabel } from '@/components/projects/features/featureUi'
import { ReportFileLink } from '@/components/fileReports/ReportFileLink'
import { StoredFileLink } from '@/components/projects/features/StoredFileLink'
import { resolveStoredFileUrl } from '@/lib/healthSafety/openStoredFile'

import { loadExportModule } from '@/lib/pdf/loadExportModule'

// The PDF builder (pdf-lib) loads only when a talk PDF is drawn.
const buildToolboxTalkPdf = (input: import('@/lib/healthSafety/toolboxTalkPdf').ToolboxTalkPdfInput) =>
  loadExportModule(() => import('@/lib/healthSafety/toolboxTalkPdf')).then((module) => module.buildToolboxTalkPdf(input))

export function HsTalkBody({
  talk,
  issue,
  signatures,
  users,
  projectLabel,
}: {
  talk: HSToolboxTalk
  issue?: HSToolboxIssue | null
  signatures?: HSToolboxSignature[]
  users?: User[]
  projectLabel?: string
}) {
  const customFile = isCustomUploadedTalk(talk) ? (talk.fileURL || '').trim() : ''
  const previewKey = [
    talk.id,
    talk.title,
    talk.purpose,
    talk.keyPoints.join('\n'),
    talk.version,
    talk.status,
    customFile,
    issue?.id || '',
    projectLabel || '',
    (signatures || [])
      .map((signature) => `${signature.id}:${signature.status}:${signature.signedAt?.getTime() || 0}`)
      .join('|'),
    (users || []).map((row) => row.id).join('|'),
  ].join('::')
  const [src, setSrc] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A different talk (or its issue, signatures or people) clears the old preview while the new one is drawn.
  const [shownKey, setShownKey] = useState(previewKey)
  if (shownKey !== previewKey) {
    setShownKey(previewKey)
    setSrc(null)
    setError(null)
  }

  useEffect(() => {
    let cancelled = false
    let objectUrl = ''
    if (customFile) {
      // The site's frame-src allows only this origin and blob:, so the uploaded file is fetched (connect-src allows
      // Firebase Storage) and previewed from a blob URL. A gs:// or path reference gets a fresh download URL first.
      void resolveStoredFileUrl(customFile)
        .then((url) => fetch(url))
        .then((response) => {
          if (!response.ok) throw new Error('fetch failed')
          return response.blob()
        })
        .then((blob) => {
          if (cancelled) return
          objectUrl = URL.createObjectURL(blob)
          setSrc(objectUrl)
        })
        .catch(() => {
          if (!cancelled) setError('Could not preview this file. Use Open original file below.')
        })
      return () => {
        cancelled = true
        if (objectUrl) URL.revokeObjectURL(objectUrl)
      }
    }
    void buildToolboxTalkPdf({ talk, issue, signatures, users, projectLabel })
      .then((bytes) => {
        if (cancelled) return
        const copy = new Uint8Array(bytes)
        objectUrl = URL.createObjectURL(new Blob([copy.buffer], { type: 'application/pdf' }))
        setSrc(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setError('Could not open the toolbox talk PDF.')
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // previewKey already covers the talk, issue, signatures and people used to draw the PDF.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, customFile])

  return (
    <div className="space-y-3" data-hs-talk-preview="pdf">
      {talk.referenceCode ? (
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{talk.referenceCode}</p>
      ) : null}
      <p className="text-sm font-semibold text-slate-900">{talk.title}</p>
      {src ? (
        <iframe src={src} title={talk.title} className="h-[70vh] w-full rounded-xl border border-slate-200 bg-white" />
      ) : (
        <p className="text-sm text-slate-500">{error || 'Preparing the toolbox talk PDF…'}</p>
      )}
      {customFile ? (
        <StoredFileLink fileRef={customFile} className="inline-flex text-sm font-semibold text-[#2F73F0] hover:underline">
          Open original file
        </StoredFileLink>
      ) : null}
      {customFile ? (
        <div>
          <ReportFileLink fileRef={customFile} surface="health_safety" parentId={talk.id} fileName={talk.title} />
        </div>
      ) : null}
    </div>
  )
}

export function HsSignedProgress({
  signatures,
  recipientCount,
}: {
  signatures: HSToolboxSignature[]
  recipientCount: number
}) {
  const { signed, total, percent } = signedPercent(signatures, recipientCount)
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <p className="text-2xl font-extrabold text-[#0fae9e]">{percent}%</p>
        <p className="text-sm font-semibold text-slate-600">
          {signed}/{total} signed
        </p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <i className="block h-full rounded-full bg-[#0fae9e]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

function HsActionRow({
  icon,
  title,
  detail,
  onClick,
  disabled,
  tone = 'plain',
}: {
  icon: typeof EyeIcon
  title: string
  detail: string
  onClick: () => void
  disabled?: boolean
  tone?: 'plain' | 'primary' | 'danger'
}) {
  const Icon = icon
  const primary = tone === 'primary'
  const danger = tone === 'danger'
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center gap-3 px-4 py-3.5 text-left disabled:opacity-50 ${
        primary ? 'bg-[#0fae9e] text-white hover:bg-[#0c9b8d]' : 'bg-white text-slate-900 hover:bg-slate-50'
      }`}
    >
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
          primary ? 'bg-white/20 text-white' : danger ? 'bg-(--red-t) text-(--red)' : 'bg-slate-100 text-slate-700'
        }`}
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-bold ${danger ? 'text-(--red)' : ''}`}>{title}</span>
        <span className={`block text-xs ${primary ? 'text-white/80' : 'text-slate-500'}`}>{detail}</span>
      </span>
      <ChevronRightIcon className={`h-4 w-4 shrink-0 ${primary ? 'text-white/80' : 'text-slate-400'}`} />
    </button>
  )
}

export function HsIssueActions({
  canSign,
  canViewSigned,
  onView,
  onSign,
  onDownload,
  downloadBusy,
  pending = 0,
  reminding = false,
  onRemind,
  onAddRecipients,
  onRemove,
}: {
  canSign: boolean
  canViewSigned: boolean
  onView: () => void
  onSign: () => void
  onDownload: () => void
  downloadBusy?: boolean
  pending?: number
  reminding?: boolean
  onRemind?: () => void
  onAddRecipients?: () => void
  /** Only while the talk may be taken back (rulebook §39). */
  onRemove?: () => void
}) {
  return (
    <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <HsActionRow icon={EyeIcon} title="View TBT" detail="Open the issued talk" onClick={onView} />
      <HsActionRow
        icon={ArrowDownTrayIcon}
        title={downloadBusy ? 'Downloading…' : 'Download talk'}
        detail="Save a copy of this talk"
        onClick={onDownload}
        disabled={downloadBusy}
      />
      {canSign ? (
        <HsActionRow icon={PencilSquareIcon} title="Sign now" detail="Record your signature" onClick={onSign} tone="primary" />
      ) : canViewSigned ? (
        <HsActionRow icon={PencilSquareIcon} title="View signed talk" detail="See the copy you signed" onClick={onSign} />
      ) : null}
      {onRemind ? (
        <HsActionRow
          icon={BellAlertIcon}
          title={reminding ? 'Sending…' : 'Remind pending'}
          detail={pending === 0 ? 'Everyone has signed' : `${pending} still to sign`}
          onClick={onRemind}
          disabled={pending === 0 || reminding}
        />
      ) : null}
      {onAddRecipients ? (
        <HsActionRow
          icon={UserPlusIcon}
          title="Send to further operatives"
          detail="Add people who have not had this talk"
          onClick={onAddRecipients}
        />
      ) : null}
      {onRemove ? (
        <HsActionRow
          icon={TrashIcon}
          title={TOOLBOX_TAKE_BACK_COPY.remove}
          detail={TOOLBOX_TAKE_BACK_COPY.removeDetail}
          onClick={onRemove}
          tone="danger"
        />
      ) : null}
    </div>
  )
}

export function HsSignatureList({
  signatures,
  users,
}: {
  signatures: HSToolboxSignature[]
  users: User[]
}) {
  if (signatures.length === 0) {
    return <p className="text-sm text-slate-500">No recipients recorded yet.</p>
  }
  return (
    <ul className="space-y-1">
      {signatures.map((signature) => {
        const person = users.find((entry) => entry.id === signature.userId)
        const name = person
          ? personSignatureName(person)
          : signature.userId
        return (
          <li key={signature.id} className="flex justify-between gap-3 text-xs text-slate-600">
            <span className="truncate">{name}</span>
            <span className={signature.status === 'signed' ? 'font-semibold text-green-600' : 'text-amber-600'}>
              {signature.status === 'signed' && signature.signedAt
                ? `Signed ${organizationTimeText(signature.signedAt, 'd MMM HH:mm')}`
                : signature.status}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function HsTrackingIssueCard({
  title,
  reference,
  issuedAt,
  weekCommencing,
  signatures,
  recipientCount,
  onOpen,
}: {
  title: string
  reference?: string
  issuedAt: Date
  /** Null for RAMS, which are sent on a day and have no week. */
  weekCommencing: Date | null
  signatures: HSToolboxSignature[]
  recipientCount: number
  onOpen: () => void
}) {
  const { percent, signed, total } = signedPercent(signatures, recipientCount)
  return (
    <button type="button" onClick={onOpen} className="w-full text-left">
      <FeatureCard className="p-4 transition hover:border-slate-200">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">{title}</p>
            <p className="text-xs text-slate-500">
              {reference ? `${reference} · ` : ''}
              Issued {organizationTimeText(issuedAt, 'd MMM yyyy')}{weekCommencing ? ` · W/C ${weekCommencingLabel(weekCommencing, 'd MMM')}` : ''}
            </p>
          </div>
          <span className="shrink-0 text-sm font-extrabold text-[#0fae9e]">{percent}%</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
          <i className="block h-full rounded-full bg-[#0fae9e]" style={{ width: `${percent}%` }} />
        </div>
        <p className="mt-2 text-xs font-semibold text-slate-500">
          {signed}/{total} signed
        </p>
      </FeatureCard>
    </button>
  )
}

export function HsIssueDetail({
  issue,
  talk,
  signatures,
  users,
  canSign,
  canViewSigned,
  downloadError,
  reminding,
  onBack,
  onView,
  onSign,
  onDownload,
  onRemind,
  onAddRecipients,
  onRemove,
}: {
  issue: HSToolboxIssue
  talk?: HSToolboxTalk
  signatures: HSToolboxSignature[]
  users: User[]
  canSign: boolean
  canViewSigned: boolean
  downloadError?: string | null
  reminding?: boolean
  onBack: () => void
  onView: () => void
  onSign: () => void
  onDownload: () => void
  onRemind?: () => void
  onAddRecipients?: () => void
  /** Only while the talk may be taken back (rulebook §39). */
  onRemove?: () => void
}) {
  // Rulebook §39: the people Remind pending asks; someone who signed under another of their ids is not one.
  const pending = toolboxRowsStillToSign(signatures, rulebookRoster(users)).length
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="btn sm ghost">
        ← Tracking
      </button>
      <h1 className="text-lg font-extrabold text-slate-900">{talk?.title || 'Toolbox talk'}</h1>
      <p className="text-xs text-slate-500">
        {talk?.referenceCode ? `${talk.referenceCode} · ` : ''}
        Issued {organizationTimeText(issue.issuedAt, 'd MMM yyyy')}{issue.ramsDocumentId ? '' : ` · W/C ${weekCommencingLabel(issue.weekCommencing, 'd MMM yyyy')}`}
      </p>
      <HsSignedProgress signatures={signatures} recipientCount={issue.recipientUserIds.length} />
      <FeatureSectionLabel>Actions</FeatureSectionLabel>
      <HsIssueActions
        canSign={canSign}
        canViewSigned={canViewSigned}
        onView={onView}
        onSign={onSign}
        onDownload={onDownload}
        pending={pending}
        reminding={reminding}
        onRemind={onRemind}
        onAddRecipients={onAddRecipients}
        onRemove={onRemove}
      />
      {downloadError ? <p className="text-sm font-semibold text-[#A32D2D]">{downloadError}</p> : null}
      <FeatureSectionLabel>Signed</FeatureSectionLabel>
      <FeatureCard className="p-4">
        <HsSignatureList signatures={signatures.filter((signature) => signature.status === 'signed')} users={users} />
      </FeatureCard>
      <FeatureSectionLabel>Pending</FeatureSectionLabel>
      <FeatureCard className="p-4">
        <HsSignatureList signatures={signatures.filter((signature) => signature.status !== 'signed')} users={users} />
      </FeatureCard>
    </div>
  )
}

/** Somebody on a talk, whatever the letter case of the id it holds. */
export function hsPersonName(users: User[], userId: string): string {
  const person = users.find((entry) => entry.id.toLowerCase() === userId.toLowerCase())
  return person ? personSignatureName(person) : NOTICE_PERSON_UNKNOWN_NAME
}

/** A talk that has not gone out yet: when it goes, who gets it, and taking it or one person back (iPhone "Scheduled Talk"). */
export function HsScheduledTalkDetail({
  talk,
  whenText,
  recipientUserIds,
  users,
  onBack,
  onRemovePerson,
  onCancelTalk,
}: {
  talk?: HSToolboxTalk
  whenText: string
  recipientUserIds: string[]
  users: User[]
  onBack: () => void
  onRemovePerson: (userId: string) => void
  onCancelTalk: () => void
}) {
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="btn sm ghost">
        ← Tracking
      </button>
      <div>
        <p className="text-xs font-semibold text-slate-500">{TOOLBOX_TAKE_BACK_COPY.scheduledTitle}</p>
        <h1 className="text-lg font-extrabold text-slate-900">{talk?.title || 'Toolbox talk'}</h1>
        {talk?.purpose ? <p className="text-xs text-slate-500">{talk.purpose}</p> : null}
        <p className="mt-1 text-xs font-semibold text-slate-900">{whenText}</p>
      </div>
      <FeatureSectionLabel>{TOOLBOX_TAKE_BACK_COPY.recipients}</FeatureSectionLabel>
      <FeatureCard>
        <ul className="divide-y divide-slate-200">
          {recipientUserIds.map((userId) => {
            const name = hsPersonName(users, userId)
            return (
              <li key={userId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-slate-900">
                <span className="min-w-0 truncate">{name}</span>
                <button
                  type="button"
                  onClick={() => onRemovePerson(userId)}
                  aria-label={`${TOOLBOX_TAKE_BACK_COPY.remove} ${name}`}
                  className="shrink-0 rounded-full p-1 text-(--red) hover:bg-(--red-t)"
                >
                  <XCircleIcon className="h-5 w-5" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      </FeatureCard>
      <FeatureSectionLabel>Actions</FeatureSectionLabel>
      <button type="button" onClick={onCancelTalk} className="btn danger w-full">
        {TOOLBOX_TAKE_BACK_COPY.cancelTalk}
      </button>
    </div>
  )
}

export function HsSignedTalkBody({
  talk,
  issue,
  signatures,
  users,
  projectLabel,
}: {
  talk?: HSToolboxTalk
  issue?: HSToolboxIssue | null
  signatures: HSToolboxSignature[]
  users: User[]
  projectLabel?: string
}) {
  return (
    <div className="space-y-4">
      {talk ? (
        <HsTalkBody talk={talk} issue={issue} signatures={signatures} users={users} projectLabel={projectLabel} />
      ) : (
        <p className="text-sm text-slate-500">Talk details are unavailable.</p>
      )}
      <HsSignedProgress signatures={signatures} recipientCount={signatures.length} />
      <FeatureSectionLabel>Who has signed</FeatureSectionLabel>
      <HsSignatureList signatures={signatures.filter((signature) => signature.status === 'signed')} users={users} />
      <FeatureSectionLabel>Pending</FeatureSectionLabel>
      <HsSignatureList signatures={signatures.filter((signature) => signature.status !== 'signed')} users={users} />
    </div>
  )
}
