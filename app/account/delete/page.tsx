import type { Metadata } from 'next'
import { AccountDeletionPage } from '@/components/marketing/AccountDeletionPage'
import { MarketingShell } from '@/components/marketing/MarketingShell'
import { PAGE_META } from '@/lib/marketing/content'

export const metadata: Metadata = PAGE_META.accountDelete

/** Public, signed out: how to delete an account (the store listings' deletion link). It deletes nothing itself. */
export default function AccountDeleteRoute() {
  return (
    <MarketingShell>
      <AccountDeletionPage />
    </MarketingShell>
  )
}
