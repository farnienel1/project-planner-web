'use client'

import { notShownMessage, plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { Input } from '@/components/settings/primitives'
import { PersonQualificationsSection, useQualificationTemplates } from '@/components/users/PersonQualificationsSection'
import { Field, FieldGrid, FormSection, ProfileBack, ProfileBand, ProfileBanner, ProfilePage, SaveState } from '@/components/users/profile-ui'
import { EditUserSkeleton } from '@/components/users/profile-ui/skeletons'
import { UserAvatar } from '@/components/users/UserAvatar'
import { ghostBadgeLabel, isGhostUser } from '@/lib/canonical'
import { usePendingNavigation } from '@/lib/navigation/usePendingNavigation'
import { nameHereHint } from '@/lib/staff/memberNameOverlay'
import { readMemberName, saveMemberName } from '@/lib/staff/saveMemberName'
import { canEditNameAndQualifications, roleLabel } from '@/lib/staff/userEditPermissions'
import { rosterStatusLabel } from '@/lib/staff/userRosterUtils'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore, worksElsewhereOnly } from '@/lib/stores/siteAuditStore'
import { useUserStore } from '@/lib/stores/userStore'
import type { User } from '@/types'

/**
 * The edit page of an operative for a manager with Operatives whose own company is another one
 * (`isVisitingOperativesManager`): the name this company uses for them and their qualifications, which is all the
 * security rules let that manager write. Only `memberNames/{uid}` and the person's `operatives` row are written, and
 * their pay is not read. The trade is not here: every page shows the one on their account or on this company's record of
 * them (`memberDetails`), which only an admin writes; the one on the row is a copy of it.
 * `otherwise` is the page for anybody this manager may not edit, as before.
 */
export function EditOperativeHere({ userId, backHref, otherwise }: { userId: string; backHref: string; otherwise: ReactNode }) {
  const { navigate, pending: backPending } = usePendingNavigation()
  const { user: currentUser, organization } = useAuthStore()
  const { loadUsers } = useOrgUserStore()
  const { operatives, loadOperatives } = useOperativeStore()
  const { getUser } = useUserStore()
  const organizationId = organization?.id
  // Which person of which company `target` was read for: another one shows the skeleton until their own read ends.
  const [readFor, setReadFor] = useState('')
  const [target, setTarget] = useState<User | null>(null)
  const [missing, setMissing] = useState('')
  const elsewhereOnly = useOrgUserStore((state) => worksElsewhereOnly(state, organizationId, target))
  const [name, setName] = useState({ firstName: '', surname: '' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const templates = useQualificationTemplates(organizationId, operatives)

  useEffect(() => {
    if (!organizationId) return
    let current = true
    loadUsers(organizationId)
    loadOperatives(organizationId)
    // The company's own name is read with the account: the live names may arrive after it on a reload.
    Promise.all([getUser(userId), readMemberName(organizationId, userId)])
      .then(([account, nameHere]) => {
        if (!current) return
        const person = account && { ...account, ...nameHere }
        setTarget(person)
        setMissing('User not found.')
        setName({ firstName: person?.firstName ?? '', surname: person?.surname ?? '' })
      })
      .catch((err: unknown) => {
        if (!current) return
        setTarget(null)
        setMissing(notShownMessage(err, 'User not found.', 'Could not load this person.'))
      })
      .finally(() => {
        if (current) setReadFor(`${organizationId}/${userId}`)
      })
    return () => {
      current = false
    }
  }, [organizationId, userId, getUser, loadUsers, loadOperatives])

  if (!organizationId || readFor !== `${organizationId}/${userId}`) return <EditUserSkeleton />
  if (!target || elsewhereOnly) {
    return (
      <div className="mx-auto max-w-2xl card p-8 text-center">
        <p className="text-slate-600">{missing}</p>
        <Link href={backHref} className="mt-4 inline-block text-blue-600 hover:underline">
          Go back
        </Link>
      </div>
    )
  }
  if (!canEditNameAndQualifications(currentUser, target)) return <>{otherwise}</>

  const dirty = name.firstName.trim() !== target.firstName || name.surname.trim() !== target.surname
  const status = rosterStatusLabel(target)

  const handleSave = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!organizationId || !currentUser || saving || !dirty) return
    setSaving(true)
    setSaved(false)
    setError(null)
    const next = { firstName: name.firstName.trim(), surname: name.surname.trim() }
    try {
      const stored = await saveMemberName({ organizationId, userId: target.id, ...next, opened: target, writerUserId: currentUser.id })
      setTarget({ ...target, ...stored })
      setName(stored)
      setSaved(true)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not save this name.'))
    } finally {
      setSaving(false)
    }
  }
  const change = (part: Partial<typeof name>) => {
    setSaved(false)
    setName((current) => ({ ...current, ...part }))
  }

  return (
    <ProfilePage>
      <ProfileBack onClick={() => !saving && navigate(backHref)} pending={backPending} />
      <ProfileBand
        avatar={<UserAvatar user={target} size={64} className="up-avatar-ring" gradient="from-[#7F77DD] to-[#534AB7]" />}
        eyebrow="Edit operative"
        name={`${target.firstName} ${target.surname}`}
        chips={[
          { label: roleLabel(target) },
          isGhostUser(target)
            ? { label: ghostBadgeLabel(target), dot: 'slate' }
            : target.passwordSet
              ? { label: 'Verified', dot: 'green' }
              : { label: 'Pending', dot: 'amber', tone: 'warn' },
          { label: status, dot: status === 'Active' ? 'blue' : 'slate' },
        ]}
        aside={
          dirty ? (
            <button type="button" disabled={saving} onClick={() => handleSave()} className="pu-btn primary">
              {saving ? 'Saving…' : 'Save'}
            </button>
          ) : (
            <SaveState>No changes</SaveState>
          )
        }
      />
      {error ? <ProfileBanner tone="red">{error}</ProfileBanner> : null}
      {saved ? <ProfileBanner tone="green">Profile saved.</ProfileBanner> : null}
      <form onSubmit={handleSave} style={{ display: 'contents' }}>
        <FormSection title="User details" icon="user" tone="blue">
          <FieldGrid>
            <Field label="First name" hint={nameHereHint(organization?.name)}>
              <Input aria-label="First name" value={name.firstName} disabled={saving} onChange={(e) => change({ firstName: e.target.value })} />
            </Field>
            <Field label="Surname">
              <Input aria-label="Surname" value={name.surname} disabled={saving} onChange={(e) => change({ surname: e.target.value })} />
            </Field>
          </FieldGrid>
          <button type="submit" hidden />
        </FormSection>
      </form>
      <PersonQualificationsSection person={target} templates={templates} />
    </ProfilePage>
  )
}
