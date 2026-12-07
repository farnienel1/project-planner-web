/**
 * Empties the site audit PDF, photo and logo caches when the signed-in person or the open company changes (review
 * of #527: a sign-out or company switch never leaves another company's PDFs or photos in memory). Imported for its
 * effect by `SiteAuditPdfButtons`; it registers once.
 */
import { useAuthStore } from '@/lib/stores/authStore'
import { clearSiteAuditPdfCaches } from '@/lib/siteAudit/siteAuditPdf'

let registered = false

export function watchSiteAuditPdfSession(): void {
  if (registered) return
  registered = true
  const sessionKey = (state: ReturnType<typeof useAuthStore.getState>) => `${state.user?.id ?? ''}|${state.organization?.id ?? ''}`
  let last = sessionKey(useAuthStore.getState())
  useAuthStore.subscribe((state) => {
    const next = sessionKey(state)
    if (next === last) return
    last = next
    clearSiteAuditPdfCaches()
  })
}
