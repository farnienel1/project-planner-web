/**
 * iOS parity source: Views/ProjectHealthSafetyView.swift
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 */
'use client'

import { pluralize } from '@/lib/utils/pluralize'
import { plainErrorMessage } from '@/lib/errors/plainError'
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { organizationTimeText } from '@/lib/orgTime/organizationWeek'
import { useAuthStore } from '@/lib/stores/authStore'
import { useHealthSafetyStore } from '@/lib/stores/healthSafetyStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { isOperativeMode } from '@/lib/navigation/menuPermissions'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { uploadFile as uploadHsFile, healthSafetyFilePath } from '@/lib/firebase/storageUtils'
import { resolveStoredFileUrl } from '@/lib/healthSafety/openStoredFile'
import { prepareClientUpload } from '@/lib/security/stripPhotoLocation'
import { loadPlatformToolboxLibrary, mergeToolboxTalkLibraries } from '@/lib/healthSafety/toolboxLibrary'
import { blankToolboxTalkTemplate } from '@/lib/healthSafety/mergeToolboxTalks'
import { downloadBlankTalkExcel, readBlankTalkFile } from '@/lib/healthSafety/blankTalkWorkbook'
import {
  customTalkDownloadName,
  downloadPdfFile,
  downloadRemoteFile,
  isCustomUploadedTalk,
  toolboxTalkPdfFilename,
} from '@/lib/healthSafety/toolboxTalkFiles'
import { issueIsScheduled, issueSignatures } from '@/lib/healthSafety/hsTracking'
import { ramsForIssue, talkOrRamsForIssue } from '@/lib/healthSafety/issueToolboxTalk'
import {
  HsIssueDetail,
  HsScheduledTalkDetail,
  HsSignedTalkBody,
  HsTalkBody,
  HsTrackingIssueCard,
  hsPersonName,
} from '@/components/projects/features/hsTalkScreens'
import { withOtherDocument, withRamsDocument } from '@/lib/healthSafety/healthSafetySave'
import { useJobBookings } from '@/lib/healthSafety/useJobBookings'
import { STAFF_TRADE_PRESETS } from '@/lib/staff/staffTradeTypes'
import { SignaturePad } from '@/components/signature/SignaturePad'
import { EmptyState, ErrorBanner, LoadingSpinner } from '@/components/dashboard/PageShell'
import { Banner } from '@/components/ui/surfaces'
import { FormInput } from '@/components/forms/FormShell'
import type { HSRamsDocument, HSToolboxIssue, HSToolboxTalk, Project } from '@/types'
import { ChevronRightIcon } from '@heroicons/react/24/outline'
import { StoredFileLink } from '@/components/projects/features/StoredFileLink'
import { ConfirmDialog } from '@/components/tasks/upgrade/TaskDialog'
import {
  DocListRow,
  FeatureCard,
  FeatureScreen,
  FeatureSectionLabel,
  HubCard,
  StatusPill,
} from '@/components/projects/features/featureUi'
import {
  HsChipRow,
  HsFieldCard,
  HsFileButton,
  HsHero,
  HsPrimaryButton,
  HsRecipientPicker,
  HsSearchField,
  HsSectionLabel,
  HsSheet,
  HsTalkPicker,
} from '@/components/projects/features/hsUi'

import { loadExportModule } from '@/lib/pdf/loadExportModule'
import {
  HEALTH_SAFETY_DOCUMENT_SEARCH_COPY,
  HEALTH_SAFETY_ISSUABLE_TEXT,
  RAMS_SIGNATURE_COPY,
  TOOLBOX_ISSUE_COPY,
  TOOLBOX_TAKE_BACK_COPY,
  TOOLBOX_TALK_UPLOADED_TEXT,
  canonicalTalkCategory,
  filterToolboxTalks,
  groupTalksByCategory,
  healthSafetyCategoryText,
  healthSafetyDocumentSearch,
  healthSafetyHubStats,
  personIdSet,
  ramsDocumentStatus,
  ramsRecipientChoices,
  ramsSignatureRequest,
  talkTradeFilters,
  toolboxPublishTimeText,
  toolboxScheduleDefaults,
  toolboxScheduleTime,
  toolboxTalkPickerRow,
  toolboxTalkRecipientChoices,
  toolboxTalkTakeBackRefusal,
  type ToolboxRecipientChoicesInput,
  toolboxTalksToSign,
} from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'

// The PDF builder (pdf-lib) loads only when a talk PDF is downloaded.
const buildToolboxTalkPdf = (input: import('@/lib/healthSafety/toolboxTalkPdf').ToolboxTalkPdfInput) =>
  loadExportModule(() => import('@/lib/healthSafety/toolboxTalkPdf')).then((module) => module.buildToolboxTalkPdf(input))

type ManagerTab = 'hub' | 'library' | 'tracking' | 'rams' | 'other'

const RAMS_TRADES = ['General', ...STAFF_TRADE_PRESETS]
/** Another H&S document is for its trade or for the whole site (rulebook §24). */
const TRADE_DOCUMENT = healthSafetyCategoryText('trade')
const SITE_WIDE_DOCUMENT = healthSafetyCategoryText('site_wide')

