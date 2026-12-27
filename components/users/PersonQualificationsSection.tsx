'use client'

import { useEffect, useMemo, useState } from 'react'
import { OperativeQualificationsEditor, type UnsavedQualificationsSave } from '@/components/qualifications/OperativeQualificationsEditor'
import { FormSection, SectionBlock } from '@/components/users/profile-ui'
import { fileReportAllowed } from '@/lib/canonical'
import { operativeRecordForUser, qualificationRowPlanForUser } from '@/lib/operatives/operativeRosterUtils'
import { canManageOrganisationQualifications } from '@/lib/permissions'
import { canonicalCertificateUrls, formatCertificateSaveError } from '@/lib/qualifications/certificateUpload'
import {
  assignedQualificationTemplates,
  mergeQualificationTemplates,
  watchOrganisationQualificationLibrary,
  type OrganisationQualificationLibrary,
} from '@/lib/qualifications/orgQualificationStorage'
import { loadOrganisationQualificationsEnsuringStarter } from '@/lib/qualifications/starterLibrary'
import { emailClaimsHere } from '@/lib/staff/statusHere'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useRosterDocuments } from '@/lib/stores/siteAuditStore'
import type { Operative, Qualification, User } from '@/types'

/** The page's own Save, when this section could not be saved: the section itself says why. */
export const QUALIFICATIONS_NOT_SAVED = 'Not saved yet: the qualifications could not be saved. The Qualifications section says why.'

/** What "Add qualification" offers: the company's library, live while the page is open (§1), and what is assigned already. */
export function useQualificationTemplates(organizationId: string | undefined, operatives: Operative[]): Qualification[] {
  const [library, setLibrary] = useState<OrganisationQualificationLibrary | null>(null)
  useEffect(() => {
    if (!organizationId) return
    return watchOrganisationQualificationLibrary(organizationId, setLibrary)
  }, [organizationId])
  useEffect(() => {
    if (!organizationId) return
    // Puts missing ready-made entries in the library; the list itself is live (`watchOrganisationQualificationLibrary`).
    void loadOrganisationQualificationsEnsuringStarter(organizationId, { fromServer: true }).catch(() => undefined)
  }, [organizationId])
  return useMemo(
    () => mergeQualificationTemplates(library?.rows ?? [], assignedQualificationTemplates(operatives), library?.removed),
    [library, operatives]
  )
}

/**
 * The Qualifications section of a person's edit page (`EditUserProfile`, `EditOperativeHere`). It saves by itself; the
 * page's own Save asks `unsavedSave` first, since it closes the page.
 */
export function PersonQualificationsSection({ person, templates, unsavedSave, onDiscard }: { person: User; templates: Qualification[]; unsavedSave?: UnsavedQualificationsSave; onDiscard?: () => void }) {
  const { user: currentUser, organization } = useAuthStore()
  const { operatives, patchOperativeQualifications } = useOperativeStore()
  const rosterDocs = useRosterDocuments(organization?.id)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const linked = operativeRecordForUser(person, operatives, organization?.id, rosterDocs, emailClaimsHere(organization?.id))

  return (
    <FormSection title="Qualifications" icon="badge" tone="amber">
      <SectionBlock>
        {error ? <p className="up-err">{error}</p> : null}
        <OperativeQualificationsEditor
          variant="profile"
          unsavedSave={unsavedSave}
          linked={linked}
          notLinkedMessage={linked ? null : qualificationRowPlanForUser(person, operatives, rosterDocs, null, emailClaimsHere(organization?.id)).message}
          templates={templates}
          saving={saving}
          onDiscard={() => {
            setError(null)
            onDiscard?.()
          }}
          organizationId={organization?.id || ''}
          canManageOrg={canManageOrganisationQualifications(currentUser)}
          showReportLink={fileReportAllowed({
            surface: 'qualification_certificate',
            viewerUserId: currentUser?.id,
            ownerUserId: person.id,
          })}
          onSave={async (next, baseline) => {
            if (!organization?.id) return
            setSaving(true)
            setError(null)
            try {
              const urls = canonicalCertificateUrls(next.qualifications, next.qualificationCertificateURLs)
              await patchOperativeQualifications(organization.id, { ...next, qualificationCertificateURLs: urls }, baseline)
            } catch (err: unknown) {
              const message = formatCertificateSaveError(err)
              setError(message)
              throw err instanceof Error ? err : new Error(message)
            } finally {
              setSaving(false)
            }
          }}
        />
      </SectionBlock>
    </FormSection>
  )
}
