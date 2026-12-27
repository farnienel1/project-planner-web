'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { loadUserOrgMemberships, switchActiveOrganization } from '@/lib/orgMembership/membershipService'
import { readWebActiveOrg } from '@/lib/orgMembership/webActiveOrg'
import { otherOrganisations, SWITCH_ORGANISATION_LABEL, type DeactivatedOrgChoice } from '@/lib/auth/deactivatedAccount'

/**
 * Switch organisation on a page that stands in front of the app (deactivated, not opened). Nothing for somebody
 * who has no other company. `saysLoadError`: also says that the list could not be read.
 */
export function SwitchOrganisationChoice({ saysLoadError = false }: { saysLoadError?: boolean }) {
  const { user, firebaseUser, organization } = useAuthStore()
  const [others, setOthers] = useState<DeactivatedOrgChoice[]>([])
  const [showSwitch, setShowSwitch] = useState(false)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const activeOrgId = user?.organizationId || organization?.id || ''
  const homeOrganizationId = user?.homeOrganizationId

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!firebaseUser?.uid || !activeOrgId) return
      try {
        const rows = await loadUserOrgMemberships(firebaseUser.uid, activeOrgId, [
          activeOrgId,
          readWebActiveOrg(firebaseUser.uid),
          homeOrganizationId,
        ])
        if (cancelled) return
        setOthers(
          otherOrganisations(
            rows.map((row) => ({
              organizationId: row.organizationId,
              organizationName: row.organizationName,
            })),
            activeOrgId
          )
        )
      } catch (err) {
        if (!cancelled && saysLoadError) setError(plainErrorMessage(err, 'Your other organisations could not be loaded. Open this page again.'))
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [firebaseUser?.uid, activeOrgId, homeOrganizationId, saysLoadError])

  async function switchTo(organizationId: string) {
    if (!firebaseUser?.uid) return
    setSwitchingId(organizationId)
    setError(null)
    try {
      await switchActiveOrganization(firebaseUser.uid, organizationId)
      window.location.assign('/dashboard')
    } catch (err) {
      setError(plainErrorMessage(err, 'Could not switch organisation'))
      setSwitchingId(null)
    }
  }

  return (
    <>
      {error ? <p className="mt-3 text-sm font-semibold text-(--red)">{error}</p> : null}
      {others.length > 0 ? (
        <div className="mt-5 w-full">
          <button type="button" className="btn primary w-full" onClick={() => setShowSwitch(true)}>
            {SWITCH_ORGANISATION_LABEL}
          </button>
          {showSwitch ? (
            <ul className="mt-3 space-y-2">
              {others.map((row) => (
                <li key={row.organizationId}>
                  <button
                    type="button"
                    className="btn w-full"
                    disabled={switchingId !== null}
                    onClick={() => void switchTo(row.organizationId)}
                  >
                    {switchingId === row.organizationId ? 'Switching…' : row.organizationName}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