function projectIdsMatch(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function HubActionRow({
  title,
  subtitle,
  onClick,
}: {
  title: string
  subtitle: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl border border-slate-100 bg-white px-4 py-3 text-left shadow-xs transition hover:border-slate-200"
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e8f0ff] text-[#2f73f0]">
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 4v16m8-8H4" />
        </svg>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <svg className="h-4 w-4 shrink-0 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
      </svg>
    </button>
  )
}

export function ProjectHealthSafetySection({
  project,
  isSmallWorks,
}: {
  project: Project
  isSmallWorks: boolean
}) {
  const { organization, user } = useAuthStore()
  const { data, loading, error, notNotified, load, save, issueToolboxTalk, takeBackToolboxTalk, signToolboxTalk, addToolboxTalk, remindPending, addRecipients, sendRamsForSignatures } =
    useHealthSafetyStore()
  const { users, loadUsers } = useOrgUserStore()
  // Draws the page again when the company's time zone arrives after its rows.
  const timeZone = useOrganizationTimeZone()

  const isManager = !isOperativeMode(user)
  const [tab, setTab] = useState<ManagerTab>('hub')
  const [talkSearch, setTalkSearch] = useState('')
  const [tradeFilter, setTradeFilter] = useState('All')

  const [showIssue, setShowIssue] = useState(false)
  const [issueTalkId, setIssueTalkId] = useState('')
  const [issueRecipients, setIssueRecipients] = useState<string[]>([])
  const [signAsIssuer, setSignAsIssuer] = useState(true)
  const [scheduleSignAsIssuer, setScheduleSignAsIssuer] = useState(true)
  const [openLibraryCategories, setOpenLibraryCategories] = useState<string[]>(['General'])
  const [showUploadTalk, setShowUploadTalk] = useState(false)
  const [blankTemplateOpen, setBlankTemplateOpen] = useState(false)
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadPurpose, setUploadPurpose] = useState('')
  const [uploadCategory, setUploadCategory] = useState('General')
  const [uploadTrades, setUploadTrades] = useState<string[]>([])
  const [uploadIsGeneral, setUploadIsGeneral] = useState(true)
  const [uploadKeyPoints, setUploadKeyPoints] = useState<string[]>([''])
  const [uploadTalkFile, setUploadTalkFile] = useState<File | null>(null)
  const [showScheduled, setShowScheduled] = useState(false)
  const [showAddRams, setShowAddRams] = useState(false)
  const [showAddOther, setShowAddOther] = useState(false)
  const [signIssue, setSignIssue] = useState<HSToolboxIssue | null>(null)
  const [trackIssue, setTrackIssue] = useState<HSToolboxIssue | null>(null)
  const [viewTalk, setViewTalk] = useState<HSToolboxTalk | null>(null)
  const [viewSignedIssue, setViewSignedIssue] = useState<HSToolboxIssue | null>(null)
  const [signatureB64, setSignatureB64] = useState<string | null>(null)
  const [readConfirmed, setReadConfirmed] = useState(false)
  const [signing, setSigning] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  const [ramsTitle, setRamsTitle] = useState('')
  const [ramsTrade, setRamsTrade] = useState('General')
  const [ramsFile, setRamsFile] = useState<File | null>(null)
  const [otherTitle, setOtherTitle] = useState('')
  const [otherTrade, setOtherTrade] = useState('General')
  const [otherCategory, setOtherCategory] = useState(TRADE_DOCUMENT)
  const [otherIssuable, setOtherIssuable] = useState(true)
  const [otherFile, setOtherFile] = useState<File | null>(null)
  const [ramsSearch, setRamsSearch] = useState('')
  const [otherSearch, setOtherSearch] = useState('')
  /** The form whose upload is running. It goes on when that form is closed, and only that form is held. */
  const [uploading, setUploading] = useState<false | 'talk' | 'rams' | 'other'>(false)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const onUploadProgress = (fraction: number) => setUploadProgress(fraction)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [extraRecipients, setExtraRecipients] = useState<string[]>([])
  const [showAddRecipients, setShowAddRecipients] = useState(false)
  const [reminding, setReminding] = useState(false)
  /** The question before a talk, or (`userId`) one person of it, is taken back. */
  const [takeBack, setTakeBack] = useState<{ issueId: string; scheduled: boolean; userId?: string } | null>(null)
  const [takingBack, setTakingBack] = useState(false)
  const [takeBackError, setTakeBackError] = useState<string | null>(null)
  /** The RAMS whose "Send for signatures" sheet is open, and who is chosen on it. */
  const [ramsToSign, setRamsToSign] = useState<HSRamsDocument | null>(null)
  const [ramsRecipients, setRamsRecipients] = useState<string[]>([])

  const [scheduleTalkId, setScheduleTalkId] = useState('')
  const [scheduleRecipients, setScheduleRecipients] = useState<string[]>([])
  // The date and time are the company's, wherever this browser is (rulebook `toolboxScheduleTime`).
  const [schedule, setSchedule] = useState(() => toolboxScheduleDefaults(Date.now(), organizationZoneOr()))
  const [issuing, setIssuing] = useState(false)
  /** Why the open Issue, Schedule or Send sheet did not save. */
  const [issueError, setIssueError] = useState<string | null>(null)
  /** The Issue, Schedule or Send sheet that is open, so a save that ends after its sheet closed never speaks on the next. */
  const talkSheet = useRef<object | null>(null)
  // One issue id per opened sheet, made at the first press and kept for a retry, so a talk is never issued twice.
  const issueId = useRef('')
  const scheduleId = useRef('')
  const ramsIssueId = useRef('')
  // Who is booked on the job, for asking them to sign a RAMS (rulebook §39).
  const jobBookings = useJobBookings(organization?.id, project.id, ramsToSign !== null)
  const [platformTalks, setPlatformTalks] = useState<HSToolboxTalk[]>([])
  // The library loads once on mount, so it starts out loading.
  const [libraryLoading, setLibraryLoading] = useState(true)

  const bannerGradient = isOperativeMode(user)
    ? 'bg-linear-to-br/srgb from-[#19c4b3] to-[#0fae9e]'
    : 'bg-linear-to-br/srgb from-[#3f86ff] to-[#2563eb]'

  // Rulebook 1.9.0 §1: the job's health & safety documents are live while this section is open.
  useEffect(() => {
    if (!organization?.id) return
    load(organization.id, project.id, isSmallWorks)
    loadUsers(organization.id)
    return () => useHealthSafetyStore.getState().stopListening()
  }, [organization?.id, project.id, isSmallWorks, load, loadUsers])

  useEffect(() => {
    loadPlatformToolboxLibrary()
      .then(setPlatformTalks)
      .catch(() => setPlatformTalks([]))
      .finally(() => setLibraryLoading(false))
  }, [])

  const ramsChoices = useCallback(
    (input: ToolboxRecipientChoicesInput) =>
      jobBookings ? ramsRecipientChoices({ ...input, ...jobBookings }) : toolboxTalkRecipientChoices(input),
    [jobBookings]
  )

  const libraryTalks = useMemo(
    () => mergeToolboxTalkLibraries(platformTalks, data?.talks || []),
    [platformTalks, data?.talks]
  )

  const projectIssues = useMemo(
    () => (data?.issues || []).filter((i) => projectIdsMatch(i.projectId, project.id)),
    [data?.issues, project.id]
  )

  // One time for the Scheduled and Active lists and the hub's figures, so a figure always matches its list.
  const { scheduledIssues, activeIssues, issuesNowMs } = useMemo(() => {
    // eslint-disable-next-line react-hooks/purity -- compares publish times with the time these lists are recomputed, as before; a fixed or ticking clock would move talks between Scheduled and Active at different times
    const now = Date.now()
    return {
      scheduledIssues: projectIssues.filter((i) => issueIsScheduled(i, now)),
      activeIssues: projectIssues.filter((i) => !issueIsScheduled(i, now)),
      issuesNowMs: now,
    }
  }, [projectIssues])

  // Rulebook §1 (`personIdSet`): every id the signed-in person goes by (own, former invite and same-email ids), lower
  // case, so a toolbox talk signed on iPhone, under an older id or in another letter case still shows as theirs.
  const userAliasIds = useMemo(() => {
    if (!user) return [] as string[]
    const ids = new Set<string>([user.id, ...personIdSet(rulebookPerson(user, users), rulebookRoster(users))])
    for (const row of users) {
      if (row.email.trim().toLowerCase() === user.email.trim().toLowerCase()) ids.add(row.id)
    }
    return [...ids].map((id) => id.trim().toLowerCase()).filter(Boolean)
  }, [user, users])

  const myAssigned = useMemo(() => {
    if (!user || !data) return []
    return data.signatures
      .filter((sig) => userAliasIds.includes(sig.userId.trim().toLowerCase()))
      .map((sig) => {
        const issue = data.issues.find((i) => i.id === sig.issueId)
        if (!issue || !projectIdsMatch(issue.projectId, project.id)) return null
        // eslint-disable-next-line react-hooks/purity -- compares publish times with the time this list is recomputed, as before; a fixed or ticking clock would move talks between Scheduled and Active at different times
        if (issueIsScheduled(issue, Date.now())) return null
        return {
          issue,
          signature: sig,
          talk: talkOrRamsForIssue(issue, libraryTalks, data),
        }
      })
      .filter((e): e is NonNullable<typeof e> => e !== null)
  }, [data, user, project.id, libraryTalks, userAliasIds])
  // Rulebook `toolboxTalksToSign`: a talk is for its week ("W/C 7 Dec 2026"), RAMS were sent on a day ("Sent 7 Dec 2026").
  const myWhenTexts = useMemo(() => {
    const { assigned } = toolboxTalksToSign({
      issues: myAssigned.map(({ issue }) => ({
        id: issue.id,
        ramsDocumentId: issue.ramsDocumentId,
        weekCommencingMs: issue.weekCommencing.getTime(),
        issuedAtMs: issue.issuedAt.getTime(),
      })),
      signatures: myAssigned.map(({ signature }) => signature),
      personIds: userAliasIds,
      nowMs: issuesNowMs,
      timeZone,
    })
    return new Map(assigned.map((row) => [row.issueId, row.whenText]))
  }, [myAssigned, userAliasIds, issuesNowMs, timeZone])

  const filteredTalks = useMemo(
    () => filterToolboxTalks(libraryTalks, talkSearch, tradeFilter),
    [libraryTalks, talkSearch, tradeFilter]
  )

  const libraryGroups = useMemo(() => groupTalksByCategory(filteredTalks), [filteredTalks])

  const shownRams = useMemo(() => {
    const documents = data?.ramsDocuments ?? []
    const ids = new Set(healthSafetyDocumentSearch({ kind: 'rams', documents, search: ramsSearch }))
    return documents.filter((doc) => ids.has(doc.id))
  }, [data?.ramsDocuments, ramsSearch])
  const shownOther = useMemo(() => {
    const documents = data?.otherDocuments ?? []
    const ids = new Set(healthSafetyDocumentSearch({ kind: 'other', documents, search: otherSearch }))
    return documents.filter((doc) => ids.has(doc.id))
  }, [data?.otherDocuments, otherSearch])

  const tradeFilters = useMemo(() => talkTradeFilters(libraryTalks), [libraryTalks])

  // eslint-disable-next-line react-hooks/purity -- the button compares the chosen time with the time of this render, as before
  const scheduleAt = toolboxScheduleTime({ ...schedule, nowMs: Date.now(), timeZone: organizationZoneOr() })

  const hubStats = useMemo(
    () =>
      healthSafetyHubStats({
        issues: projectIssues.map((i) => ({ id: i.id, publishAtMs: i.publishAt?.getTime() })),
        signatures: data?.signatures,
        roster: rulebookRoster(users),
        ramsDocuments: data?.ramsDocuments,
        nowMs: issuesNowMs,
      }),
    [projectIssues, data?.signatures, data?.ramsDocuments, users, issuesNowMs]
  )

  const pendingForCurrentUser = (signatures: { userId: string; status: string }[]) =>
    signatures.find((signature) => userAliasIds.includes(signature.userId.trim().toLowerCase()) && signature.status !== 'signed')

  const signedForCurrentUser = (signatures: { userId: string; status: string }[]) =>
    signatures.find((signature) => userAliasIds.includes(signature.userId.trim().toLowerCase()) && signature.status === 'signed')

  const selectedIssueTalk = libraryTalks.find((talk) => talk.id === issueTalkId)
  const selectedScheduleTalk = libraryTalks.find((talk) => talk.id === scheduleTalkId)
  const signRams = signIssue && ramsForIssue(signIssue, data?.ramsDocuments ?? [])
  const signTalk =
    signIssue &&
    (signRams || libraryTalks.find((talk) => talk.id === signIssue.talkId) || data?.talks.find((talk) => talk.id === signIssue.talkId))

  const talkTitleFor = (talkId: string) =>
    ((data?.talks ?? []).find((talk) => talk.id === talkId) ?? libraryTalks.find((talk) => talk.id === talkId))?.title ?? ''

  const openTalkSheet = (show: (open: boolean) => void) => {
    talkSheet.current = {}
    issueId.current = ''
    scheduleId.current = ''
    setIssueError(null)
    setUploadError(null)
    show(true)
  }

  const closeTalkSheet = (show: (open: boolean) => void) => {
    talkSheet.current = null
    setIssueError(null)
    show(false)
  }

  /** Runs one save for the open sheet: it stays open with the reason when the save is refused or fails. */
  const sendTalk = async (save: () => Promise<string | null>, saved: () => void, what = 'The toolbox talk was') => {
    if (issuing) return
    const sheet = talkSheet.current
    const notSaved = (reason: string) => {
      // The sheet was closed while it saved: say so on the page, or nobody would know the talk was not sent.
      if (talkSheet.current === sheet) setIssueError(reason)
      else setUploadError(`${what} not sent: ${reason}`)
    }
    setIssuing(true)
    setIssueError(null)
    setUploadError(null)
    useHealthSafetyStore.setState({ notNotified: '' })
    try {
      const refusal = await save()
      if (refusal) notSaved(refusal)
      else if (!talkSheet.current || talkSheet.current === sheet) saved()
    } catch (err) {
      notSaved(plainErrorMessage(err, 'Could not send this talk. Please try again.'))
    } finally {
      setIssuing(false)
    }
  }

  const askTakeBack = (issueId: string, scheduled: boolean, userId?: string) => {
    setTakeBackError(null)
    // Asked at the press: a page left open past the talk's time still shows it as scheduled.
    const issue = projectIssues.find((row) => row.id === issueId)
    setTakeBack({ issueId, scheduled: scheduled && (!issue || issueIsScheduled(issue, Date.now())), userId })
  }

  const confirmTakeBack = async () => {
    if (!organization?.id || !takeBack || takingBack) return
    setTakingBack(true)
    setTakeBackError(null)
    try {
      const refusal = await takeBackToolboxTalk(organization.id, project.id, isSmallWorks, takeBack.issueId, takeBack.userId)
      setTakeBackError(refusal)
      if (refusal) return
      setTakeBack(null)
      if (!takeBack.userId) setTrackIssue(null)
    } catch (err) {
      // Firestore's own words are never shown.
      setTakeBackError(err instanceof Error && !('code' in err) ? err.message : TOOLBOX_TAKE_BACK_COPY.notSaved)
    } finally {
      setTakingBack(false)
    }
  }

  const submitIssue = async () => {
    const organizationId = organization?.id
    if (!organizationId || !user) return
    issueId.current ||= newUuid()
    await sendTalk(
      () =>
        issueToolboxTalk(
          organizationId,
          project.id,
          isSmallWorks,
          selectedIssueTalk,
          issueRecipients,
          { users, actor: user, siteName: project.siteName },
          { issueId: issueId.current, includeIssuer: signAsIssuer }
        ),
      () => {
        closeTalkSheet(setShowIssue)
        issueId.current = ''
        setIssueTalkId('')
        setIssueRecipients([])
        setSignAsIssuer(true)
      }
    )
  }

  const submitSchedule = async () => {
    const organizationId = organization?.id
    if (!organizationId || !user) return
    scheduleId.current ||= newUuid()
    await sendTalk(
      () =>
        issueToolboxTalk(
          organizationId,
          project.id,
          isSmallWorks,
          selectedScheduleTalk,
          scheduleRecipients,
          { users, actor: user, siteName: project.siteName },
          { issueId: scheduleId.current, includeIssuer: scheduleSignAsIssuer, scheduled: true, publishAtMs: scheduleAt.publishAtMs }
        ),
      () => {
        scheduleId.current = ''
        setScheduleTalkId('')
        setScheduleRecipients([])
        setScheduleSignAsIssuer(true)
        setSchedule(toolboxScheduleDefaults(Date.now(), organizationZoneOr()))
      }
    )
  }

  const submitAddRecipients = async (issue: HSToolboxIssue) => {
    const organizationId = organization?.id
    if (!organizationId || !user) return
    await sendTalk(
      () =>
        addRecipients(organizationId, project.id, isSmallWorks, issue.id, extraRecipients, {
          users,
          actor: user,
          talkTitle: resolveTalk(issue)?.title || talkTitleFor(issue.talkId),
          siteName: project.siteName,
        }),
      () => {
        closeTalkSheet(setShowAddRecipients)
        setExtraRecipients([])
      }
    )
  }

  const openSendRams = (rams: HSRamsDocument) => {
    ramsIssueId.current = ''
    setRamsRecipients([])
    openTalkSheet((open) => setRamsToSign(open ? rams : null))
  }

  const submitSendRams = async (rams: HSRamsDocument) => {
    const organizationId = organization?.id
    if (!organizationId || !user) return
    ramsIssueId.current ||= newUuid()
    await sendTalk(
      () =>
        sendRamsForSignatures(
          organizationId,
          project.id,
          isSmallWorks,
          rams.id,
          ramsRecipients,
          { users, actor: user, siteName: project.siteName },
          ramsIssueId.current
        ),
      () => {
        closeTalkSheet(() => setRamsToSign(null))
        ramsIssueId.current = ''
        setRamsRecipients([])
      },
      'The RAMS was'
    )
  }

  const submitUploadTalk = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id || !uploadTitle.trim()) return
    // Enter sends the form too, and another form's upload may still be running.
    if (uploading) return
    setUploading('talk')
    setUploadProgress(null)
    setUploadError(null)
    try {
      let fileURL: string | undefined
      if (uploadTalkFile) {
        const prepared = await prepareClientUpload(uploadTalkFile, 'work')
        if (prepared.error) throw new Error(prepared.error)
        const path = healthSafetyFilePath(organization.id, project.id, 'talks', prepared.file.name)
        fileURL = await uploadHsFile(path, prepared.file, prepared.file.type, { onProgress: onUploadProgress })
      }
      await addToolboxTalk(organization.id, project.id, isSmallWorks, {
        title: uploadTitle,
        category: uploadCategory,
        general: uploadIsGeneral,
        trades: uploadTrades,
        purpose: uploadPurpose,
        keyPoints: uploadKeyPoints,
        fileURL,
      })
      setShowUploadTalk(false)
      setUploadTitle('')
      setUploadPurpose('')
      setUploadCategory('General')
      setUploadTrades([])
      setUploadIsGeneral(true)
      setUploadKeyPoints([''])
      setUploadTalkFile(null)
      setTab('library')
    } catch (err: unknown) {
      setUploadError(plainErrorMessage(err, 'Could not save toolbox talk'))
    } finally {
      setUploading(false)
    }
  }

  const submitSign = async () => {
    if (!organization?.id || !user || !signIssue || !signatureB64 || !readConfirmed) return
    setSigning(true)
    setUploadError(null)
    try {
      const aliasUserIds = users
        .filter((row) => row.email.trim().toLowerCase() === user.email.trim().toLowerCase())
        .map((row) => row.id)
      await signToolboxTalk(
        organization.id,
        project.id,
        isSmallWorks,
        signIssue.id,
        user.id,
        signatureB64,
        aliasUserIds
      )
      setSignIssue(null)
      setSignatureB64(null)
      setReadConfirmed(false)
    } catch (err: unknown) {
      setUploadError(plainErrorMessage(err, 'Could not save signature'))
    } finally {
      setSigning(false)
    }
  }

  const addRams = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id || !data || !ramsTitle.trim()) return
    // Enter sends the form too, and another form's upload may still be running.
    if (uploading) return
    setUploading('rams')
    setUploadProgress(null)
    setUploadError(null)
    try {
      let fileURL: string | undefined
      if (ramsFile) {
        const prepared = await prepareClientUpload(ramsFile, 'work')
        if (prepared.error) throw new Error(prepared.error)
        const path = healthSafetyFilePath(organization.id, project.id, 'rams', prepared.file.name)
        fileURL = await uploadHsFile(path, prepared.file, prepared.file.type, { onProgress: onUploadProgress })
      }
      await save(
        organization.id,
        project.id,
        isSmallWorks,
        withRamsDocument({
          id: newUuid(),
          title: ramsTitle,
          trade: ramsTrade,
          nowMs: Date.now(),
          fileURL,
          fileName: ramsFile?.name,
        })
      )
      setRamsTitle('')
      setRamsFile(null)
      setShowAddRams(false)
      setTab('rams')
    } catch (err: unknown) {
      setUploadError(plainErrorMessage(err, 'Could not upload RAMS'))
    } finally {
      setUploading(false)
    }
  }

  const addOther = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id || !data || !otherTitle.trim()) return
    // Enter sends the form too, and another form's upload may still be running.
    if (uploading) return
    setUploading('other')
    setUploadProgress(null)
    setUploadError(null)
    try {
      let fileURL: string | undefined
      if (otherFile) {
        const prepared = await prepareClientUpload(otherFile, 'work')
        if (prepared.error) throw new Error(prepared.error)
        const path = healthSafetyFilePath(organization.id, project.id, 'other', prepared.file.name)
        fileURL = await uploadHsFile(path, prepared.file, prepared.file.type, { onProgress: onUploadProgress })
      }
      await save(
        organization.id,
        project.id,
        isSmallWorks,
        withOtherDocument({
          id: newUuid(),
          title: otherTitle,
          trade: otherTrade,
          siteWide: otherCategory === SITE_WIDE_DOCUMENT,
          issuableToClient: otherIssuable,
          nowMs: Date.now(),
          fileURL,
          fileName: otherFile?.name,
        })
      )
      setOtherTitle('')
      setOtherCategory(TRADE_DOCUMENT)
      setOtherIssuable(true)
      setOtherFile(null)
      setShowAddOther(false)
      setTab('other')
    } catch (err: unknown) {
      setUploadError(plainErrorMessage(err, 'Could not add document'))
    } finally {
      setUploading(false)
    }
  }

  /** The open talk while it has not gone out yet, with the people who are on it now. */
  const scheduledTalk =
    trackIssue && issueIsScheduled(trackIssue, issuesNowMs) ? (projectIssues.find((issue) => issue.id === trackIssue.id) ?? trackIssue) : null
  const mayTakeBack = (issue: HSToolboxIssue) =>
    !issue.ramsDocumentId && toolboxTalkTakeBackRefusal({ issue: { id: issue.id }, signatures: data?.signatures ?? [], nowMs: issuesNowMs }) === null

  const resolveTalk = (issue: HSToolboxIssue) => (data ? talkOrRamsForIssue(issue, libraryTalks, data) : undefined)

  const handleDownloadTalk = (talk: HSToolboxTalk | undefined, issue?: HSToolboxIssue) => {
    setDownloadError(null)
    if (!talk) {
      setDownloadError('This toolbox talk could not be loaded.')
      return
    }
    if (isCustomUploadedTalk(talk) && talk.fileURL) {
      const fileRef = talk.fileURL
      void resolveStoredFileUrl(fileRef)
        .then((url) => downloadRemoteFile(url, customTalkDownloadName(fileRef, talk)))
        .catch(() => {
          setDownloadError('Could not download the toolbox talk PDF.')
        })
      return
    }
    const filename = toolboxTalkPdfFilename(talk)
    const projectLabel = issue ? project.jobNumber || project.siteName || 'Project' : 'Library talk'
    void buildToolboxTalkPdf({
      talk,
      issue,
      signatures: issue ? issueSignatures(data?.signatures || [], issue.id) : [],
      users,
      projectLabel,
    })
      .then((bytes) => downloadPdfFile(bytes, filename))
      .catch(() => setDownloadError('Could not download the toolbox talk PDF.'))
  }

  const openSign = (issue: HSToolboxIssue) => {
    setSignatureB64(null)
    setReadConfirmed(false)
    setSignIssue(issue)
  }

  const toggleUploadTrade = (trade: string) => {
    setUploadIsGeneral(false)
    setUploadTrades((prev) => (prev.includes(trade) ? prev.filter((item) => item !== trade) : [...prev, trade]))
  }

  const managerTabs: { id: ManagerTab; label: string }[] = isManager
    ? [
        { id: 'hub', label: 'Hub' },
        { id: 'library', label: 'Library' },
        { id: 'tracking', label: 'Tracking' },
        { id: 'rams', label: 'RAMS' },
        { id: 'other', label: 'Other' },
      ]
    : [
        { id: 'hub', label: 'Toolbox' },
        { id: 'rams', label: 'RAMS' },
        { id: 'other', label: 'Other' },
      ]

  if (loading && !data) return <LoadingSpinner />
  if (!data) return <EmptyState title="H&S unavailable" description="Could not load health & safety data." />

  return (
    <FeatureScreen>
      {(error || uploadError) && (
        <div className="mb-4">
          <ErrorBanner message={error || uploadError || ''} />
        </div>
      )}
      {notNotified && (
        <div className="mb-4" role="status">
          <Banner title={notNotified} />
        </div>
      )}

      {!(tab === 'tracking' && trackIssue) && (
      <div className={`mb-4 flex items-center gap-3.5 rounded-[20px] px-4 py-4 text-white shadow-lg ${bannerGradient}`}>
        <div className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-white/20">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
            />
          </svg>
        </div>
        <div>
          <p className="text-base font-bold">Health &amp; Safety</p>
          <p className="text-xs opacity-90">
            {project.jobNumber} · {project.siteName}
          </p>
        </div>
      </div>
      )}
      {!(tab === 'tracking' && trackIssue) && (
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-[13px] bg-[#e7ebf1] p-1">
        {managerTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setTrackIssue(null)
              setTab(item.id)
            }}
            className={`min-w-[72px] flex-1 rounded-[10px] py-2 text-xs font-bold transition-colors ${
              tab === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      )}

      {tab === 'hub' && (
        <div className="space-y-4">
          {isManager && (
            <div className="rounded-2xl bg-(--blue-t) px-4 py-3">
              <p className="text-sm font-semibold text-(--blue)">Manager access</p>
              <p className="text-xs text-(--blue)">Add, edit, issue &amp; track all H&amp;S records</p>
            </div>
          )}
          {myAssigned.length > 0 && (
            <div>
              <FeatureSectionLabel>My toolbox talks</FeatureSectionLabel>
              <div className="space-y-2">
                {myAssigned.map(({ issue, signature, talk }) => {
                  const pending = signature.status !== 'signed'
                  return (
                    <FeatureCard key={issue.id} className="flex items-center gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900">{talk?.title || 'Toolbox talk'}</p>
                        <p className="text-xs text-slate-500">{myWhenTexts.get(issue.id)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setViewTalk(
                              talk || {
                                id: issue.talkId,
                                title: 'Toolbox talk',
                                category: 'general',
                                isGeneral: true,
                                trades: [],
                                purpose: '',
                                keyPoints: [],
                                source: 'library',
                                status: 'approved',
                                version: 1,
                                updatedAt: new Date(),
                              }
                            )
                          }
                          className="inline-flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (pending) openSign(issue)
                            else setViewSignedIssue(issue)
                          }}
                          // Owner request 7 Dec: one width and height for "Sign now" and "Signed", so View lines up on every row.
                          className={`inline-flex h-8 min-w-[5.5rem] items-center justify-center rounded-xl px-3 text-xs font-bold ${
                            pending ? 'bg-[#0fae9e] text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {pending ? 'Sign now' : 'Signed'}
                        </button>
                      </div>
                    </FeatureCard>
                  )
                })}
              </div>
            </div>
          )}

          {isManager && (
            <>
              <FeatureSectionLabel>{isSmallWorks ? 'This small work' : 'This project'}</FeatureSectionLabel>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <FeatureCard className="p-3 text-center">
                  <p className="text-xl font-extrabold text-slate-900">{hubStats.talksIssued}</p>
                  <p className="text-[10px] text-slate-500">Talks issued</p>
                </FeatureCard>
                <FeatureCard className="p-3 text-center">
                  <p className="text-xl font-extrabold text-slate-900">
                    {hubStats.awaitingSignatures}
                  </p>
                  <p className="text-[10px] text-slate-500">Awaiting signatures</p>
                </FeatureCard>
                <FeatureCard className="p-3 text-center">
                  <p className="text-xl font-extrabold text-slate-900">{hubStats.ramsDocuments}</p>
                  <p className="text-[10px] text-slate-500">RAMS documents</p>
                </FeatureCard>
                <FeatureCard className="p-3 text-center">
                  <p className="text-xl font-extrabold text-slate-900">{hubStats.scheduledTalks}</p>
                  <p className="text-[10px] text-slate-500">Scheduled talks</p>
                </FeatureCard>
              </div>

              <FeatureSectionLabel>Quick actions</FeatureSectionLabel>
              <div className="space-y-2">
                <HubActionRow
                  title="Issue a toolbox talk"
                  subtitle="Open the library and pick a talk"
                  onClick={() => setTab('library')}
                />
                <HubActionRow
                  title="Upload a toolbox talk"
                  subtitle="Add your own talk to the library"
                  onClick={() => {
                    setTab('library')
                    setShowUploadTalk(true)
                  }}
                />
                <HubActionRow
                  title="Upload RAMS"
                  subtitle="Risk assessment and method statement"
                  onClick={() => {
                    setTab('rams')
                    setShowAddRams(true)
                  }}
                />
                <HubActionRow
                  title="Add H&S document"
                  subtitle="Policies, COSHH, permits and more"
                  onClick={() => {
                    setTab('other')
                    setShowAddOther(true)
                  }}
                />
                <HubActionRow
                  title="Schedule toolbox talk"
                  subtitle="Pick a talk, date, time and recipients"
                  onClick={() => openTalkSheet(setShowScheduled)}
                />
              </div>

              <FeatureSectionLabel>Browse</FeatureSectionLabel>
              <HubCard
                title="Toolbox library"
                subtitle="Search and issue talks"
                count={libraryTalks.length}
                countLabel="in library"
                iconBg="bg-[#e6f7f6]"
                iconColor="text-[#0fae9e]"
                iconPath="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                onClick={() => setTab('library')}
              />
              <HubCard
                title="Tracking"
                subtitle="Signature progress by issue"
                count={hubStats.awaitingSignatures}
                countLabel="awaiting"
                iconBg="bg-[#fdf2e0]"
                iconColor="text-[#e08a1e]"
                iconPath="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                onClick={() => setTab('tracking')}
              />
            </>
          )}

          {!isManager && myAssigned.length === 0 && (
            <EmptyState title="Nothing to sign" description="Toolbox talks issued to you will appear here." />
          )}
        </div>
      )}

      {tab === 'library' && isManager && (
        <div className="space-y-3">
          <HsSearchField value={talkSearch} onChange={setTalkSearch} placeholder="Search toolbox talks" />
          <HsChipRow chips={tradeFilters} selected={tradeFilter} onSelect={setTradeFilter} />
          <p className="px-1 text-[11px] text-slate-500">
            {filteredTalks.length} talks · {libraryTalks.length} in the master library
            {libraryLoading ? ' · updating' : ''}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setBlankTemplateOpen(true)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Download blank template
            </button>
            <button
              type="button"
              onClick={() => setShowUploadTalk(true)}
              className="rounded-xl border border-dashed border-[#2f73f0]/40 bg-[#e8f0ff] px-3 py-2.5 text-xs font-bold text-[#2f73f0]"
            >
              Upload your own
            </button>
          </div>
          {filteredTalks.length === 0 ? (
            <EmptyState title="No talks found" description="Search the library or upload a custom talk." />
          ) : (
            <FeatureCard>
              {libraryGroups.map((group) => {
                const open =
                  talkSearch.trim().length > 0 ||
                  tradeFilter !== 'All' ||
                  openLibraryCategories.includes(group.category)
                return (
                  <div key={group.category} className="border-t border-[#EEF1F5] first:border-t-0">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenLibraryCategories((current) =>
                          current.includes(group.category)
                            ? current.filter((item) => item !== group.category)
                            : [...current, group.category]
                        )
                      }
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left"
                    >
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{group.category}</span>
                      <span className="text-xs font-semibold text-slate-400">
                        {group.talks.length}
                        {open ? ' · hide' : ' · show'}
                      </span>
                    </button>
                    {open
                      ? group.talks.map((talk) => ({ talk, row: toolboxTalkPickerRow(talk) })).map(({ talk, row }) => (
                          <div
                            key={talk.id}
                            className="flex items-center justify-between gap-2 border-t border-[#EEF1F5] px-4 py-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900">{talk.title}</p>
                              {row.purpose.trim() ? <p className="text-xs text-slate-600">{row.purpose}</p> : null}
                              <p className="text-xs text-slate-500">
                                {talk.referenceCode ? `${talk.referenceCode} · ` : ''}
                                {group.category}
                                {talk.trades.length > 0 ? ` · ${talk.trades.join(', ')}` : ' · General'}
                              </p>
                              <span className="mt-1 flex gap-1">
                                <StatusPill label={row.statusText} tone={row.approved ? 'green' : 'amber'} />
                                {row.uploaded ? <StatusPill label={TOOLBOX_TALK_UPLOADED_TEXT} tone="purple" /> : null}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setViewTalk(talk)}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIssueTalkId(talk.id)
                                  setSignAsIssuer(true)
                                  openTalkSheet(setShowIssue)
                                }}
                                className="rounded-lg bg-[#2f73f0] px-3 py-1.5 text-xs font-bold text-white"
                              >
                                Issue
                              </button>
                            </div>
                          </div>
                        ))
                      : null}
                  </div>
                )
              })}
            </FeatureCard>
          )}
        </div>
      )}

      {tab === 'tracking' && isManager && (
        <div className="space-y-3">
          {scheduledTalk ? (
            <HsScheduledTalkDetail
              talk={resolveTalk(scheduledTalk)}
              whenText={`Scheduled for ${scheduledTalk.publishAt ? toolboxPublishTimeText(scheduledTalk.publishAt.getTime(), organizationZoneOr()) : ''}`}
              recipientUserIds={scheduledTalk.recipientUserIds}
              users={users}
              onBack={() => setTrackIssue(null)}
              onRemovePerson={(userId) => askTakeBack(scheduledTalk.id, true, userId)}
              onCancelTalk={() => askTakeBack(scheduledTalk.id, true)}
            />
          ) : trackIssue ? (
            <HsIssueDetail
              issue={trackIssue}
              talk={resolveTalk(trackIssue)}
              signatures={issueSignatures(data.signatures, trackIssue.id)}
              users={users}
              canSign={Boolean(pendingForCurrentUser(issueSignatures(data.signatures, trackIssue.id)))}
              canViewSigned={Boolean(signedForCurrentUser(issueSignatures(data.signatures, trackIssue.id)))}
              downloadError={downloadError}
              reminding={reminding}
              onBack={() => {
                setTrackIssue(null)
                setDownloadError(null)
              }}
              onView={() => {
                const talk = resolveTalk(trackIssue)
                setViewTalk(
                  talk || {
                    id: trackIssue.talkId,
                    title: 'Toolbox talk',
                    category: 'general',
                    isGeneral: true,
                    trades: [],
                    purpose: '',
                    keyPoints: [],
                    source: 'library',
                    status: 'approved',
                    version: 1,
                    updatedAt: new Date(),
                  }
                )
              }}
              onSign={() => {
                if (pendingForCurrentUser(issueSignatures(data.signatures, trackIssue.id))) {
                  openSign(trackIssue)
                  return
                }
                setViewSignedIssue(trackIssue)
              }}
              onDownload={() => handleDownloadTalk(resolveTalk(trackIssue), trackIssue)}
              onRemind={() => {
                if (!organization?.id) return
                setReminding(true)
                setUploadError(null)
                void remindPending(
                  organization.id,
                  project.id,
                  isSmallWorks,
                  trackIssue.id,
                  resolveTalk(trackIssue)?.title || 'Toolbox talk',
                  { actor: user, users }
                )
                  .catch((err) => setUploadError(plainErrorMessage(err, 'Could not send reminder')))
                  .finally(() => setReminding(false))
              }}
              onAddRecipients={() => {
                setExtraRecipients([])
                openTalkSheet(setShowAddRecipients)
              }}
              onRemove={mayTakeBack(trackIssue) ? () => askTakeBack(trackIssue.id, false) : undefined}
            />
          ) : (
            <>
          {scheduledIssues.length > 0 && (
            <div>
              <FeatureSectionLabel>Scheduled</FeatureSectionLabel>
              {scheduledIssues.map((issue) => {
                const talk = resolveTalk(issue)
                return (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => setTrackIssue(issue)}
                    className="card mb-2 flex w-full items-center gap-3 p-4 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{talk?.title || 'Toolbox talk'}</span>
                      <span className="block text-xs text-slate-500">
                        {(issue.publishAt && toolboxPublishTimeText(issue.publishAt.getTime(), organizationZoneOr(), { shortDay: true })) || 'Scheduled'} ·{' '}
                        {pluralize(issue.recipientUserIds.length, 'recipient')}
                      </span>
                    </span>
                    <ChevronRightIcon className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                )
              })}
            </div>
          )}
          {activeIssues.length === 0 ? (
            <EmptyState title="Nothing sent yet" description="Issue a toolbox talk from the library." />
          ) : (
            activeIssues.map((issue) => {
              const talk = resolveTalk(issue)
              const sigs = issueSignatures(data.signatures, issue.id)
              return (
                <HsTrackingIssueCard
                  key={issue.id}
                  title={talk?.title || 'Toolbox talk'}
                  reference={talk?.referenceCode}
                  issuedAt={issue.issuedAt}
                  weekCommencing={issue.ramsDocumentId ? null : issue.weekCommencing}
                  signatures={sigs}
                  recipientCount={issue.recipientUserIds.length}
                  onOpen={() => {
                    setDownloadError(null)
                    setTrackIssue(issue)
                  }}
                />
              )
            })
          )}
            </>
          )}
        </div>
      )}

      {tab === 'rams' && (
        <div className="space-y-4">
          <HsSearchField value={ramsSearch} onChange={setRamsSearch} placeholder={HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.rams.placeholder} />
          {isManager && (
            <button
              type="button"
              onClick={() => setShowAddRams(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#2f73f0]/40 bg-[#e8f0ff] py-2.5 text-sm font-semibold text-[#2f73f0]"
            >
              + Upload RAMS
            </button>
          )}
          <FeatureSectionLabel>RAMS documents</FeatureSectionLabel>
          {data.ramsDocuments.length === 0 ? (
            <EmptyState title="No RAMS yet" description="Upload RAMS for this job. You can add more than one copy." />
          ) : shownRams.length === 0 ? (
            <EmptyState
              title={HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.rams.emptyTitle}
              description={HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.rams.emptyMessage}
            />
          ) : (
            <FeatureCard>
              {shownRams.map((doc) => (
                <DocListRow
                  key={doc.id}
                  title={doc.title}
                  meta={`${doc.trade} · v${doc.version} · ${organizationTimeText(doc.uploadedAt, 'd MMM yyyy')}`}
                  status={ramsDocumentStatus(doc.status).text}
                  statusTone={ramsDocumentStatus(doc.status).active ? 'green' : 'amber'}
                  fileURL={doc.fileURL}
                  reportParentId={doc.id}
                  action={
                    isManager ? (
                      <button
                        type="button"
                        onClick={() => openSendRams(doc)}
                        className="rounded-lg bg-[#0fae9e] px-3 py-1.5 text-xs font-bold text-white"
                      >
                        {RAMS_SIGNATURE_COPY.button}
                      </button>
                    ) : null
                  }
                />
              ))}
            </FeatureCard>
          )}
        </div>
      )}

      {tab === 'other' && (
        <div className="space-y-4">
          <HsSearchField value={otherSearch} onChange={setOtherSearch} placeholder={HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.other.placeholder} />
          {isManager && (
            <button
              type="button"
              onClick={() => setShowAddOther(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#2f73f0]/40 bg-[#e8f0ff] py-2.5 text-sm font-semibold text-[#2f73f0]"
            >
              + Add Trade / Site Doc
            </button>
          )}
          <FeatureSectionLabel>Other documents</FeatureSectionLabel>
          {data.otherDocuments.length === 0 ? (
            <EmptyState title="No documents yet" description="Upload policies and supporting H&S files." />
          ) : shownOther.length === 0 ? (
            <EmptyState
              title={HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.other.emptyTitle}
              description={HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.other.emptyMessage}
            />
          ) : (
            <FeatureCard>
              {shownOther.map((doc) => (
                <DocListRow
                  key={doc.id}
                  title={doc.title}
                  meta={`${healthSafetyCategoryText(doc.category)}${doc.trade ? ` · ${doc.trade}` : ''} · ${organizationTimeText(doc.uploadedAt, 'd MMM yyyy')}`}
                  status={doc.issuableToClient ? HEALTH_SAFETY_ISSUABLE_TEXT : undefined}
                  statusTone={doc.issuableToClient ? 'blue' : undefined}
                  fileURL={doc.fileURL}
                  reportParentId={doc.id}
                />
              ))}
            </FeatureCard>
          )}
        </div>
      )}

      {showIssue && (
        <HsSheet
          title={TOOLBOX_ISSUE_COPY.issueTitle}
          onClose={() => closeTalkSheet(setShowIssue)}
          footer={
            <HsPrimaryButton
              onClick={() => void submitIssue()}
              disabled={issuing || !issueTalkId || (issueRecipients.length === 0 && !signAsIssuer)}
            >
              {TOOLBOX_ISSUE_COPY.issueNow}
            </HsPrimaryButton>
          }
        >
          {issueError && <ErrorBanner message={issueError} />}
          {selectedIssueTalk ? (
            <HsFieldCard>
              <p className="text-sm font-semibold text-slate-900">{selectedIssueTalk.title}</p>
              <p className="text-xs text-slate-500">
                {selectedIssueTalk.referenceCode ? `${selectedIssueTalk.referenceCode} · ` : ''}
                {selectedIssueTalk.category}
              </p>
            </HsFieldCard>
          ) : (
            <HsTalkPicker talks={libraryTalks} selectedId={issueTalkId} onSelect={setIssueTalkId} />
          )}
          <HsSectionLabel>Recipients</HsSectionLabel>
          <label className="flex items-start gap-3 rounded-2xl border border-[#EEF0F3] bg-white px-4 py-3">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[#0fae9e]"
              checked={signAsIssuer}
              onChange={(event) => setSignAsIssuer(event.target.checked)}
            />
            <span>
              <span className="block text-sm font-semibold text-slate-900">{TOOLBOX_ISSUE_COPY.signAsIssuer}</span>
              <span className="block text-[11px] text-slate-500">
                Add me as a recipient so I can preview, download the signed talk, and sign it myself.
              </span>
            </span>
          </label>
          <HsRecipientPicker users={users} selectedIds={issueRecipients} onChange={setIssueRecipients} />
        </HsSheet>
      )}

      {blankTemplateOpen ? (
        <div
          className="fixed inset-0 z-80 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={() => setBlankTemplateOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="blank-template-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="blank-template-title" className="text-lg font-bold text-slate-900">
              Download blank template
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              The Excel file matches the talk sheet. Fill the pale cells, save, print if you want, then upload it back into this job’s library.
            </p>
            <div className="mt-4 grid gap-2">
              <button
                type="button"
                className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white"
                onClick={() => {
                  handleDownloadTalk(blankToolboxTalkTemplate())
                  setBlankTemplateOpen(false)
                }}
              >
                PDF
              </button>
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800"
                onClick={() => {
                  downloadBlankTalkExcel()
                  setBlankTemplateOpen(false)
                }}
              >
                Excel
              </button>
              <button type="button" className="px-4 py-2 text-sm font-semibold text-slate-500" onClick={() => setBlankTemplateOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showUploadTalk && (
        <HsSheet
          title="Upload custom talk"
          onClose={() => setShowUploadTalk(false)}
          footer={
            <HsPrimaryButton
              type="submit"
              tone="blue"
              disabled={!uploadTitle.trim() || uploading !== false}
              onClick={() => {
                const form = document.getElementById('hs-upload-talk-form') as HTMLFormElement | null
                form?.requestSubmit()
              }}
            >
              {uploading ? (uploadProgress != null && uploadProgress > 0 ? `Uploading ${Math.min(99, Math.round(uploadProgress * 100))}%…` : 'Saving…') : 'Save to library'}
            </HsPrimaryButton>
          }
        >
          <HsHero title="Upload a custom talk" subtitle="It stays with this job’s library" tone="blue" />
          <form id="hs-upload-talk-form" inert={uploading === 'talk'} onSubmit={submitUploadTalk} className="space-y-4">
            <HsSectionLabel extra={<span className="text-[10px] font-medium text-[#A32D2D]">REQUIRED</span>}>
              Talk
            </HsSectionLabel>
            <HsFieldCard>
              <FormInput
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Talk title"
                required
              />
              <textarea
                value={uploadPurpose}
                onChange={(e) => setUploadPurpose(e.target.value)}
                placeholder="Purpose (optional)"
                rows={3}
                className="w-full resize-none bg-transparent text-sm text-slate-900 outline-hidden"
              />
            </HsFieldCard>
            <HsSectionLabel>Category</HsSectionLabel>
            <HsFieldCard>
              <FormInput
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                placeholder="General, electrical…"
              />
            </HsFieldCard>
            <HsSectionLabel>Trades</HsSectionLabel>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setUploadIsGeneral(true)
                  setUploadTrades([])
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  uploadIsGeneral ? 'bg-[#0fae9e] text-white' : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                General
              </button>
              {STAFF_TRADE_PRESETS.map((trade) => {
                const on = uploadTrades.includes(trade)
                return (
                  <button
                    key={trade}
                    type="button"
                    onClick={() => toggleUploadTrade(trade)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                      on ? 'bg-[#0fae9e] text-white' : 'border border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {trade}
                  </button>
                )
              })}
            </div>
            <HsSectionLabel extra={<span className="text-[11px] text-[#C5C9D2]">Optional</span>}>Key points</HsSectionLabel>
            <HsFieldCard>
              {uploadKeyPoints.map((point, index) => (
                <input
                  key={index}
                  value={point}
                  onChange={(e) =>
                    setUploadKeyPoints((prev) => prev.map((row, i) => (i === index ? e.target.value : row)))
                  }
                  placeholder={`Point ${index + 1}`}
                  className="w-full border-b border-[#EEF0F3] bg-transparent py-1.5 text-sm outline-hidden last:border-0"
                />
              ))}
              <button
                type="button"
                onClick={() => setUploadKeyPoints((prev) => [...prev, ''])}
                className="text-xs font-semibold text-(--blue)"
              >
                + Add point
              </button>
            </HsFieldCard>
            <HsFileButton
              file={uploadTalkFile}
              onChange={(file) => {
                // Rulebook 1.50.0 §24 (owner decision 15 Nov): only photos and PDFs are stored. A filled-in blank talk
                // Excel is read here to fill the fields above and is never uploaded; attach its PDF or a photo to store it.
                const isWorkbook = !!file && /\.xlsx?$/i.test(file.name)
                setUploadTalkFile(isWorkbook ? null : file)
                setUploadError(isWorkbook ? 'The Excel file filled in the fields above. It is not stored — choose a PDF or photo of the talk to attach one.' : null)
                if (!file) return
                void readBlankTalkFile(file).then((parsed) => {
                  if (!parsed) return
                  if (parsed.title) setUploadTitle(parsed.title)
                  if (parsed.category) setUploadCategory(canonicalTalkCategory(parsed.category))
                  if (parsed.trades) {
                    const trades = parsed.trades.split(',').map((trade) => trade.trim()).filter(Boolean)
                    setUploadTrades(trades)
                    setUploadIsGeneral(trades.length === 0)
                  }
                  if (parsed.purpose) setUploadPurpose(parsed.purpose)
                  if (parsed.keyPoints.length > 0) setUploadKeyPoints(parsed.keyPoints)
                })
              }}
              accept=".pdf,.xls,.xlsx,image/*"
              label="Choose PDF, photo or the filled-in Excel"
              hint="PDF or photo · up to 10 MB (an Excel only fills in the fields)"
            />
          </form>
        </HsSheet>
      )}

      {showScheduled && (
        <HsSheet
          wide
          title={TOOLBOX_ISSUE_COPY.scheduleTitle}
          onClose={() => closeTalkSheet(setShowScheduled)}
          footer={
            <HsPrimaryButton
              tone="blue"
              onClick={() => void submitSchedule()}
              disabled={
                issuing ||
                !scheduleTalkId ||
                (scheduleRecipients.length === 0 && !scheduleSignAsIssuer) ||
                scheduleAt.publishAtMs == null
              }
            >
              {scheduleAt.buttonText}
            </HsPrimaryButton>
          }
        >
          {issueError && <ErrorBanner message={issueError} />}
          <HsHero title="Schedule a toolbox talk" subtitle="Set the date, time and who should receive it" tone="blue" />
          <HsSectionLabel>Talk</HsSectionLabel>
          <HsTalkPicker talks={libraryTalks} selectedId={scheduleTalkId} onSelect={setScheduleTalkId} />
          {selectedScheduleTalk && (
            <p className="px-1 text-[11px] text-slate-500">
              Selected: {selectedScheduleTalk.title}
              {selectedScheduleTalk.trades.length > 0 ? ` · ${selectedScheduleTalk.trades.join(', ')}` : ''}
            </p>
          )}
          <HsSectionLabel extra={<span className="text-[10px] font-medium text-[#A32D2D]">REQUIRED</span>}>
            Date and time
          </HsSectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <HsFieldCard>
              <p className="text-[11px] font-semibold uppercase text-slate-400">Date</p>
              <input
                aria-label="Date"
                type="date"
                value={schedule.dayKey}
                onChange={(e) => setSchedule({ ...schedule, dayKey: e.target.value })}
                className="w-full bg-transparent text-sm font-medium text-slate-900 outline-hidden"
              />
            </HsFieldCard>
            <HsFieldCard>
              <p className="text-[11px] font-semibold uppercase text-slate-400">Time</p>
              <input
                aria-label="Time"
                type="time"
                value={schedule.time}
                onChange={(e) => setSchedule({ ...schedule, time: e.target.value })}
                className="w-full bg-transparent text-sm font-medium text-slate-900 outline-hidden"
              />
            </HsFieldCard>
          </div>
          {scheduleAt.goesLiveText && <p className="px-1 text-[11px] text-slate-500">{scheduleAt.goesLiveText}</p>}
          <HsSectionLabel>Recipients</HsSectionLabel>
          <label className="flex items-start gap-3 rounded-2xl border border-[#EEF0F3] bg-white px-4 py-3">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[#0fae9e]"
              checked={scheduleSignAsIssuer}
              onChange={(event) => setScheduleSignAsIssuer(event.target.checked)}
            />
            <span>
              <span className="block text-sm font-semibold text-slate-900">{TOOLBOX_ISSUE_COPY.signAsIssuer}</span>
              <span className="block text-[11px] text-slate-500">
                Include me on the sign-off sheet when this talk goes live.
              </span>
            </span>
          </label>
          <HsRecipientPicker users={users} selectedIds={scheduleRecipients} onChange={setScheduleRecipients} />
          {scheduledIssues.length > 0 && (
            <div>
              <HsSectionLabel>Already scheduled · {scheduledIssues.length}</HsSectionLabel>
              <FeatureCard>
                {scheduledIssues.map((issue) => (
                  <div key={issue.id} className="border-t border-[#EEF1F5] px-4 py-3 first:border-t-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {resolveTalk(issue)?.title || 'Toolbox talk'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {(issue.publishAt && toolboxPublishTimeText(issue.publishAt.getTime(), organizationZoneOr(), { shortDay: true })) || '—'} ·{' '}
                      {pluralize(issue.recipientUserIds.length, 'recipient')}
                    </p>
                  </div>
                ))}
              </FeatureCard>
            </div>
          )}
        </HsSheet>
      )}

      {showAddRams && (
        <HsSheet
          title="Upload RAMS"
          onClose={() => setShowAddRams(false)}
          footer={
            <HsPrimaryButton
              type="submit"
              tone="blue"
              disabled={!ramsTitle.trim() || uploading !== false}
              onClick={() => {
                const form = document.getElementById('hs-upload-rams-form') as HTMLFormElement | null
                form?.requestSubmit()
              }}
            >
              {uploading ? (uploadProgress != null && uploadProgress > 0 ? `Uploading ${Math.min(99, Math.round(uploadProgress * 100))}%…` : 'Uploading…') : 'Upload RAMS'}
            </HsPrimaryButton>
          }
        >
          <HsHero title="Upload RAMS" subtitle="You can add more than one copy for this job" tone="blue" />
          <form id="hs-upload-rams-form" inert={uploading === 'rams'} onSubmit={addRams} className="space-y-4">
            <HsSectionLabel extra={<span className="text-[10px] font-medium text-[#A32D2D]">REQUIRED</span>}>
              Title
            </HsSectionLabel>
            <HsFieldCard>
              <FormInput
                value={ramsTitle}
                onChange={(e) => setRamsTitle(e.target.value)}
                placeholder="RAMS title"
                required
              />
            </HsFieldCard>
            <HsSectionLabel>Trade</HsSectionLabel>
            <HsChipRow chips={RAMS_TRADES} selected={ramsTrade} onSelect={setRamsTrade} />
            <HsFileButton file={ramsFile} onChange={setRamsFile} />
          </form>
        </HsSheet>
      )}

      {showAddOther && (
        <HsSheet
          title="Add Trade / Site Doc"
          onClose={() => setShowAddOther(false)}
          footer={
            <HsPrimaryButton
              type="submit"
              tone="blue"
              disabled={!otherTitle.trim() || uploading !== false}
              onClick={() => {
                const form = document.getElementById('hs-upload-other-form') as HTMLFormElement | null
                form?.requestSubmit()
              }}
            >
              {uploading ? (uploadProgress != null && uploadProgress > 0 ? `Uploading ${Math.min(99, Math.round(uploadProgress * 100))}%…` : 'Uploading…') : 'Add document'}
            </HsPrimaryButton>
          }
        >
          <HsHero title="Add Trade / Site Doc" subtitle="Policies, COSHH, permits and supporting files" tone="blue" />
          <form id="hs-upload-other-form" inert={uploading === 'other'} onSubmit={addOther} className="space-y-4">
            <HsSectionLabel>Trade</HsSectionLabel>
            <HsChipRow chips={RAMS_TRADES} selected={otherTrade} onSelect={setOtherTrade} />
            <HsSectionLabel>Category</HsSectionLabel>
            <HsChipRow chips={[TRADE_DOCUMENT, SITE_WIDE_DOCUMENT]} selected={otherCategory} onSelect={setOtherCategory} />
            <HsSectionLabel extra={<span className="text-[10px] font-medium text-[#A32D2D]">REQUIRED</span>}>
              Title
            </HsSectionLabel>
            <HsFieldCard>
              <FormInput
                value={otherTitle}
                onChange={(e) => setOtherTitle(e.target.value)}
                placeholder="Document title"
                required
              />
            </HsFieldCard>
            <label className="flex items-center gap-3 rounded-2xl border border-[#EEF0F3] bg-white px-4 py-3">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#0fae9e]"
                checked={otherIssuable}
                onChange={(event) => setOtherIssuable(event.target.checked)}
              />
              <span className="text-sm font-semibold text-slate-900">{HEALTH_SAFETY_ISSUABLE_TEXT}</span>
            </label>
            <HsFileButton file={otherFile} onChange={setOtherFile} />
          </form>
        </HsSheet>
      )}

      <ConfirmDialog
        open={takeBack !== null}
        title={
          takeBack?.userId
            ? TOOLBOX_TAKE_BACK_COPY.personQuestion
            : takeBack?.scheduled
              ? TOOLBOX_TAKE_BACK_COPY.cancelQuestion
              : TOOLBOX_TAKE_BACK_COPY.removeQuestion
        }
        body={
          takeBack?.userId
            ? `${hsPersonName(users, takeBack.userId)} ${TOOLBOX_TAKE_BACK_COPY.personText}`
            : takeBack?.scheduled
              ? TOOLBOX_TAKE_BACK_COPY.cancelText
              : TOOLBOX_TAKE_BACK_COPY.removeText
        }
        confirm={takeBack?.scheduled && !takeBack.userId ? TOOLBOX_TAKE_BACK_COPY.cancelTalk : TOOLBOX_TAKE_BACK_COPY.remove}
        cancel={TOOLBOX_TAKE_BACK_COPY.keep}
        danger
        busy={takingBack}
        error={takeBackError}
        onConfirm={() => void confirmTakeBack()}
        // Not while it is being saved, or a talk somebody chose to keep would still go.
        onCancel={() => !takingBack && setTakeBack(null)}
      />

      {showAddRecipients && trackIssue && (
        <HsSheet
          title={TOOLBOX_ISSUE_COPY.addTitle}
          onClose={() => closeTalkSheet(setShowAddRecipients)}
          footer={
            <HsPrimaryButton
              // Disabled until the save resolves, so a double click never sends the added people two notices.
              disabled={extraRecipients.length === 0 || issuing}
              onClick={() => void submitAddRecipients(trackIssue)}
            >
              {issuing ? 'Adding…' : TOOLBOX_ISSUE_COPY.addRecipients}
            </HsPrimaryButton>
          }
        >
          {issueError && <ErrorBanner message={issueError} />}
          <HsSectionLabel>{TOOLBOX_ISSUE_COPY.addHeading}</HsSectionLabel>
          <HsRecipientPicker
            users={users}
            alreadySentUserIds={trackIssue.recipientUserIds}
            selectedIds={extraRecipients}
            onChange={setExtraRecipients}
          />
        </HsSheet>
      )}

      {ramsToSign && (
        <HsSheet
          title={RAMS_SIGNATURE_COPY.button}
          onClose={() => closeTalkSheet(() => setRamsToSign(null))}
          footer={
            <HsPrimaryButton
              disabled={ramsRecipients.length === 0 || issuing}
              onClick={() => void submitSendRams(ramsToSign)}
            >
              {issuing ? 'Sending…' : RAMS_SIGNATURE_COPY.button}
            </HsPrimaryButton>
          }
        >
          {issueError && <ErrorBanner message={issueError} />}
          <HsFieldCard>
            <p className="text-sm font-semibold text-slate-900">{ramsToSign.title}</p>
            <p className="text-xs text-slate-500">
              {ramsToSign.trade} · v{ramsToSign.version}
            </p>
          </HsFieldCard>
          <HsSectionLabel>{RAMS_SIGNATURE_COPY.heading}</HsSectionLabel>
          <p className="px-1 text-xs text-slate-500">{RAMS_SIGNATURE_COPY.intro}</p>
          <HsRecipientPicker
            users={users}
            alreadySentUserIds={ramsSignatureRequest(data.issues, ramsToSign.id)?.recipientUserIds}
            selectedIds={ramsRecipients}
            onChange={setRamsRecipients}
            choicesFor={ramsChoices}
          />
        </HsSheet>
      )}

      {viewTalk && (
        <HsSheet
          wide
          title="Toolbox talk"
          onClose={() => setViewTalk(null)}
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleDownloadTalk(viewTalk, trackIssue || undefined)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700"
              >
                Download talk
              </button>
              <HsPrimaryButton onClick={() => setViewTalk(null)}>Done</HsPrimaryButton>
            </div>
          }
        >
          <HsTalkBody
            talk={viewTalk}
            issue={trackIssue}
            signatures={trackIssue ? issueSignatures(data.signatures, trackIssue.id) : []}
            users={users}
            projectLabel={trackIssue ? project.jobNumber || project.siteName || 'Project' : 'Library talk'}
          />
          {downloadError ? <p className="text-sm font-semibold text-[#A32D2D]">{downloadError}</p> : null}
        </HsSheet>
      )}

      {viewSignedIssue && (
        <HsSheet
          wide
          title="Signed talk"
          onClose={() => setViewSignedIssue(null)}
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleDownloadTalk(resolveTalk(viewSignedIssue), viewSignedIssue)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700"
              >
                Download talk
              </button>
              <HsPrimaryButton onClick={() => setViewSignedIssue(null)}>Done</HsPrimaryButton>
            </div>
          }
        >
          <HsSignedTalkBody
            talk={resolveTalk(viewSignedIssue)}
            issue={viewSignedIssue}
            signatures={issueSignatures(data.signatures, viewSignedIssue.id)}
            users={users}
            projectLabel={project.jobNumber || project.siteName || 'Project'}
          />
        </HsSheet>
      )}

      {signIssue && (
        <HsSheet
          title="Sign toolbox talk"
          onClose={() => {
            setSignIssue(null)
            setSignatureB64(null)
            setReadConfirmed(false)
          }}
          footer={
            <HsPrimaryButton
              disabled={!signatureB64 || !readConfirmed || signing}
              onClick={() => void submitSign()}
            >
              {signing ? 'Saving…' : 'Confirm signature'}
            </HsPrimaryButton>
          }
        >
          <p className="text-sm font-semibold text-slate-900">{signTalk?.title || 'Toolbox talk'}</p>
          {signRams?.fileURL ? (
            <StoredFileLink fileRef={signRams.fileURL} className="inline-flex text-sm font-semibold text-[#2F73F0] hover:underline">
              Preview RAMS
            </StoredFileLink>
          ) : null}
          {signTalk?.purpose ? <p className="text-sm text-slate-600">{signTalk.purpose}</p> : null}
          {signTalk && signTalk.keyPoints.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
              {signTalk.keyPoints.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}
          <label className="flex items-start gap-2 rounded-2xl border border-[#EEF0F3] bg-white p-3 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={readConfirmed}
              onChange={(e) => setReadConfirmed(e.target.checked)}
            />
            {signRams ? 'I have read and understood this RAMS' : 'I have read this toolbox talk and understand the control points.'}
          </label>
          <SignaturePad onChange={setSignatureB64} />
        </HsSheet>
      )}
    </FeatureScreen>
  )
}
