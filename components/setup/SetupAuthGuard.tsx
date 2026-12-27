'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { LoadingSpinner } from '@/components/dashboard/PageShell'
import { shouldSendUnconfirmedFounderToCheckEmail } from '@/lib/orgSetup/setupAuthGuardPolicy'

/**
 * Wait for auth when /setup opens, and only then. The login made by "Start trial" loads the session again while the
 * company is being created: a page taken away then came back without its answers, its tick and its progress line, and
 * the message of a failed try was never seen. Nor is it taken away when the new founder document is written with
 * accountConfirmed: false.
 * Check-email after pay is `/setup/success`; the dashboard still blocks.
 */
export function SetupAuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { user, loading } = useAuthStore()
  const [opened, setOpened] = useState(false)
  if (!loading && !opened) setOpened(true)
  const sendToCheckEmail = shouldSendUnconfirmedFounderToCheckEmail({
    accountConfirmed: user?.accountConfirmed,
    path: pathname,
  })

  useEffect(() => {
    if (loading || !sendToCheckEmail) return
    router.replace('/setup/check-email')
  }, [loading, sendToCheckEmail, router])

  // The wizard and check-email are always dark (owner, 14 Nov), so the wait is too.
  if ((loading && !opened) || sendToCheckEmail) {
    return (
      <div className="dark pp-site-dark min-h-screen bg-(--bg) pt-16">
        <LoadingSpinner label={sendToCheckEmail ? 'Redirecting…' : 'Loading…'} />
      </div>
    )
  }

  return <>{children}</>
}
