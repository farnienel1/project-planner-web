'use client'

/**
 * Rulebook §1: the ready-made materials list of a new company is finished when an admin opens the dashboard. Making the
 * company sends it while the browser goes on to the payment page, and what was not sent by then never arrived. The live
 * company document says whether anything is left (`starterCatalogueBatchesSaved`), so nothing is read for it, and the
 * list itself is only fetched when it is needed.
 */
import { permissionLevelOf, personSignatureName } from '@/lib/canonical'
import { starterCatalogueBatchesSaved } from '@/lib/materials/starterCatalogueProgress'
import { organizationIdsMatch } from '@/lib/orgMembership/webActiveOrg'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrganizationDocumentStore } from '@/lib/stores/organizationDocumentStore'

type Unfinished = { organizationId: string; createdByUserId: string; createdByName: string }

/** The open company when its list still needs finishing and this person may do it. */
export function starterCatalogueToFinish(): Unfinished | null {
  const { user, organization } = useAuthStore.getState()
  const live = useOrganizationDocumentStore.getState()
  if (!user || !organization?.id || permissionLevelOf(user) !== 'admin') return null
  if (!organizationIdsMatch(live.organizationId, organization.id) || starterCatalogueBatchesSaved(live.data) === null) return null
  return { organizationId: organization.id, createdByUserId: user.id, createdByName: personSignatureName(user) }
}

async function finishList(company: Unfinished): Promise<unknown> {
  const { seedStarterMaterialCatalogue } = await import('@/lib/materials/starterCatalogue')
  return seedStarterMaterialCatalogue({ ...company, finishOnly: true })
}

/** Tried once a visit for each company; what fails is finished at the next one. */
export function installStarterCatalogueFinish(finish: (company: Unfinished) => Promise<unknown> = finishList): () => void {
  const tried = new Set<string>()
  const look = () => {
    const company = starterCatalogueToFinish()
    if (!company || tried.has(company.organizationId)) return
    tried.add(company.organizationId)
    void finish(company).catch(() => undefined)
  }
  const stops = [useAuthStore.subscribe(look), useOrganizationDocumentStore.subscribe(look)]
  look()
  return () => {
    for (const stop of stops) stop()
  }
}
