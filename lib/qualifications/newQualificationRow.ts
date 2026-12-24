import { Timestamp } from 'firebase/firestore'
import { sharedDocumentPayWrite } from '@/lib/canonical/payProfile'
import { qualificationRowCreateDocument } from '@/lib/canonical/qualificationLibrary'
import type { Operative } from '@/types'

/**
 * The `operatives` row the first qualifications save makes for somebody who has none (`qualificationRowCreateDocument`,
 * P674), with the qualifications of that save (`serialized`, the whole row through `serializeOperative`).
 *
 * The same save also runs for a listed row that was deleted on another device while its editor was open. That row goes
 * back as it was open (its own skills, notes and start date; with no email, whole), as before P674.
 */
export function newQualificationRow(
  operative: Operative,
  serialized: Record<string, unknown>,
  context: { organizationId: string; currencyCode: string | null | undefined; privatePay: boolean }
): Record<string, unknown> {
  const row = qualificationRowCreateDocument({
    person: {
      id: operative.id,
      email: operative.email,
      firstName: operative.firstName,
      surname: operative.lastName,
      mobileNumber: operative.phone,
      payBasis: operative.payBasis,
      dayRate: operative.dayRate,
      hourlyRate: operative.hourlyRate,
      isActive: operative.isActive,
      tradeTypePreset: operative.tradeTypePreset,
      tradeTypeCustom: operative.tradeTypeCustom,
      createdAtMs: operative.createdAt?.getTime(),
    },
    ...context,
    nowMs: Date.now(),
  })
  if (!row.ok) return sharedDocumentPayWrite(serialized, { privatePay: context.privatePay })
  const fields: Record<string, unknown> = { ...row.set }
  for (const field of row.timestampFields) fields[field] = Timestamp.fromMillis(fields[field] as number)
  return {
    ...fields,
    startDate: serialized.startDate,
    skills: serialized.skills,
    notes: serialized.notes,
    qualifications: serialized.qualifications,
    qualificationExpiryDates: serialized.qualificationExpiryDates,
    qualificationCertificateURLs: serialized.qualificationCertificateURLs,
  }
}
