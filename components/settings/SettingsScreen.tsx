'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import { updatePassword, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth'
import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useUserStore } from '@/lib/stores/userStore'
import { confirmChosenSignOut } from '@/lib/siteAudit/siteAuditSignOut'
import { uploadFile, profilePhotoPath } from '@/lib/firebase/storageUtils'
import { PROFILE_PHOTO_ACCEPT, validateProfilePhotoFile } from '@/lib/settings/profilePhotoUpload'
import { ProfilePhotoCropModal } from '@/components/settings/ProfilePhotoCropModal'
import { prepareClientUpload } from '@/lib/security/stripPhotoLocation'
import { UserAvatar } from '@/components/users/UserAvatar'
import { canAccessOrganisationSettingsHub, hasAdminAccess } from '@/lib/navigation/menuPermissions'
import { staffAccountRole } from '@/lib/permissions'
import {
  canReviewFileReports,
  EMPLOYMENT_TYPE_NOT_SET_LABEL,
  employmentTypeLabel,
  employmentTypeOnDay,
  formatMoney,
  passwordPolicyError,
  rulebookVersionLabel,
  payePaydayBanner,
  SENSITIVE_VALUE_MAX,
} from '@/lib/canonical'
import { readStoredRates } from '@/lib/canonical/payRate'
import { memberDetailText } from '@/lib/canonical/memberDetails'
import { saveOwnDetails } from '@/lib/staff/ownDetailsSave'
import {
  MEMBER_NAMES_COLLECTION,
  memberNameEditPlan,
  memberNameValidationError,
  memberNameWriteFields,
  profileSaveStepFailedText,
} from '@/lib/canonical'
import { typeNotChosen } from '@/lib/pay/organizationPayUser'
import { useOwnPayUser } from '@/lib/pay/useOwnPayUser'
import { loadTaxIds, saveTaxIds } from '@/lib/sensitiveProfile/taxIdsService'
import { TAX_IDS_NOT_LOADED_MESSAGE } from '@/lib/sensitiveProfile/taxIdsForm'
import { useOrganizationCurrency, useOrganizationDocument, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { loginPathForResetEmail } from '@/lib/auth/emailAction'
import {
  SectionLabel,
  SettingsCard,
  SettingsRow,
  SaveButton,
  SuccessBanner,
  FormField,
  Input,
  Select,
  Textarea,
  PanelHeader,
  SaveBar,
} from '@/components/settings/primitives'
import { displayOrganizationName } from '@/lib/settings/organizationSettings'
import { settingsDraftIsDirty } from '@/lib/settings/settingsDirty'
import { useSettingsDirty, useSettingsLeave } from '@/components/settings/SettingsDirty'
import { PasskeysSection } from '@/components/settings/PasskeysSection'
import { PASSKEYS_REMOVED_NOTICE, reportPasswordChanged } from '@/lib/auth/passkeys/passkeyClient'
import { OrganisationHubPanel, type OrganisationHubDestination } from '@/components/settings/panels/OrganisationHubPanel'
import { WarningsPanel } from '@/components/settings/panels/WarningsPanel'
import { MaterialCutOffPanel } from '@/components/settings/panels/MaterialCutOffPanel'
import { PaymentRunsPanel } from '@/components/settings/panels/PaymentRunsPanel'
import { WorkingHoursPanel } from '@/components/settings/panels/WorkingHoursPanel'
import { AnnualLeaveDefaultsPanel } from '@/components/settings/panels/AnnualLeaveDefaultsPanel'
import { ScheduleOptionsPanel } from '@/components/settings/panels/ScheduleOptionsPanel'
import { CompanyDetailsPanel } from '@/components/settings/panels/CompanyDetailsPanel'
import { InsuranceAccreditationsPanel } from '@/components/settings/panels/InsuranceAccreditationsPanel'
import { BillingPanel } from '@/components/settings/panels/BillingPanel'
import { MyNotificationsPanel } from '@/components/settings/panels/MyNotificationsPanel'
import { ReportedFilesPanel } from '@/components/settings/panels/ReportedFilesPanel'
import { CompanyDataExportPanel } from '@/components/settings/panels/CompanyDataExportPanel'
import { canExportCompanyData } from '@/lib/companyExport/access'
import { SettingsChrome } from '@/components/settings/SettingsChrome'
import {
  PERSONAL_SETTINGS,
  visibleCompanySettings,
  settingsHrefForPanel,
  settingsPanelFromPath,
  type SettingsPanel,
} from '@/lib/settings/settingsNav'
import { openAnalyticsConsentSettings } from '@/lib/analytics/analyticsConsent'
import { DeleteAccountRow } from '@/components/settings/DeleteAccountDialog'
import { MyProfileFigures } from '@/components/settings/MyProfileFigures'
import { appVersionLabel } from '@/lib/app/appVersion'
import { SoundsSettingRow } from '@/components/settings/SoundsSettingRow'

// ─── Subpanels ────────────────────────────────────────────────────────────────
type Panel = SettingsPanel

const ORGANISATION_HUB_PANELS: Panel[] = [
  'organisation',
  'company-details',
  'insurance-accreditations',
  'working-hours',
  'annual-leave-defaults',
  'schedule-options',
  'warnings',
  'material-cutoff',
  'payment-runs',
  'roles',
  'billing',
  'reported-files',
  'company-export',
]

function isOrganisationHubPanel(panel: Panel): boolean {
  return ORGANISATION_HUB_PANELS.includes(panel)
}

// ─── Profile Panel ────────────────────────────────────────────────────────────
function ProfilePanel({ onBack }: { onBack: () => void }) {
  const { user, organization } = useAuthStore()
  const requestLeave = useSettingsLeave()
  const [firstName, setFirstName] = useState(user?.firstName || '')
  const [surname, setSurname] = useState(user?.surname || '')
  const [mobile, setMobile] = useState(user?.mobileNumber || '')
  const [vatNumber, setVatNumber] = useState('')
  const [utrNumber, setUtrNumber] = useState('')
  const [taxIdsState, setTaxIdsState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [baseline, setBaseline] = useState(() =>
    JSON.stringify({
      firstName: user?.firstName || '',
      surname: user?.surname || '',
      mobile: user?.mobileNumber || '',
      vatNumber: '',
      utrNumber: '',
    })
  )
  // Somebody visiting: this company's record of them can come after the page opened, or be another company's next.
  const details = user?.detailsHere
  const [mobileOf, setMobileOf] = useState(details)
  if (mobileOf !== details) {
    setMobileOf(details)
    setMobile(user?.mobileNumber || '')
    setBaseline((previous) => JSON.stringify({ ...(JSON.parse(previous) as Record<string, string>), mobile: user?.mobileNumber || '' }))
  }
  const currencyCode = useOrganizationCurrency()
  const timeZone = useOrganizationTimeZone()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [photoProgress, setPhotoProgress] = useState<number | null>(null)
  const [photoToCrop, setPhotoToCrop] = useState<File | null>(null)
  const snapshot = JSON.stringify({ firstName, surname, mobile, vatNumber, utrNumber })
  const dirty = settingsDraftIsDirty(baseline, snapshot)
  const userId = user?.id || ''
  // A new signed-in person starts a new tax-ID read (the effect below), so it shows "loading" from that render on.
  const [taxIdsUserId, setTaxIdsUserId] = useState(userId)
  if (taxIdsUserId !== userId) {
    setTaxIdsUserId(userId)
    if (userId) setTaxIdsState('loading')
  }

  // Billing details live in users/{uid}/private/taxIds (canonical sensitiveProfile), same as iOS.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const legacy = useAuthStore.getState().user
    loadTaxIds(userId, legacy ? { utrNumber: legacy.utrNumber, vatNumber: legacy.vatNumber } : null)
      .then((ids) => {
        if (cancelled) return
        setVatNumber(ids.vatNumber)
        setUtrNumber(ids.utrNumber)
        setBaseline((previous) => {
          const parsed = JSON.parse(previous) as Record<string, string>
          return JSON.stringify({ ...parsed, vatNumber: ids.vatNumber, utrNumber: ids.utrNumber })
        })
        setTaxIdsState('ready')
      })
      .catch(() => {
        if (!cancelled) setTaxIdsState('failed')
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  // Read-only pay and employment, from the rulebook: one basis only, and the employment type today. Pay strip: from
  // the person's own pay profile while `privatePay` is on (`useOwnPayUser`; own id, else a former id), never the
  // stripped users document; shown once that read has answered. Off: the session user, as before.
  const ownPay = useOwnPayUser()
  const payUser = ownPay.status === 'ready' ? ownPay.user : null
  const rates = readStoredRates(payUser ?? {})
  const rateRow =
    rates.payBasis === 'hourly' && rates.hourlyRate != null
      ? { label: 'Hourly rate', value: formatMoney(rates.hourlyRate, currencyCode) }
      : rates.dayRate != null
        ? { label: 'Day rate', value: formatMoney(rates.dayRate, currencyCode) }
        : rates.hourlyRate != null
          ? { label: 'Hourly rate', value: formatMoney(rates.hourlyRate, currencyCode) }
          : null
  const employmentToday = !payUser
    ? ''
    : typeNotChosen(organization?.id, payUser)
      ? EMPLOYMENT_TYPE_NOT_SET_LABEL
      : employmentTypeLabel(employmentTypeOnDay(payUser, new Date(), timeZone))
  useSettingsDirty(dirty)
  const orgName = displayOrganizationName(organization?.name)

  const save = async () => {
    if (!user?.id) return
    setSaving(true); setError('')
    try {
      const before = JSON.parse(baseline) as Record<string, string>
      const profileChanged =
        before.firstName !== firstName || before.surname !== surname || before.mobile !== mobile
      const taxIdsChanged =
        taxIdsState === 'ready' && (before.vatNumber !== vatNumber || before.utrNumber !== utrNumber)
      if (vatNumber.trim().length > SENSITIVE_VALUE_MAX || utrNumber.trim().length > SENSITIVE_VALUE_MAX) {
        throw new Error(`UTR and VAT numbers are ${SENSITIVE_VALUE_MAX} characters at most.`)
      }
      const mobileChanged = before.mobile !== mobile
      const nameChanged = before.firstName !== firstName || before.surname !== surname
      // Rulebook 1.82.0 §11 `memberNameEditPlan`: the name is always saved as this company's own name for them (its
      // entry); in the person's home organisation the users document's name changes as well (account emails and
      // older builds read it). No other company reads this edit.
      // Review of #442 (fail closed): before the users document has loaded its organisation is unknown, and then only
      // this company's entry is written, never the account name.
      const homeOrganizationId = useAuthStore.getState().currentUserDocument?.organizationId
      // Their mobile number is this company's own in a company that is not theirs (`memberDetailsWrites`).
      const companies = { userId: user.id, organizationId: organization?.id, homeOrganizationId: homeOrganizationId || user.homeOrganizationId }
      const namePlan = memberNameEditPlan({ organizationId: organization?.id, homeOrganizationId })
      if (nameChanged) {
        const nameError = memberNameValidationError({ firstName, surname })
        if (nameError) throw new Error(nameError)
        if (!namePlan.writeEntry) throw new Error('Open the company first, then change your name there.')
      }
      if (profileChanged) {
        const writeAccountName = namePlan.writeAccount && nameChanged
        const fields: Record<string, unknown> = {
          ...(mobileChanged ? { mobileNumber: mobile.trim() } : {}),
          ...(writeAccountName ? { firstName: firstName.trim(), surname: surname.trim() } : {}),
        }
        if (writeAccountName || mobileChanged) await saveOwnDetails({ ...companies, set: fields })
      }
      if (nameChanged && organization?.id && namePlan.writeEntry) {
        await setDoc(doc(db, 'organizations', organization.id, MEMBER_NAMES_COLLECTION, user.id), {
          ...memberNameWriteFields({ firstName, surname, writerUserId: user.id, platform: 'web' }),
          updatedAt: serverTimestamp(),
        })
      }
      // Rulebook 1.113.0 §11, §16 (owner 7 Dec: "its on their card as well as in their profile"): the name, phone and
      // trade just saved go onto the person's own Operatives row too (`linkedRosterRowProfileFields`, actor `self`).
      // The profile is saved either way; a failed copy is reported, never blocks the save.
      let rowCopyError = ''
      if (profileChanged && organization?.id) {
        const sessionUser = useAuthStore.getState().user ?? user
        try {
          const operativeStore = useOperativeStore.getState()
          await operativeStore.loadOperatives(organization.id)
          await useUserStore.getState().syncLinkedOperative(
            organization.id,
            {
              ...sessionUser,
              ...(nameChanged ? { firstName: firstName.trim(), surname: surname.trim() } : {}),
              ...(mobileChanged ? { mobileNumber: mobile.trim() } : {}),
            },
            useOperativeStore.getState().operatives,
            { actor: 'self', previousMobile: before.mobile }
          )
        } catch (e: unknown) {
          rowCopyError = profileSaveStepFailedText({ step: 'operativesRecord', actor: 'self', reason: plainErrorMessage(e, 'the server refused it.') })
        }
      }
      let taxIdsNow = { vatNumber: before.vatNumber, utrNumber: before.utrNumber }
      if (taxIdsChanged) {
        // Only the number that was changed is sent; the other stays as it is stored now.
        const savedIds = await saveTaxIds(user.id, {
          ...(before.vatNumber !== vatNumber ? { vatNumber: vatNumber.trim() } : {}),
          ...(before.utrNumber !== utrNumber ? { utrNumber: utrNumber.trim() } : {}),
        }, user.id)
        taxIdsNow = { vatNumber: savedIds.vatNumber, utrNumber: savedIds.utrNumber }
        setVatNumber(savedIds.vatNumber)
        setUtrNumber(savedIds.utrNumber)
      }
      const current = useAuthStore.getState().user
      if (current) {
        useAuthStore.setState({
          // 1.81.0: an organisation name reaches the session user through the live entries (`memberNamesLive`).
          user: {
            ...current,
            ...(namePlan.writeAccount ? { firstName: firstName.trim(), surname: surname.trim() } : {}),
            mobileNumber: mobile.trim(),
          },
        })
      }
      // Show the trimmed values that were written, so the form matches its saved snapshot.
      setFirstName(firstName.trim())
      setSurname(surname.trim())
      setMobile(mobile.trim())
      setBaseline(
        JSON.stringify({
          firstName: firstName.trim(),
          surname: surname.trim(),
          mobile: mobile.trim(),
          ...taxIdsNow,
        })
      )
      setSaved(true); setTimeout(() => setSaved(false), 3000)
      if (rowCopyError) setError(rowCopyError)
    } catch (e: unknown) { setError(plainErrorMessage(e, 'Save failed')) }
    finally { setSaving(false) }
  }

  const onPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !user?.id) return
    const validationError = validateProfilePhotoFile(file)
    if (validationError) {
      setError(validationError)
      return
    }
    setPhotoToCrop(file)
  }

  const uploadCroppedPhoto = async (file: File) => {
    if (!user?.id) return
    setPhotoToCrop(null)
    setUploadingPhoto(true)
    setPhotoProgress(null)
    setError('')
    try {
      if (!organization?.id) throw new Error('Missing organisation for profile photo')
      const prepared = await prepareClientUpload(file, 'profile')
      if (prepared.error) {
        setError(prepared.error)
        return
      }
      // 25 Nov: no overall time limit — uploadFile cancels only a stalled upload (60 s with nothing sent).
      const url = await uploadFile(
        profilePhotoPath(organization.id, user.id),
        prepared.file,
        prepared.file.type,
        { onProgress: (fraction) => setPhotoProgress(fraction) }
      )
      // The download URL carries the new object's token, so it differs from every older copy.
      // profilePhotoUpdatedAt tells other screens and iOS the photo changed.
      // In a company that is not their own it is this company's photo of them (`memberDetailsWrites`).
      await saveOwnDetails({
        userId: user.id,
        organizationId: organization.id,
        homeOrganizationId: useAuthStore.getState().currentUserDocument?.organizationId || user.homeOrganizationId,
        set: { profilePhotoURL: url },
        serverTimeFields: ['profilePhotoUpdatedAt'],
      })
      const current = useAuthStore.getState().user
      if (current) useAuthStore.setState({ user: { ...current, profilePhotoURL: url, profilePhotoUpdatedAt: new Date() } })
      setSaved(true)
      window.setTimeout(() => setSaved(false), 3000)
    } catch (e: unknown) {
      setError(plainErrorMessage(e, 'Could not upload photo'))
    } finally {
      setUploadingPhoto(false)
    }
  }

  return (
    <div className="space-y-5">
      <PanelHeader title="My profile" onBack={() => requestLeave(onBack)} />

      <div className="card pad">
        <p className="eyebrow" style={{ marginBottom: 12 }}>Profile image</p>
        <div className="flex items-center gap-4">
          {user ? <UserAvatar user={{ ...user, firstName, surname }} size={56} /> : (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-linear-to-br/srgb from-blue-500 to-indigo-600 text-xl font-bold text-white shrink-0">
              {(firstName[0] || '') + (surname[0] || '')}
            </div>
          )}
          <div className="flex-1">
            <p className="text-sm font-bold text-(--ink)">Profile photo</p>
            <p className="text-xs text-(--ink3)">Used across Home and Settings. Image only · max 2MB. The apps show the same photo.</p>
          </div>
          <label className={`btn sm ${uploadingPhoto ? 'opacity-50' : ''}`}>
            {uploadingPhoto ? (photoProgress != null && photoProgress > 0 ? `Uploading ${Math.min(99, Math.round(photoProgress * 100))}%…` : 'Uploading…') : 'Change photo'}
            <input
              type="file"
              accept={PROFILE_PHOTO_ACCEPT}
              className="sr-only"
              disabled={uploadingPhoto}
              onChange={onPhoto}
            />
          </label>
        </div>
      </div>
      {photoToCrop ? (
        <ProfilePhotoCropModal
          file={photoToCrop}
          onCancel={() => setPhotoToCrop(null)}
          onConfirm={(cropped) => void uploadCroppedPhoto(cropped)}
        />
      ) : null}

      {/* Fields */}
      <SettingsCard>
        <div className="px-4 py-3 space-y-1">
          <div className="flex items-center justify-between py-1"><span className="text-sm text-(--ink3)">Name</span><span className="text-sm font-semibold text-(--ink)">{user?.firstName} {user?.surname}</span></div>
          <div className="flex items-center justify-between py-1"><span className="text-sm text-(--ink3)">Email</span><span className="text-sm font-semibold text-(--ink)">{user?.email}</span></div>
          <div className="flex items-center justify-between py-1"><span className="text-sm text-(--ink3)">Organisation</span><span className="text-sm font-semibold text-(--ink)">{orgName}</span></div>
          {rateRow ? (
            <div className="flex items-center justify-between py-1"><span className="text-sm text-(--ink3)">{rateRow.label}</span><span className="text-sm font-semibold text-(--ink)">{rateRow.value}</span></div>
          ) : null}
          {employmentToday ? (
            <div className="flex items-center justify-between py-1"><span className="text-sm text-(--ink3)">Employment type</span><span className="text-sm font-semibold text-(--ink)">{employmentToday}</span></div>
          ) : null}
        </div>
      </SettingsCard>

      <MyProfileFigures />

      <div className="space-y-3 card pad">
        <FormField
          label="First name"
          hint={organization?.id ? `Your name in ${orgName || 'this company'} only. Your other companies keep theirs.` : undefined}
        ><Input value={firstName} onChange={e => setFirstName(e.target.value)} /></FormField>
        <FormField label="Surname"><Input value={surname} onChange={e => setSurname(e.target.value)} /></FormField>
        <FormField label="Mobile number"><Input value={mobile} onChange={e => setMobile(e.target.value)} type="tel" disabled={details != null && details !== 'loaded'} placeholder={details && memberDetailText('', details)} /></FormField>
      </div>

      <div className="space-y-3 card pad">
        <p className="eyebrow">Billing details</p>
        {taxIdsState === 'loading' ? (
          <p className="text-xs text-(--ink3)">Loading…</p>
        ) : taxIdsState === 'failed' ? (
          <p className="text-xs text-(--ink3)">{TAX_IDS_NOT_LOADED_MESSAGE}</p>
        ) : (
          <>
            <FormField label="VAT number">
              <Input
                value={vatNumber}
                onChange={e => setVatNumber(e.target.value)}
                placeholder="VAT number (if registered)"
                maxLength={SENSITIVE_VALUE_MAX}
                autoComplete="off"
              />
            </FormField>
            <FormField label="UTR number">
              <Input
                value={utrNumber}
                onChange={e => setUtrNumber(e.target.value)}
                placeholder="UTR number"
                maxLength={SENSITIVE_VALUE_MAX}
                autoComplete="off"
              />
            </FormField>
          </>
        )}
      </div>

      {saved && <SuccessBanner message="Profile updated." />}
      <SaveBar dirty={dirty} error={error}>
        <SaveButton saving={saving} saved={saved} dirty={dirty} onClick={save} />
      </SaveBar>
    </div>
  )
}

// ─── Password Panel ───────────────────────────────────────────────────────────
function PasswordPanel({ onBack }: { onBack: () => void }) {
  const { firebaseUser } = useAuthStore() as { firebaseUser: { email?: string | null } | null }
  const requestLeave = useSettingsLeave()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [passkeysRemoved, setPasskeysRemoved] = useState(false)
  const [passkeyListVersion, setPasskeyListVersion] = useState(0)
  const dirty = Boolean(current || next || confirm)
  useSettingsDirty(dirty)

  const changePassword = async () => {
    if (!firebaseUser?.email || !current || !next || next !== confirm) {
      setError(next !== confirm ? 'Passwords do not match' : 'Please fill all fields')
      return
    }
    const weak = passwordPolicyError(next, {
      developerAccount: loginPathForResetEmail(firebaseUser.email) === '/developer-login',
    })
    if (weak) {
      setError(weak)
      return
    }
    setSaving(true); setError('')
    try {
      const credential = EmailAuthProvider.credential(firebaseUser.email, current)
      await reauthenticateWithCredential(firebaseUser as Parameters<typeof reauthenticateWithCredential>[0], credential)
      await updatePassword(firebaseUser as Parameters<typeof updatePassword>[0], next)
      // Passkeys made before the change stop working; remove them now and say so (best effort).
      const removedPasskeys = await reportPasswordChanged({ signedIn: true })
      setPasskeysRemoved(Boolean(removedPasskeys && removedPasskeys > 0))
      setPasskeyListVersion((value) => value + 1)
      setSaved(true); setCurrent(''); setNext(''); setConfirm('')
      setTimeout(() => setSaved(false), 4000)
    } catch (e: unknown) { setError(plainErrorMessage(e, 'Failed to change password')) }
    finally { setSaving(false) }
  }

  return (
    <div className="space-y-5">
      <PanelHeader title="Sign-in & password" onBack={() => requestLeave(onBack)} />

      <div className="flex flex-col items-center gap-3 py-4">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-50">
          <svg className="h-8 w-8 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <div className="text-center">
          <h2 className="text-xl font-bold text-blue-600">Change password</h2>
          <p className="text-sm text-slate-500 mt-1">Enter your current password and choose a new one.</p>
        </div>
      </div>

      <div className="space-y-3 card pad">
        <FormField label="Current password">
          <div className="relative">
            <Input type={showCurrent ? 'text' : 'password'} value={current} onChange={e => setCurrent(e.target.value)} placeholder="Enter your current password" />
            <button type="button" aria-label={showCurrent ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" onClick={() => setShowCurrent(!showCurrent)}>
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={showCurrent ? 'M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21' : 'M15 12a3 3 0 11-6 0 3 3 0 016 0zm-3 9A9 9 0 103 12a9 9 0 0018 0z'} /></svg>
            </button>
          </div>
        </FormField>
        <FormField label="New password">
          <div className="relative">
            <Input type={showNew ? 'text' : 'password'} value={next} onChange={e => setNext(e.target.value)} placeholder="Enter your new password" />
            <button type="button" aria-label={showNew ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" onClick={() => setShowNew(!showNew)}>
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={showNew ? 'M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21' : 'M15 12a3 3 0 11-6 0 3 3 0 016 0zm-3 9A9 9 0 103 12a9 9 0 0018 0z'} /></svg>
            </button>
          </div>
        </FormField>
        <FormField label="Confirm new password">
          <Input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Confirm your new password" />
        </FormField>
      </div>

      {saved && <SuccessBanner message="Password changed successfully." />}
      {passkeysRemoved && <SuccessBanner message={PASSKEYS_REMOVED_NOTICE} />}
      <SaveBar dirty={dirty} hint={dirty ? 'Change your password, or leave to discard what you typed.' : 'Enter your current password and a new one.'} error={error}>
        <SaveButton
          saving={saving}
          saved={saved}
          dirty={dirty}
          label="Change password"
          onClick={changePassword}
        />
      </SaveBar>
      <PasskeysSection key={passkeyListVersion} />
    </div>
  )
}


// ─── Main Settings Page ───────────────────────────────────────────────────────
export default function SettingsScreen({ initialPanel = 'main' }: { initialPanel?: Panel }) {
  const router = useRouter()
  const pathname = usePathname()
  const { user, organization, signOut } = useAuthStore()
  const orgName = displayOrganizationName(organization?.name)
  const canAccessOrgHub = canAccessOrganisationSettingsHub(user)
  const canReviewReports = canReviewFileReports(staffAccountRole(user))
  const canExportData = canExportCompanyData(user, organization)
  const pathPanel = settingsPanelFromPath(pathname)
  const requestedPanel = pathPanel || initialPanel
  const safeInitialPanel =
    !canAccessOrgHub && isOrganisationHubPanel(requestedPanel) ? 'main' : requestedPanel
  const [panel, setPanel] = useState<Panel>(safeInitialPanel)
  const isAdmin = hasAdminAccess(user)
  // Rulebook 1.32.0 §4.5: the PAYE payday banner while none is set (admins only on Settings; they can set it).
  const { data: settingsOrgDocument, loaded: settingsOrgLoaded } = useOrganizationDocument()
  const paydayBanner = isAdmin ? payePaydayBanner({ organization: settingsOrgDocument, loaded: settingsOrgLoaded, viewerIsAdmin: true }) : null

  // A new address (or access change) opens its panel; done during render, not in an effect.
  const [shownInitialPanel, setShownInitialPanel] = useState(safeInitialPanel)
  if (shownInitialPanel !== safeInitialPanel) {
    setShownInitialPanel(safeInitialPanel)
    setPanel(safeInitialPanel)
  }

  if (!canAccessOrgHub && isOrganisationHubPanel(panel)) {
    setPanel('main')
  }

  const blockedOrgPanel = Boolean(user) && !canAccessOrgHub && isOrganisationHubPanel(requestedPanel)

  useEffect(() => {
    if (blockedOrgPanel) router.replace('/dashboard')
  }, [blockedOrgPanel, router])

  const rolesRedirect = panel === 'roles' && canAccessOrgHub
  useEffect(() => {
    if (rolesRedirect) router.replace('/dashboard/settings/users')
  }, [rolesRedirect, router])

  if (blockedOrgPanel) return null

  const goHub = () => router.push('/dashboard/settings')
  const wrap = (active: Panel, node: ReactNode) => (
    <SettingsChrome
      panel={active}
      canAccessCompany={canAccessOrgHub}
      canReviewReports={canReviewReports}
      canExportData={canExportData}
    >
      {node}
    </SettingsChrome>
  )

  if (panel === 'profile') return wrap('profile', <ProfilePanel onBack={goHub} />)
  if (panel === 'password') return wrap('password', <PasswordPanel onBack={goHub} />)
  if (panel === 'notifications') return wrap('notifications', <MyNotificationsPanel onBack={goHub} />)
  if (panel === 'organisation' && canAccessOrgHub) {
    return wrap(
      'company-details',
      <OrganisationHubPanel
        onBack={goHub}
        onNavigate={(destination: OrganisationHubDestination) =>
          router.push(settingsHrefForPanel(destination))
        }
      />
    )
  }
  if (panel === 'company-details' && canAccessOrgHub) {
    return wrap('company-details', <CompanyDetailsPanel onBack={goHub} />)
  }
  if (panel === 'insurance-accreditations' && canAccessOrgHub) {
    return wrap('insurance-accreditations', <InsuranceAccreditationsPanel onBack={() => router.push('/dashboard/settings/organisation')} />)
  }
  if (panel === 'working-hours' && canAccessOrgHub) {
    return wrap('working-hours', <WorkingHoursPanel onBack={goHub} />)
  }
  if (panel === 'annual-leave-defaults' && canAccessOrgHub) {
    return wrap('annual-leave-defaults', <AnnualLeaveDefaultsPanel onBack={goHub} />)
  }
  if (panel === 'schedule-options' && canAccessOrgHub) {
    return wrap('schedule-options', <ScheduleOptionsPanel onBack={goHub} />)
  }
  if (panel === 'warnings' && canAccessOrgHub) {
    const openedFromWarningsList = pathname === '/dashboard/settings/warnings'
    return wrap(
      'warnings',
      <WarningsPanel
        onBack={() => {
          if (openedFromWarningsList) router.push('/dashboard/warnings')
          else goHub()
        }}
      />
    )
  }
  if (panel === 'material-cutoff' && canAccessOrgHub) {
    return wrap('material-cutoff', <MaterialCutOffPanel onBack={goHub} />)
  }
  if (panel === 'payment-runs' && canAccessOrgHub) {
    return wrap('payment-runs', <PaymentRunsPanel onBack={goHub} />)
  }
  // Roles & permissions is Manage users (roles are set on each profile); see the redirect above.
  if (panel === 'roles') return null
  if (panel === 'billing' && canAccessOrgHub) return wrap('billing', <BillingPanel onBack={goHub} />)
  if (panel === 'reported-files' && canAccessOrgHub && canReviewReports) {
    return wrap('reported-files', <ReportedFilesPanel onBack={goHub} />)
  }
  if (panel === 'company-export' && canAccessOrgHub && canExportData) {
    return wrap('company-export', <CompanyDataExportPanel onBack={goHub} />)
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 pb-10">
      <div className="phead" data-hue="lib">
        <div className="badge-ico">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </div>
        <div>
          <h1>Settings</h1>
          <div className="sub">Personal, company-wide and support</div>
        </div>
      </div>

      {paydayBanner ? (
        <Link href="/dashboard/settings/payment-runs" className="banner block" data-hue="warn">
          {paydayBanner}
        </Link>
      ) : null}

      <section className="hero" style={{ padding: '22px 26px' }}>
        <div className="relative z-1 flex items-center gap-4">
          {user ? <UserAvatar user={user} size={72} /> : null}
          <div className="min-w-0 grow">
            <div className="big" style={{ fontSize: 26 }}>
              {user?.firstName} {user?.surname}
            </div>
            <div className="opacity-85">{orgName}</div>
            {isAdmin ? (
              <span className="mt-2 inline-flex pill" style={{ background: 'rgba(255,255,255,.18)', color: '#fff' }}>
                Admin
              </span>
            ) : null}
          </div>
          <Link href="/dashboard/settings/profile" className="btn hbtn solid">
            My profile
          </Link>
        </div>
      </section>

      <div className="grid g2">
        <section>
          <SectionLabel label="Personal" />
          <SettingsCard>
            <Link href="/dashboard/change-organisation">
              <SettingsRow
                icon="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                iconBg="bg-blue-50"
                iconColor="text-blue-600"
                label="Switch organisation"
                description={organization?.name?.trim() || (organization?.id || user?.organizationId ? '' : 'No organisation linked')}
                chevron
              />
            </Link>
            {PERSONAL_SETTINGS.map((item) => (
              <Link key={item.id} href={item.href}>
                <SettingsRow
                  icon={item.icon}
                  iconBg="bg-blue-50"
                  iconColor="text-blue-600"
                  label={item.label}
                  description={item.description}
                  chevron
                />
              </Link>
            ))}
            <SoundsSettingRow />
            <DeleteAccountRow />
          </SettingsCard>
        </section>

        {canAccessOrgHub ? (
          <section>
            <div className="row" style={{ margin: '0 6px 10px' }}>
              <SectionLabel label="Company-wide" />
              <span className="pill" data-hue="user">
                Admin only
              </span>
            </div>
            <SettingsCard>
              {visibleCompanySettings({ canReviewReports, canExportData }).map((item) => (
                <Link key={item.id} href={item.href}>
                  <SettingsRow
                    icon={item.icon}
                    iconBg="bg-blue-50"
                    iconColor="text-blue-600"
                    label={item.label}
                    description={item.description}
                    chevron
                  />
                </Link>
              ))}
            </SettingsCard>
            <p className="muted small" style={{ margin: '10px 6px' }}>
              These settings affect everyone in {orgName}.
            </p>
          </section>
        ) : null}
      </div>

      {/* Support & legal */}
      <SectionLabel label="Support & legal" />
      <SettingsCard>
        <Link href="/dashboard/help">
          <SettingsRow icon="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" iconBg="bg-emerald-50" iconColor="text-emerald-600" label="Help & support" description="Get in touch, browse FAQs" chevron />
        </Link>
        <Link href="/dashboard/privacy">
          <SettingsRow icon="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" iconBg="bg-slate-100" iconColor="text-slate-600" label="Privacy policy" description="Legal agreements" chevron />
        </Link>
        <SettingsRow
          icon="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
          iconBg="bg-slate-100"
          iconColor="text-slate-600"
          label="Cookie settings"
          description="Accept or reject first-party usage events"
          chevron
          onClick={() => openAnalyticsConsentSettings()}
        />
      </SettingsCard>

      {/* Sign out */}
      <SettingsCard>
        <button type="button" onClick={async () => { if (await confirmChosenSignOut(useAuthStore.getState().firebaseUser?.uid ?? useAuthStore.getState().user?.id)) await signOut() }}
          className="flex w-full items-center justify-center gap-2 px-4 py-4 text-(--red) hover:bg-(--red-t) transition-colors">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg>
          <span className="text-sm font-bold">Sign out</span>
        </button>
      </SettingsCard>

      <p className="text-center text-[11px] text-slate-400">{appVersionLabel(process.env.NEXT_PUBLIC_APP_VERSION)}</p>
      {/* Rulebook 1.32.0 §15: the rules version, shown to everyone. */}
      {rulebookVersionLabel(process.env.NEXT_PUBLIC_RULEBOOK_VERSION) ? (
        <p className="text-center text-[11px] text-slate-400">{rulebookVersionLabel(process.env.NEXT_PUBLIC_RULEBOOK_VERSION)}</p>
      ) : null}
    </div>
  )
}
