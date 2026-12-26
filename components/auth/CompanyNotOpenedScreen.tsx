'use client'

import { SwitchOrganisationChoice } from '@/components/auth/SwitchOrganisationChoice'
import { useAuthStore } from '@/lib/stores/authStore'

/**
 * Rulebook 1.130.0 §14 (`organizationOpenDecision` `refuse`): the open company, not the person's own, could not say what
 * they are there. It opens by itself once it can (`listenToOwnMembership`).
 */
export function CompanyNotOpenedScreen({ message }: { message: string | null }) {
  const { signOut, openCompanyAgain } = useAuthStore()
  return (
    <div className="flex min-h-screen items-center justify-center bg-(--bg) px-6">
      <div className="w-full max-w-md rounded-[22px] bg-(--card) p-6 shadow-(--sh-pop)" role="alert">
        <p className="text-sm leading-relaxed text-(--ink2)">{message}</p>
        <button type="button" className="btn primary mt-5 w-full" onClick={() => void openCompanyAgain()}>
          Try again
        </button>
        <SwitchOrganisationChoice />
        <button type="button" className="btn ghost mt-3 w-full" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </div>
  )
}
