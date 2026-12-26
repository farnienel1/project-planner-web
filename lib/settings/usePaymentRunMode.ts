import { useState } from 'react'
import { paymentRunSettingsAfterModeChange } from '@/lib/canonical'
import type { OrgInvoicingSettings } from '@/lib/canonical/organizationSettings'

/**
 * Switches the payment run type on Settings → Payment runs and in the first set-up. What was typed for the other type
 * stays (`paymentRunSettingsAfterModeChange`), the payment date choice of a recurring timeframe too, so switching back
 * before saving loses nothing (point 54).
 */
export function usePaymentRunMode(value: OrgInvoicingSettings, onChange: (next: OrgInvoicingSettings) => void) {
  const [recurringDateMode, setRecurringDateMode] = useState<OrgInvoicingSettings['paymentDateMode'] | null>(null)
  return (mode: OrgInvoicingSettings['paymentRunMode']) => {
    if (mode === value.paymentRunMode) return
    const { draft } = paymentRunSettingsAfterModeChange(value, mode)
    if (mode === 'date_ranges') setRecurringDateMode(value.paymentDateMode)
    onChange(mode === 'recurring_timeframe' && recurringDateMode ? { ...draft, paymentDateMode: recurringDateMode } : draft)
  }
}
