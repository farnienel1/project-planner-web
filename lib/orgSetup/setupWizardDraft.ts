import type { GuidedSetupData } from '@/components/setup/GuidedOrgSetup'
import { guidedSetupParts } from '@/lib/orgSetup/guidedSetupComplete'
import type { OrgSetupSettings } from '@/lib/orgSetup/orgSetupSettings'
import type { SubscriptionPlanKey } from '@/lib/stripe/plans'

/** What the new-company wizard keeps in the tab, so a reload or a cancelled payment does not lose it. */
const SETUP_WIZARD_DRAFT_KEY = 'pp.setupWizard.v1'

export type SetupWizardDraft<Step extends string = string> = {
  /** Who was signed in, and which company an earlier try made or "Continue setup" opened: whose answers these are. */
  personId?: string
  companyId?: string
  step?: Step
  firstName?: string
  surname?: string
  mobileNumber?: string
  email?: string
  organizationName?: string
  planKey?: SubscriptionPlanKey
  /** The company's details and features, only the parts that were filled in. */
  settings?: Partial<OrgSetupSettings>
  /** The first project, client and lists. */
  guided?: GuidedSetupData
  /** A company logo was chosen but did not upload; the page after payment says so. */
  logoNotUploaded?: boolean
}

/** The parts of the answers that were touched. A chosen logo is a file: the tab cannot keep it. */
export function setupSettingsToKeep(answers: OrgSetupSettings, untouched: OrgSetupSettings): Partial<OrgSetupSettings> {
  return {
    ...(answers.identity === untouched.identity ? {} : { identity: { ...answers.identity, logoFile: null } }),
    ...(answers.features === untouched.features ? {} : { features: answers.features }),
  }
}

/** The kept answers over the untouched ones, so a part left out by the draft reads as nobody filled it in. */
export function restoredOrgSetupSettings(kept: Partial<OrgSetupSettings>, untouched: OrgSetupSettings): OrgSetupSettings {
  return {
    identity: kept.identity ? { ...untouched.identity, ...kept.identity, logoFile: null } : untouched.identity,
    features: kept.features ? { ...untouched.features, ...kept.features } : untouched.features,
  }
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

/**
 * What the tab keeps, for whoever opens the set-up now. Another person than the one who was signed in gets nothing. An
 * unfinished company opened with "Continue setup" (`resuming`) never gets the name and answers typed for another one:
 * they count as filled in, and would be saved over its own.
 */
export function setupDraftFor<Step extends string>(
  draft: SetupWizardDraft<Step> | null,
  now: { personId: string; resuming: string }
): SetupWizardDraft<Step> | null {
  if (!draft || (draft.personId && draft.personId !== now.personId)) return null
  if (!now.resuming || draft.companyId === now.resuming) return draft
  const { personId, firstName, surname, mobileNumber, email } = draft
  return { personId, firstName, surname, mobileNumber, email }
}

/** The answers hold something the company would have by now. Answers of another shape say nothing. */
function holdsFirstDetails(guided: GuidedSetupData | undefined): boolean {
  try {
    return Boolean(guided) && Object.values(guidedSetupParts(guided!)).some(Boolean)
  } catch {
    return false
  }
}

/** What the page after payment says of answers that did not reach the company, one sentence each; nothing when all did. */
export function setupNotices(draft: SetupWizardDraft | null, detailsSaved: boolean): string[] {
  return [
    ...(draft?.logoNotUploaded ? ['Your company logo did not upload. Add it in the app under Settings → Organisation → Company details.'] : []),
    ...(!detailsSaved && holdsFirstDetails(draft?.guided)
      ? ['Some of the first project, client and list details you typed are not saved yet. Look for them in the app, and add what is missing.']
      : []),
  ]
}

export function saveSetupWizardDraft(draft: SetupWizardDraft): void {
  try {
    window.sessionStorage.setItem(SETUP_WIZARD_DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // private mode
  }
}

/** Once the company is made and its first details are saved, and at sign-out: the next person in this tab never finds the founder's details. */
export function clearSetupWizardDraft(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(SETUP_WIZARD_DRAFT_KEY)
  } catch {
    // private mode
  }
}
