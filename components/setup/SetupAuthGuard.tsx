'use client'

import { Fragment, useEffect, useState } from 'react'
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
  const { user, loading, firebaseUser } = useAuthStore()
  const [opened, setOpened] = useState(false)
  // Somebody else signs in, or the one who was signs out (another tab, too long away): a new, empty set-up page, never
  // the answers and the password of the person before. The login made by "Start trial" is the same person's.
  const uid = firebaseUser?.uid ?? ''
  const [person, setPerson] = useState({ uid, page: 0 })
  if (person.uid !== uid) setPerson({ uid, page: person.uid ? person.page + 1 : person.page })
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

  return <Fragment key={person.page}>{children}</Fragment>
}
