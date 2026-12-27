'use client'

import { PAY_BASIS_DAY_HELP, PAY_BASIS_HOURLY_HELP, PAY_BASIS_SAVE_NOTE } from '@/lib/canonical/payRate'
import { FormInput } from '@/components/forms/FormShell'
import { SegmentedControl } from '@/components/ui/controls'
import { MONEY_SAVE_MAX } from '@/lib/security/boundedValue'
import { readStoredRates } from '@/lib/timesheets/payBasis'
import { currencySymbol, moneyFieldValue, typedMoney } from '@/lib/canonical'
import { useOrganizationCurrency } from '@/lib/stores/organizationDocumentStore'
import { ProfileIcon } from '@/components/users/profile-ui/icons'

// Rulebook 1.11.0 §8: the pay copy is the rulebook's, so web and iOS say the same (one basis; saving one removes the other).
const DAY_HELP = PAY_BASIS_DAY_HELP
const HOURLY_HELP = PAY_BASIS_HOURLY_HELP

export function PayBasisFields({
  payBasis,
  amount,
  onChange,
  disabled,
  placeholder = 'example',
  error,
  variant,
}: {
  payBasis: 'day' | 'hourly'
  amount: string
  onChange: (next: { payBasis: 'day' | 'hourly'; amount: string }) => void
  disabled?: boolean
  /** Manage-user card uses the blank placeholder. Other forms use the example amounts. */
  placeholder?: 'example' | 'manage'
  /** Field-level error under the amount (rulebook 1.14.0 `payRateRequiredError`). */
  error?: string | null
  /**
   * `profile`: the Edit user look (docs/design/user-profile-ui/): the same switch, input, units, error and help text,
   * laid out as a pay row with the save note in a blue note. Every other form keeps the default look.
   */
  variant?: 'profile'
}) {
  const hourly = payBasis === 'hourly'
  const symbol = currencySymbol(useOrganizationCurrency())
  const amountPlaceholder =
    placeholder === 'manage'
      ? 'Leave blank if not set'
      : hourly
        ? 'Hourly rate, e.g. 18.50'
        : 'Day rate, e.g. 250'
  const basisOptions = [
    { value: 'day', label: 'Day rate' },
    { value: 'hourly', label: 'Hourly rate' },
  ]
  const onBasis = (value: string) => onChange({ payBasis: value === 'hourly' ? 'hourly' : 'day', amount })
  const amountInput = (
    <FormInput
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={amount}
      disabled={disabled}
      placeholder={amountPlaceholder}
      aria-label={hourly ? 'Hourly rate' : 'Day rate'}
      aria-invalid={error ? true : undefined}
      onChange={(event) => onChange({ payBasis, amount: event.target.value })}
    />
  )
  if (variant === 'profile') {
    return (
      <div className="up-f wide">
        <div className="up-payrow">
          <div className="up-seg">
            <SegmentedControl value={payBasis} disabled={disabled} options={basisOptions} onChange={onBasis} />
          </div>
          <div className="up-money">
            <span>{symbol}</span>
            {amountInput}
            <em>{hourly ? '/hr' : '/day'}</em>
          </div>
        </div>
        {error ? (
          <p role="alert" className="up-err">
            {error}
          </p>
        ) : null}
        <p className="up-f-hint">{hourly ? HOURLY_HELP : DAY_HELP}</p>
        <div className="pu-note info">
          <ProfileIcon name="info" />
          <div>{PAY_BASIS_SAVE_NOTE}</div>
        </div>
      </div>
    )
  }
  return (
    <div className="space-y-2 sm:col-span-2">
      <SegmentedControl value={payBasis} disabled={disabled} options={basisOptions} onChange={onBasis} />
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-(--ink2)">{symbol}</span>
        {amountInput}
        <span className="text-sm font-semibold text-(--ink2)">{hourly ? '/hr' : '/day'}</span>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-(--red,#dc2626)">
          {error}
        </p>
      ) : null}
      <p className="text-[12.5px] leading-relaxed text-(--ink3)">{hourly ? HOURLY_HELP : DAY_HELP}</p>
      <p className="text-[12.5px] leading-relaxed text-(--ink3)">{PAY_BASIS_SAVE_NOTE}</p>
    </div>
  )
}

export function payChoiceFromProfile(profile?: {
  payBasis?: 'day' | 'hourly' | null
  dayRate?: number | null
  hourlyRate?: number | null
} | null): { payBasis: 'day' | 'hourly'; amount: string } {
  const stored = readStoredRates(profile || {})
  if (stored.payBasis == null) return { payBasis: 'day', amount: '' }
  const value = stored.payBasis === 'hourly' ? stored.hourlyRate : stored.dayRate
  return {
    payBasis: stored.payBasis,
    amount: value == null ? '' : String(value),
  }
}

/** `stored`: the rate the form opened with (`moneyFieldValue`). */
export function payChoiceToRates(payBasis: 'day' | 'hourly', amount: string, stored?: number | null): {
  payBasis?: 'day' | 'hourly'
  dayRate?: number
  hourlyRate?: number
} {
  const value = typedMoney(moneyFieldValue(amount, stored)).amount
  if (value == null || value > MONEY_SAVE_MAX) return { payBasis: undefined, dayRate: undefined, hourlyRate: undefined }
  if (payBasis === 'hourly') return { payBasis: 'hourly', hourlyRate: value, dayRate: undefined }
  return { payBasis: 'day', dayRate: value, hourlyRate: undefined }
}

/** Why the typed rate cannot be saved (`typedMoney`), or null. An empty field is not refused here. */
export function typedPayRateError(amount: string, stored?: number | null): string | null {
  const typed = typedMoney(moneyFieldValue(amount, stored))
  return typed.amount != null && typed.amount > MONEY_SAVE_MAX ? 'Enter a smaller amount.' : typed.error
}

/**
 * What the pay field of a loaded profile shows: the text as it is being typed ("12." or "1,250") while it says the
 * profile's rate or cannot be read yet, else the profile's own rate.
 */
export function shownPayChoice(
  typed: { payBasis: 'day' | 'hourly'; amount: string } | null,
  profile: Parameters<typeof payChoiceFromProfile>[0],
  opened?: number | null
): { payBasis: 'day' | 'hourly'; amount: string } {
  const stored = payChoiceFromProfile(profile)
  if (!typed) return stored
  // Nothing typed (yet): the chosen basis stays while the profile holds no rate, so an hourly rate that is emptied and
  // typed again never becomes a day rate.
  if (!typed.amount.trim()) return stored.amount ? stored : typed
  if (typedPayRateError(typed.amount, opened)) return typed
  const rates = payChoiceToRates(typed.payBasis, typed.amount, opened)
  const held = payChoiceToRates(stored.payBasis, stored.amount, Number(stored.amount))
  return rates.payBasis === held.payBasis && rates.dayRate === held.dayRate && rates.hourlyRate === held.hourlyRate ? typed : stored
}
