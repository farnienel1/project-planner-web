'use client'

import { formatPostcodeForDisplay, formatPostcodeForSave, postcodeInputValue } from '@/lib/maps/ukPostcode'
import { FormEvent, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { plainErrorMessage } from '@/lib/errors/plainError'
import { useAuthStore } from '@/lib/stores/authStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import type { Project } from '@/types'
import { DEFAULT_JOB_TYPES } from '@/types'
import { collectionJobTypeForName, followJobTypes } from '@/lib/jobTypes/jobTypesStorage'
import { dateFromDayKey, dayKey } from '@/lib/ios-parity/londonTime'
import { afterPrimaryWrite } from '@/lib/client/afterPrimaryWrite'
import { notifyClientCreated, notifyJobCreated } from '@/lib/notifications/companyActivity'
import type { ProjectSaveInput } from '@/lib/firebase/projectPayload'
import { emptyProjectCreateIdentity } from '@/lib/projects/projectCreateRules'
import { FormActions, FormInput, FormLabel, FormSelect, FormTextarea } from '@/components/forms/FormShell'
import { EmptyState } from '@/components/dashboard/PageShell'
import { canManageWorkCatalogue } from '@/lib/permissions'
import { userCanChangeJobManagers, userCanEditJob } from '@/lib/access/bookingAccess'
import { clientsListOrder, JOB_FORM_INCOMPLETE_MESSAGE, jobFormDefaultEndDay, jobFormRequiredProgress, jobManagerRequiredError, jobManagerUserIds, jobTypeStoredFields, personIdSet } from '@/lib/canonical'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { SitePinPickerSheet } from '@/components/site-map/SitePinPickerSheet'
import { rosterDocumentsFor, useOrgUserStore } from '@/lib/stores/siteAuditStore'
import {
  choiceIdForRoster,
  managerIdsMatch,
  projectManagerChoiceSelected,
  projectManagerChoices,
  projectManagerIdsWith,
  projectManagerIdsWithout,
  projectManagerSelectedEntries,
  projectManagerSelectionIds,
  stableManagerDocumentId,
} from '@/lib/projects/projectManagerChoices'
import { JobManagerPicker } from '@/components/projects/JobManagerPicker'
import {
  isPlausibleDayKey,
  parseBoundedLatitude,
  parseBoundedLongitude,
} from '@/lib/security/boundedValue'

type ProjectFormProps = {
  initial?: Project | null
  collection?: 'projects' | 'smallWorks'
  backHref: string
  onSaved: (id: string) => void
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

// Rulebook §1 / 1.31.0: job dates are organisation-zone day keys (`organizationTimeZone`), never Europe/London unless
// that is the organisation's zone.
function defaultProjectStart(timeZone: string): string {
  return dayKey(new Date(), timeZone)
}


export function ProjectForm({ initial, collection = 'projects', backHref, onSaved }: ProjectFormProps) {
  const { user, organization } = useAuthStore()
  const { clients, loadClients, saveProject, createClient } = useProjectStore()
  const { managers, loadManagers, saveManager } = useOperativeStore()
  const { users: foldedUsers, rosterDocuments, rosterDocumentsOrgId, rosterLoadedOrgId, loadUsers } = useOrgUserStore()
  // Rulebook 1.30.3: the job-manager rules read every users document, not the email-folded roster.
  // Nobody while the list held is still the one of the company open before (the picker says it is loading).
  const listIsOfThisCompany = rosterLoadedOrgId === organization?.id
  const users = useMemo(
    () => (listIsOfThisCompany ? rosterDocumentsFor({ users: foldedUsers, rosterDocuments, rosterDocumentsOrgId }, organization?.id) : []),
    [listIsOfThisCompany, foldedUsers, rosterDocuments, rosterDocumentsOrgId, organization?.id]
  )
  const timeZone = useOrganizationTimeZone()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [addingClient, setAddingClient] = useState(false)
  const [newClientError, setNewClientError] = useState<string | null>(null)
  // Rulebook 1.31.0: whether the manager list was changed in this form, and the ids removed (a stored manager the
  // form cannot show is kept unless the user removed them).
  const [managersTouched, setManagersTouched] = useState(false)
  const [removedManagerIds, setRemovedManagerIds] = useState<string[]>([])
  const [managerFieldError, setManagerFieldError] = useState(false)
  const [pinPickerOpen, setPinPickerOpen] = useState(false)
  const [newClientName, setNewClientName] = useState('')
  const managersFieldRef = useRef<HTMLDivElement>(null)
  // The job as this form opened it: the save diffs against it, so a field changed on another device while the
  // form was open (and not touched here) is not written back.
  const [openedJob, setOpenedJob] = useState<Project | null>(initial ?? null)
  if ((openedJob?.id ?? null) !== (initial?.id ?? null)) setOpenedJob(initial ?? null)

  const [jobTypes, setJobTypes] = useState<string[]>([...DEFAULT_JOB_TYPES])
  const blankIdentity = emptyProjectCreateIdentity()
  const [form, setForm] = useState({
    jobNumber: initial?.jobNumber || blankIdentity.jobNumber,
    siteName: initial?.siteName || blankIdentity.siteName,
    addressLine1: initial?.addressLine1 || '',
    addressLine2: initial?.addressLine2 || '',
    townCity: initial?.townCity || '',
    // Display only: "Sw1× 9Hr" reads "SW1X 9HR"; it is written only when this form is saved.
    postcode: formatPostcodeForDisplay(initial?.postcode),
    clientId: initial?.client?.id || '',
    startDate: initial?.startDate ? dayKey(new Date(initial.startDate), timeZone) : defaultProjectStart(timeZone),
    endDate: initial?.endDate ? dayKey(new Date(initial.endDate), timeZone) : jobFormDefaultEndDay(defaultProjectStart(timeZone), collection),
    jobType: initial
      ? collectionJobTypeForName(initial.customJobType || initial.jobType || 'CAT A', collection)
      : '',
    customJobType: initial ? initial.customJobType || initial.jobType || '' : '',
    managerIds: initial?.managerIds?.length ? initial.managerIds : initial?.managerId ? [initial.managerId] : [],
    description: initial?.description || '',
    notes: initial?.notes || '',
    isLive: initial?.isLive !== false,
    latitude: initial?.latitude?.toString() || '',
    longitude: initial?.longitude?.toString() || '',
    useMapPin:
      initial?.usesMapPinForLocation === true ||
      (initial?.usesMapPinForLocation !== false && initial?.latitude != null && initial?.longitude != null),
  })
  // The pin picker's starting values. Kept as one object while these fields stay the same, so a re-render of this form
  // (a store load finishing) does not restart the picker and lose an unsaved pin (review of #505).
  const pinPickerStart = useMemo(
    () => ({
      addressLine1: form.addressLine1,
      addressLine2: form.addressLine2,
      townCity: form.townCity,
      postcode: form.postcode,
      latitude: form.latitude ? Number(form.latitude) : undefined,
      longitude: form.longitude ? Number(form.longitude) : undefined,
    }),
    [form.addressLine1, form.addressLine2, form.townCity, form.postcode, form.latitude, form.longitude]
  )

  // The job's own type stays in the list even when no other job uses it.
  const showJobTypes = useEffectEvent((shown: string[]) => {
    const names = [...shown]
    if (initial?.customJobType && !names.includes(initial.customJobType)) {
      names.push(initial.customJobType)
    }
    if (initial?.jobType && !names.includes(initial.jobType)) names.push(initial.jobType)
    setJobTypes(names.sort((a, b) => a.localeCompare(b)))
  })

  useEffect(() => {
    if (organization?.id) {
      loadClients(organization.id)
      loadManagers(organization.id)
      loadUsers(organization.id)
    }
  }, [organization?.id, loadClients, loadManagers, loadUsers])

  // A type added or deleted on another device appears here while the form is open.
  const jobTypesOrganizationId = organization?.id
  useEffect(() => (jobTypesOrganizationId ? followJobTypes(jobTypesOrganizationId, (names) => showJobTypes(names)) : undefined), [jobTypesOrganizationId])

  const managerOptions = useMemo(
    () => projectManagerChoices(managers, users),
    [managers, users]
  )

  const selectedManagers = useMemo(
    () => projectManagerSelectedEntries(form.managerIds, managers, users),
    [form.managerIds, managers, users]
  )

  const setAddressField = (patch: Partial<Pick<typeof form, 'addressLine1' | 'addressLine2' | 'townCity' | 'postcode'>>) => {
    setForm((current) => ({
      ...current,
      ...patch,
      latitude: '',
      longitude: '',
      useMapPin: false,
    }))
  }

  const scrollToFirstError = () => {
    managersFieldRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const resolveManagerIds = async (): Promise<string[]> => {
    if (!organization?.id) return []
    const resolved: string[] = []

    for (const selectedId of form.managerIds) {
      if (!selectedId.startsWith('user:')) {
        resolved.push(selectedId)
        continue
      }

      const userId = selectedId.slice('user:'.length)
      const managerUser = users.find((entry) => entry.id === userId)
      if (!managerUser) continue

      const email = normalizeEmail(managerUser.email)
      const existing = managers.find((entry) => normalizeEmail(entry.email) === email)
      if (existing) {
        resolved.push(choiceIdForRoster(existing.id))
        continue
      }

      const rosterId = await saveManager(organization.id, {
        id: '',
        firstName: managerUser.firstName,
        lastName: managerUser.surname,
        email: managerUser.email,
        phone: managerUser.mobileNumber,
        isActive: true,
        organizationId: organization.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      resolved.push(rosterId)
    }

    return resolved
  }

  const requiredProgress = () =>
    jobFormRequiredProgress(
      {
        jobNumber: form.jobNumber,
        siteName: form.siteName,
        addressLine1: form.addressLine1,
        townCity: form.townCity,
        postcode: form.postcode,
        client: { id: form.clientId },
        managerIds: form.managerIds,
        startDay: form.startDate,
        endDay: form.endDate,
        useMapPin: form.useMapPin,
        latitude: parseBoundedLatitude(form.latitude),
        longitude: parseBoundedLongitude(form.longitude),
      },
      { collection, editing: Boolean(initial) }
    )

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id) return
    setError(null)
    setManagerFieldError(false)

    const creating = !initial
    if (!isPlausibleDayKey(form.startDate)) {
      setError('Enter a valid start date.')
      return
    }
    if (!isPlausibleDayKey(form.endDate)) {
      setError('Enter a valid end date.')
      return
    }
    if (form.startDate && form.endDate && form.endDate < form.startDate) {
      setError('End date must be on or after start date.')
      return
    }
    const pinLat = parseBoundedLatitude(form.latitude)
    const pinLng = parseBoundedLongitude(form.longitude)
    if (form.useMapPin && (form.latitude || form.longitude) && (pinLat == null || pinLng == null)) {
      setError('Map pin must be a real latitude and longitude.')
      return
    }
    // Rulebook 1.128.0 `jobFormRequiredProgress`: the seven required fields (a map pin stands for the address) and the
    // one message to show.
    const progress = requiredProgress()
    if (progress.firstError) {
      setError(progress.firstError)
      if (progress.missing.length === 1 && progress.missing[0] === 'managers') {
        setManagerFieldError(true)
        scrollToFirstError()
      }
      return
    }
    // 1.31.0: a job whose client id was derived from its client name (`jobClientId`, no stored client row) keeps that
    // client — before 1.31.0 web refused the save with "Please select a client".
    const client =
      clients.find((c) => c.id === form.clientId) ??
      (initial?.client && initial.client.id === form.clientId ? initial.client : undefined)
    if (!client) {
      setError('Please select a client')
      return
    }

    setSaving(true)
    try {
      const resolvedManagerIds = projectManagerSelectionIds(
        { managerIds: await resolveManagerIds() },
        managers,
        users
      )
      // Rulebook 1.31.0 `jobManagerRequiredError`: a new project or small works needs a manager.
      const managerRequired = creating ? jobManagerRequiredError(resolvedManagerIds) : null
      if (managerRequired) {
        setError(managerRequired)
        setManagerFieldError(true)
        scrollToFirstError()
        return
      }

      const primaryManagerId = resolvedManagerIds[0]
      const primaryManager = managers.find(
        (manager) =>
          managerIdsMatch(manager.id, primaryManagerId) ||
          managerIdsMatch(stableManagerDocumentId(manager.id), primaryManagerId)
      )
      const primaryUser = users.find(
        (user) => managerIdsMatch(user.id, form.managerIds[0]) || managerIdsMatch(`user:${user.id}`, form.managerIds[0])
      )

      // Rulebook 1.31.0: an edit that did not touch the managers sends them exactly as stored, so the manager group is
      // never rewritten (before 1.31.0 a description-only edit wrote managerIds: ["M1"] over ["M1", "M2"]). A changed
      // list keeps every stored account id the user did not remove.
      const removedKeys = new Set(
        removedManagerIds.flatMap((id) => {
          const bare = id.replace(/^user:/i, '')
          const row = users.find((entry) => entry.id.toLowerCase() === bare.toLowerCase())
          return (row ? personIdSet(row, users) : [bare]).map((value) => value.toLowerCase())
        })
      )
      const computedUserIds = jobManagerUserIds(
        { managerId: primaryManagerId, managerIds: resolvedManagerIds },
        managers.map((row) => ({ id: row.id, email: row.email })),
        users.map((row) => ({ id: row.id, email: row.email, isActive: row.isActive }))
      )
      const keptStoredUserIds = (initial?.managerUserIds ?? []).filter((id) => !removedKeys.has(id.toLowerCase()))
      const nextManagerUserIds = [...computedUserIds]
      for (const id of keptStoredUserIds) {
        if (!nextManagerUserIds.some((value) => value.toLowerCase() === id.toLowerCase())) nextManagerUserIds.push(id)
      }
      const managerFields =
        !creating && !managersTouched && initial
          ? { managerId: initial.managerId, managerIds: initial.managerIds ?? [], managerUserIds: initial.managerUserIds ?? [] }
          : { managerId: primaryManagerId, managerIds: resolvedManagerIds, managerUserIds: nextManagerUserIds }
      // Rulebook 1.31.0 `jobTypeStoredFields`: the picker name → `jobType` / `customJobType` (null clears a custom type).
      const jobTypeFields = jobTypeStoredFields(form.customJobType || form.jobType, collection)

      const input: ProjectSaveInput = {
        id: initial?.id || '',
        organizationId: organization.id,
        jobNumber: form.jobNumber,
        siteName: form.siteName,
        addressLine1: form.addressLine1,
        addressLine2: form.addressLine2,
        townCity: form.townCity,
        postcode: formatPostcodeForSave(form.postcode),
        client,
        startDate: dateFromDayKey(form.startDate, timeZone),
        endDate: dateFromDayKey(form.endDate, timeZone),
        jobType: jobTypeFields.jobType,
        customJobType: jobTypeFields.customJobType ?? undefined,
        // Rulebook 1.10.0: the account ids of these managers, so the security rules can let them book on the job.
        ...managerFields,
        managerLegacy: primaryManager
          ? `${primaryManager.firstName} ${primaryManager.lastName}`.trim()
          : primaryUser
            ? `${primaryUser.firstName} ${primaryUser.surname}`.trim()
            : initial?.manager?.name && initial.manager.name.trim().toLowerCase() !== 'custom'
              ? initial.manager.name
              : undefined,
        isLive: creating ? true : form.isLive,
        hiddenOperativeUserIds: initial?.hiddenOperativeUserIds,
        description: form.description,
        notes: form.notes,
        latitude: form.useMapPin ? parseBoundedLatitude(form.latitude) ?? undefined : undefined,
        longitude: form.useMapPin ? parseBoundedLongitude(form.longitude) ?? undefined : undefined,
        usesMapPinForLocation: Boolean(
          form.useMapPin &&
            parseBoundedLatitude(form.latitude) != null &&
            parseBoundedLongitude(form.longitude) != null
        ),
        createdAt: initial?.createdAt,
      }
      const id = await saveProject(input, collection, { base: openedJob })
      // The other admins are told of a new job, as when it is made on the iPhone (`jobCreatedNotices`).
      if (creating) {
        const job = { id, jobNumber: input.jobNumber, siteName: input.siteName }
        afterPrimaryWrite('notifyJobCreated', notifyJobCreated({ organizationId: organization.id, job, collection, actor: user, users: foldedUsers }))
      }
      onSaved(id)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Failed to save project'))
    } finally {
      setSaving(false)
    }
  }

  const addQuickClient = async () => {
    const name = newClientName.trim()
    if (!organization?.id || !name || addingClient) return
    setAddingClient(true)
    setNewClientError(null)
    let client: Awaited<ReturnType<typeof createClient>>
    try {
      client = await createClient({ name, organizationId: organization.id })
    } catch (err) {
      setNewClientError(plainErrorMessage(err, 'Could not add this client. Try again.'))
      return
    } finally {
      setAddingClient(false)
    }
    // Point 82: the other admins are told, as for a client added on the Clients page (`clientCreatedNotices`).
    afterPrimaryWrite('notifyClientCreated', notifyClientCreated({ organizationId: organization.id, client, actor: user, users: foldedUsers }))
    // Whatever was typed while the server answered stays: in the form, and as the next name to add.
    setForm((current) => ({ ...current, clientId: client.id }))
    setNewClientName((current) => (current.trim() === name ? '' : current))
  }

  // The toggle never hides the list; it only turns off add and edit for this catalogue.
  // Super admin ignores it. A deep link to /new or /edit lands here, so gate the form too.
  // 1.10.0 round 2: creating is `canCreateJob`; editing is `canEditJob` (a manager without the toggle edits the
  // details of a job they manage, never its manager list — `canChangeJobManagers`).
  const formAllowed = initial ? userCanEditJob(user, initial, collection, managers) : canManageWorkCatalogue(user, collection)
  if (user && !formAllowed) {
    return (
      <EmptyState
        title={collection === 'smallWorks' ? 'Small works editing is off for your account' : 'Project editing is off for your account'}
        description="You can still open every job. Ask an organisation admin to turn the toggle on to add or edit here."
      />
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="card pad stack">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <FormLabel required>Project reference</FormLabel>
          <FormInput aria-label="Project reference" value={form.jobNumber} placeholder="e.g. C646" onChange={(e) => setForm({ ...form, jobNumber: e.target.value })} required />
        </div>
        <div>
          <FormLabel required>Site name</FormLabel>
          <FormInput aria-label="Site name" value={form.siteName} placeholder="e.g. Lancelot Place" onChange={(e) => setForm({ ...form, siteName: e.target.value })} required />
        </div>
        <div>
          <FormLabel>{!initial ? 'Job type · Optional' : 'Job type'}</FormLabel>
          <FormSelect
            aria-label={!initial ? 'Job type · Optional' : 'Job type'}
            value={form.customJobType || form.jobType}
            onChange={(e) => {
              const name = e.target.value
              setForm({
                ...form,
                customJobType: name,
                jobType: name ? collectionJobTypeForName(name, collection) : '',
              })
            }}
          >
            {!initial ? <option value="">Select job type</option> : null}
            {jobTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
            {(form.customJobType || form.jobType) &&
            !jobTypes.includes(form.customJobType || form.jobType) ? (
              <option value={form.customJobType || form.jobType}>{form.customJobType || form.jobType}</option>
            ) : null}
          </FormSelect>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <FormLabel required>Client</FormLabel>
          <FormSelect aria-label="Client" value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} required>
            <option value="">Select client</option>
            {clientsListOrder(clients).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </FormSelect>
          <div className="mt-2 flex gap-2">
            <FormInput aria-label="Quick add client" value={newClientName} onChange={(e) => setNewClientName(e.target.value)} placeholder="Quick add client" />
            <button type="button" onClick={addQuickClient} disabled={addingClient} className="shrink-0 rounded-lg border border-slate-300 px-3 text-sm hover:bg-slate-50 disabled:opacity-60">
              Add
            </button>
          </div>
          {newClientError ? <p role="alert" className="mt-2 text-xs font-semibold text-red-700">{newClientError}</p> : null}
        </div>
        <div ref={managersFieldRef}>
          <FormLabel required>Managers</FormLabel>
          <JobManagerPicker
            choices={managerOptions}
            selected={selectedManagers}
            isSelected={(choice) =>
              projectManagerChoiceSelected(choice, selectedManagers, managers, users)
            }
            onAdd={(choice) => {
              setManagerFieldError(false)
              setManagersTouched(true)
              // 1.42.0: several managers per job — each pick is added to the list (never replaces it).
              setForm((current) => ({
                ...current,
                managerIds: projectManagerIdsWith(current.managerIds, choice, managers, users),
              }))
            }}
            onRemove={(id) => {
              setManagersTouched(true)
              setRemovedManagerIds((current) => [...current, id])
              setForm((current) => ({
                ...current,
                managerIds: projectManagerIdsWithout(current.managerIds, id, managers, users),
              }))
            }}
            disabled={!userCanChangeJobManagers(user, collection)}
            disabledReason="Only an admin, or a manager with this toggle, changes the managers."
            invalid={managerFieldError}
            errorId="managers-error"
            loading={rosterLoadedOrgId !== organization?.id}
          />
          {managerFieldError && (
            <p id="managers-error" className="mt-2 text-xs font-semibold text-red-700">
              Please assign at least one manager
            </p>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <FormLabel required={!initial}>Address line 1</FormLabel>
          <FormInput aria-label="Address line 1" value={form.addressLine1} onChange={(e) => setAddressField({ addressLine1: e.target.value })} />
        </div>
        <div>
          <FormLabel>{!initial ? 'Address line 2 · Optional' : 'Address line 2'}</FormLabel>
          <FormInput aria-label={!initial ? 'Address line 2 · Optional' : 'Address line 2'} value={form.addressLine2} onChange={(e) => setAddressField({ addressLine2: e.target.value })} />
        </div>
        <div>
          <FormLabel required={!initial}>Town / City</FormLabel>
          <FormInput aria-label="Town / City" value={form.townCity} onChange={(e) => setAddressField({ townCity: e.target.value })} />
        </div>
        <div>
          <FormLabel required={!initial}>Postcode</FormLabel>
          <FormInput
            aria-label="Postcode"
            value={form.postcode}
            onChange={(e) => setAddressField({ postcode: postcodeInputValue(e.target.value) })}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="postal-code"
          />
        </div>
        <div>
          <FormLabel required>Start date</FormLabel>
          <FormInput aria-label="Start date" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
        </div>
        <div>
          <FormLabel required>End date</FormLabel>
          <FormInput aria-label="End date" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required />
        </div>
        <div className="md:col-span-2">
          <FormLabel>Site location</FormLabel>
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setForm((current) => ({ ...current, useMapPin: false, latitude: '', longitude: '' }))}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                  form.useMapPin ? 'border border-slate-200 bg-white text-slate-600' : 'bg-slate-900 text-white'
                }`}
              >
                Address
              </button>
              <button
                type="button"
                onClick={() => {
                  setForm((current) => ({ ...current, useMapPin: true }))
                  setPinPickerOpen(true)
                }}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                  form.useMapPin ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                Map pin
              </button>
            </div>
            {form.useMapPin ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPinPickerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  Set pin on map
                </button>
                {form.latitude && form.longitude ? (
                  <p className="text-xs font-mono text-slate-600">
                    Pin: {Number(form.latitude).toFixed(5)}, {Number(form.longitude).toFixed(5)}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">Drop a pin for the exact site.</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">The location map follows this address.</p>
            )}
          </div>
        </div>
      </div>

      <SitePinPickerSheet
        open={pinPickerOpen}
        siteName={form.siteName || (collection === 'smallWorks' ? 'New small works' : 'New project')}
        jobNumber={form.jobNumber}
        initial={pinPickerStart}
        onClose={() => setPinPickerOpen(false)}
        onSave={(payload) => {
          setForm((current) => ({
            ...current,
            addressLine1: payload.addressLine1,
            addressLine2: payload.addressLine2 || '',
            townCity: payload.townCity,
            postcode: postcodeInputValue(payload.postcode),
            latitude: String(payload.latitude),
            longitude: String(payload.longitude),
            useMapPin: true,
          }))
        }}
      />

      <div>
        <FormLabel>Description</FormLabel>
        <FormTextarea
          aria-label="Description"
          rows={3}
          value={form.description}
          placeholder={
            collection === 'smallWorks'
              ? 'Add notes, scope, key contacts or anything else the team should know about this small works job…'
              : 'Add notes, scope, key contacts or anything else the team should know about this project…'
          }
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </div>

      {initial ? (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={form.isLive} onChange={(e) => setForm({ ...form, isLive: e.target.checked })} />
          Active / live project
        </label>
      ) : null}

      <FormActions
        saving={saving}
        submitLabel={initial ? 'Save' : collection === 'smallWorks' ? 'Create small works' : 'Create project'}
        cancelHref={backHref}
        error={error}
      />
      {!initial && requiredProgress().missing.length > 0 ? (
        <p className="muted small">{JOB_FORM_INCOMPLETE_MESSAGE}</p>
      ) : null}
    </form>
  )
}
