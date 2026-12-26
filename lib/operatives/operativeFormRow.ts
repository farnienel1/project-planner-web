import { dateFromDayKey } from '@/lib/ios-parity/londonTime'
import type { Operative } from '@/types'

/** The boxes of `OperativeForm` that are not pay. */
export type OperativeFormBoxes = {
  firstName: string
  lastName: string
  email: string
  phone: string
  startDate: string
  tradeTypePreset: string
  tradeTypeCustom: string
  isActive: boolean
}

/**
 * The Operatives entry `OperativeForm` saves: the entry as it was opened with the boxes over it. What the form has no box
 * for (notes, certificate dates and files, skills) stays as opened. `saveOperative` writes what differs from `opened`.
 */
export function operativeFromForm(input: {
  opened: Operative | null
  form: OperativeFormBoxes
  rates: Pick<Operative, 'payBasis' | 'dayRate'> & { hourlyRate?: number }
  organizationId: string
  createdAt: Date
  /** The day the start date box showed when the form opened. */
  openedStartDay: string
  timeZone: string
}): Operative {
  const { opened, form, rates } = input
  return {
    ...(opened ?? { skills: [], qualifications: [] }),
    id: opened?.id || '',
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    email: form.email.trim(),
    phone: form.phone.trim() || undefined,
    startDate:
      opened && form.startDate === input.openedStartDay
        ? opened.startDate
        : // Midday on that organisation day, so every zone reads the same calendar day back.
          new Date(dateFromDayKey(form.startDate, input.timeZone).getTime() + 12 * 60 * 60 * 1000),
    payBasis: rates.payBasis,
    hourlyRate: rates.payBasis === 'hourly' ? rates.hourlyRate ?? 0 : 0,
    dayRate: rates.payBasis === 'day' ? rates.dayRate : undefined,
    isActive: form.isActive,
    tradeTypePreset: form.tradeTypePreset.trim() || undefined,
    tradeTypeCustom: form.tradeTypePreset === 'Other' ? form.tradeTypeCustom.trim() || undefined : undefined,
    organizationId: input.organizationId,
    createdAt: input.createdAt,
    updatedAt: new Date(),
  }
}
