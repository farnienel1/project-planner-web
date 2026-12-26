'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { retryOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { canViewWeeklyReports } from '@/lib/navigation/menuPermissions'
import {
  loadOrganizationDetails,
  type OrganizationDetails,
} from '@/lib/settings/organizationSettings'
import { watchReportSubcontractorBookings } from '@/lib/weekly-report/loadSubcontractorBookings'
import type { SubcontractorBookingRow } from '@/lib/weekly-report/weeklyReportData'
import { WeeklyReportScreen } from '@/components/weekly-report/WeeklyReportScreen'
import {
  INVOICING_READ_CAP_MS,
  readRememberedInvoicing,
  rememberInvoicingSettings,
} from '@/lib/weekly-report/invoicingRead'
import type { OrgInvoicingSettings } from '@/lib/settings/organizationSettings'

export default function WeeklyReportPage() {
  const router = useRouter()
  const { user, organization, loading } = useAuthStore()
  const { bookings, loadBookings, loading: bookingsLoading } = useBookingStore()
  const { managerSiteBookings, loadManagerSiteBookings, loading: managerLoading } = useManagerScheduleStore()
  const { operatives, loadOperatives } = useOperativeStore()
  const { users, userIdAliases, loadUsers } = useOrgUserStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const { bookings: holidayBookings, loadBookings: loadHolidayBookings } = useHolidayStore()
  const { subcontractors, loadSubcontractors } = useSubcontractorStore()
  const [orgDetails, setOrgDetails] = useState<OrganizationDetails | null>(null)
  const [settingsFailed, setSettingsFailed] = useState(false)
  // Retry reads the company's settings again.
  const [settingsAttempt, setSettingsAttempt] = useState(0)
  const [rememberedInvoicing, setRememberedInvoicing] = useState<OrgInvoicingSettings | null>(null)
  const [invoicingReadFinished, setInvoicingReadFinished] = useState(false)
  const [subcontractorBookings, setSubcontractorBookings] = useState<SubcontractorBookingRow[]>([])
  const [subsLoading, setSubsLoading] = useState(false)

  const allowed = Boolean(user) && canViewWeeklyReports(user!)

  useEffect(() => {
    if (!loading && !user) router.push('/login')
  }, [loading, user, router])

  useEffect(() => {
    if (!loading && user && !allowed) {
      router.replace('/dashboard')
    }
  }, [loading, user, allowed, router])

  // Opening the report for an organisation starts from its remembered invoicing settings and a subcontractor list that
  // is loading: set during render when the organisation (or access) changes, before the effect below subscribes.
  const openReportOrgId = allowed && organization?.id ? organization.id : null
  const [startedForOrgId, setStartedForOrgId] = useState<string | null>(null)
  if (startedForOrgId !== openReportOrgId) {
    setStartedForOrgId(openReportOrgId)
    if (openReportOrgId) {
      const remembered = readRememberedInvoicing(openReportOrgId)
      setRememberedInvoicing(remembered)
      setInvoicingReadFinished(Boolean(remembered))
      setSubsLoading(true)
      setSubcontractorBookings([])
      // Never the settings of the company that was open before.
      setOrgDetails(null)
      setSettingsFailed(false)
    }
  }

  useEffect(() => {
    if (!allowed || !organization?.id) return
    loadBookings(organization.id, { fullHistory: true })
    loadManagerSiteBookings(organization.id, { fullHistory: true })
    loadOperatives(organization.id)
    loadUsers(organization.id)
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
    loadHolidayBookings(organization.id)
    loadSubcontractors(organization.id)
    // Rulebook 1.10.0 (1.9.0 leftover): subcontractor bookings are live while the weekly report is open.
    const stopSubs = watchReportSubcontractorBookings(
      organization.id,
      (rows) => {
        setSubcontractorBookings(rows)
        setSubsLoading(false)
      },
      () => setSubsLoading(false)
    )
    return stopSubs
  }, [
    organization?.id,
    loadBookings,
    loadManagerSiteBookings,
    loadOperatives,
    loadUsers,
    loadProjects,
    loadSmallWorks,
    loadHolidayBookings,
    loadSubcontractors,
    allowed,
  ])

  // The company's settings. What this browser remembers of the invoicing only fills the period buttons meanwhile: no
  // report is made until these are in (rulebook §7, `reportReadsCheck` `settingsFailed`).
  useEffect(() => {
    if (!openReportOrgId) return
    let cancelled = false
    const cap = window.setTimeout(() => {
      if (cancelled) return
      const known = readRememberedInvoicing(openReportOrgId)
      if (known) {
        setRememberedInvoicing(known)
        setInvoicingReadFinished(true)
      }
    }, INVOICING_READ_CAP_MS)
    loadOrganizationDetails(openReportOrgId)
      .then((details) => {
        if (cancelled) return
        if (!details) {
          setSettingsFailed(true)
          return
        }
        rememberInvoicingSettings(openReportOrgId, details.invoicing)
        setRememberedInvoicing(details.invoicing)
        setOrgDetails(details)
        setInvoicingReadFinished(true)
      })
      .catch(() => {
        if (cancelled) return
        setSettingsFailed(true)
        if (readRememberedInvoicing(openReportOrgId)) setInvoicingReadFinished(true)
      })
    return () => {
      cancelled = true
      window.clearTimeout(cap)
    }
  }, [openReportOrgId, settingsAttempt])

  if (loading || !user || !allowed) return null

  return (
    // `WeeklyReportScreen` reads `?view=snapshot` (useSearchParams), which needs a Suspense boundary.
    <Suspense fallback={null}>
    <WeeklyReportScreen
      // Another company starts again: an answer still on its way for the last one never opens here.
      key={organization?.id}
      organizationId={organization?.id}
      organizationName={organization?.name || orgDetails?.name || 'Organisation'}
      companyLogoURL={orgDetails?.companyLogoURL}
      bookings={bookings}
      managerSiteBookings={managerSiteBookings}
      subcontractorBookings={subcontractorBookings}
      subcontractors={subcontractors}
      operatives={operatives}
      users={users}
      userIdAliases={userIdAliases}
      projects={projects}
      smallWorks={smallWorks}
      holidays={holidayBookings}
      orgDetails={orgDetails}
      settingsFailed={settingsFailed}
      onRetrySettings={() => {
        setSettingsFailed(false)
        setSettingsAttempt((attempt) => attempt + 1)
        retryOrganizationDocument()
      }}
      fallbackInvoicing={orgDetails?.invoicing ? null : rememberedInvoicing}
      invoicingReadFinished={invoicingReadFinished || Boolean(rememberedInvoicing)}
      loading={bookingsLoading || managerLoading || subsLoading}
    />
    </Suspense>
  )
}
