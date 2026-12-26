'use client'

import { useAuthStore } from '@/lib/stores/authStore'
import { SwitchOrganisationChoice } from '@/components/auth/SwitchOrganisationChoice'
import { DEACTIVATED_ACCOUNT_MESSAGE } from '@/lib/auth/deactivatedAccount'

export function DeactivatedAccountScreen() {
  const { organization, signOut } = useAuthStore()

  return (
    <div className="flex min-h-screen items-center justify-center bg-(--bg) px-6">
      <div className="w-full max-w-md rounded-[22px] bg-(--card) p-6 shadow-(--sh-pop)" role="dialog" aria-modal="true">
        <h1 className="font-(family-name:--head) text-xl font-extrabold text-(--ink)">Account deactivated</h1>
        <p className="mt-3 text-sm leading-relaxed text-(--ink2)">{DEACTIVATED_ACCOUNT_MESSAGE}</p>
        {organization?.name ? (
          <p className="mt-2 text-xs text-(--ink3)">{organization.name}</p>
        ) : null}
        <SwitchOrganisationChoice saysLoadError />
        <button type="button" className="btn ghost mt-4 w-full" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </div>
  )
}
