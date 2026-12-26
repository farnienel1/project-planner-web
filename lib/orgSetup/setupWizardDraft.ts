import type { SubscriptionPlanKey } from '@/lib/stripe/plans'

/** What the new-company wizard keeps in the tab, so a reload or a cancelled payment does not lose it. */
const SETUP_WIZARD_DRAFT_KEY = 'pp.setupWizard.v1'

export type SetupWizardDraft<Step extends string = string> = {
  step?: Step
  firstName?: string
  surname?: string
  mobileNumber?: string
  email?: string
  organizationName?: string
  planKey?: SubscriptionPlanKey
}

export function readSetupWizardDraft<Step extends string>(): SetupWizardDraft<Step> | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(SETUP_WIZARD_DRAFT_KEY)
    return raw ? (JSON.parse(raw) as SetupWizardDraft<Step>) : null
  } catch {
    return null
  }
}

export function saveSetupWizardDraft(draft: SetupWizardDraft): void {
  try {
    window.sessionStorage.setItem(SETUP_WIZARD_DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // private mode
  }
}

/** Once the company is made, and at sign-out: the next person in this tab never finds the founder's details. */
export function clearSetupWizardDraft(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(SETUP_WIZARD_DRAFT_KEY)
  } catch {
    // private mode
  }
}
