'use client'

import { useMemo } from 'react'
import type { DocumentData } from 'firebase/firestore'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { organizationDetailsFromData, type OrganizationDetails } from '@/lib/settings/organizationSettings'

/** The settings of `organizationId` in a snapshot of the live document; null while it is another company's or not there. */
export function liveOrganizationDetails(
  organizationId: string | null | undefined,
  live: { organizationId: string; data: DocumentData | null }
): OrganizationDetails | null {
  return organizationId && live.organizationId === organizationId && live.data ? organizationDetailsFromData(organizationId, live.data) : null
}

/**
 * The open company's settings, live: a setting changed on another device or page counts at once on a page that is open.
 * Null until the document is here; a page that reads the settings once as well uses that answer meanwhile.
 */
export function useLiveOrganizationDetails(organizationId: string | null | undefined): OrganizationDetails | null {
  const { organizationId: liveId, data } = useOrganizationDocument()
  return useMemo(() => liveOrganizationDetails(organizationId, { organizationId: liveId, data }), [organizationId, liveId, data])
}
