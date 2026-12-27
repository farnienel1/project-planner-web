'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { FormEvent, useEffect, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import type { Manager } from '@/types'
import { STAFF_TRADE_TYPES } from '@/lib/ios-parity/enums'
import { FormActions, FormInput, FormLabel, FormSelect, FormTextarea } from '@/components/forms/FormShell'
import { PayBasisFields, payChoiceFromProfile, payChoiceToRates, typedPayRateError } from '@/components/users/PayBasisFields'
import { usePaySaveGate } from '@/components/users/PayRateChangeDialogs'
import { linkedAccountToSave, linkedPayBaseline } from '@/lib/pay/linkedPayBaseline'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useUserStore } from '@/lib/stores/userStore'

export function ManagerForm({
  initial,
  backHref,
  onSaved,
}: {
  initial?: Manager | null
  backHref: string
  onSaved: (id: string) => void
}) {
  const { organization } = useAuthStore()
  const { saveManager } = useOperativeStore()
  const { users, loadUsers } = useOrgUserStore()
  const { getUser, saveUser } = useUserStore()
  useEffect(() => {
    if (organization?.id) loadUsers(organization.id)
  }, [organization?.id, loadUsers])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { request: requestPaySave, ui: payDialogs } = usePaySaveGate()
  const [form, setForm] = useState({
    firstName: initial?.firstName || '',
    lastName: initial?.lastName || '',
    email: initial?.email || '',
    mobile: initial?.mobile || initial?.phone || '',
    department: initial?.department || '',
    notes: initial?.notes || '',
    tradeTypePreset: initial?.tradeTypePreset || '',
    tradeTypeCustom: initial?.tradeTypeCustom || '',
    isActive: initial?.isActive !== false,
    payBasis: payChoiceFromProfile(initial).payBasis,
    rateAmount: payChoiceFromProfile(initial).amount,
  })

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id) return
    if (!form.tradeTypePreset.trim() && !form.tradeTypeCustom.trim()) {
      setError('Trade type is required.')
      return
    }
    const openedRate = Number(payChoiceFromProfile(initial).amount)
    const typedPayMessage = typedPayRateError(form.rateAmount, openedRate)
    if (typedPayMessage) {
      setError(typedPayMessage)
      return
    }
    const rates = payChoiceToRates(form.payBasis, form.rateAmount, openedRate)
    const linkedPreview = users.find((row) => row.email.trim().toLowerCase() === form.email.trim().toLowerCase())
    const createdAt = initial?.createdAt || new Date()
    const decision = await requestPaySave({
      existing: Boolean(initial),
      employmentType: linkedPreview?.employmentType,
      previous: initial,
      next: rates,
      createdAt,
    })
    if (decision === 'cancel') return
    setSaving(true)
    setError(null)
    try {
      const manager: Manager = {
        id: initial?.id || '',
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        mobile: form.mobile.trim() || undefined,
        department: form.department.trim() || undefined,
        notes: form.notes.trim() || undefined,
        isActive: form.isActive,
        tradeTypePreset: form.tradeTypePreset.trim() || undefined,
        tradeTypeCustom: form.tradeTypePreset === 'Other' ? form.tradeTypeCustom.trim() || undefined : undefined,
        payBasis: rates.payBasis,
        dayRate: rates.dayRate,
        hourlyRate: rates.hourlyRate,
        organizationId: organization.id,
        createdAt,
        updatedAt: new Date(),
      }
      // Rulebook 1.10.0 §8 (`payRateChangeWrites`): rows first (a history that did not load refuses the save), then
      // written in the same batch as the linked users document.
      const linked = users.find((row) => row.email.trim().toLowerCase() === manager.email.trim().toLowerCase())
      const previousAmount = initial?.payBasis === 'hourly' ? initial?.hourlyRate ?? null : initial?.dayRate ?? null
      const nextAmount = rates.payBasis === 'hourly' ? rates.hourlyRate ?? null : rates.dayRate ?? null
      const payChanged = previousAmount !== nextAmount || (initial?.payBasis ?? null) !== (rates.payBasis ?? null)
      let historyRows: Array<{ id: string; fields: Record<string, unknown> }> = []
      if (payChanged && linked) {
        const { loadOperativeDayRateHistoryOrNull, payHistoryBatchRows } = await import('@/lib/timesheets/dayRateHistoryStorage')
        historyRows = payHistoryBatchRows({
          history: await loadOperativeDayRateHistoryOrNull(organization.id),
          userId: linked.id,
          previous: { rate: previousAmount, payBasis: initial?.payBasis ?? null },
          next: { rate: nextAmount, payBasis: rates.payBasis },
          effectiveAt: decision instanceof Date ? decision : new Date(),
          seedEffective: manager.createdAt ?? null,
        })
      }
      const baseline = linked && (await linkedPayBaseline(linked, organization.id, getUser))
      const id = await saveManager(organization.id, manager)
      if (baseline) {
        await saveUser(
          linkedAccountToSave(baseline, rates, { payChanged, emailBefore: initial?.email }),
          organization.id,
          undefined,
          // Partial update of the changed pay fields only (rulebook §1, `userProfileWriteFields`).
          { baseline, payHistoryRows: historyRows }
        )
      }
      onSaved(id)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Failed to save manager'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card pad stack">
      {payDialogs}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <FormLabel required>First Name</FormLabel>
          <FormInput aria-label="First Name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
        </div>
        <div>
          <FormLabel required>Last Name</FormLabel>
          <FormInput aria-label="Last Name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
        </div>
        <div>
          <FormLabel required>Email</FormLabel>
          <FormInput aria-label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </div>
        <div>
          <FormLabel required>Mobile</FormLabel>
          <FormInput aria-label="Mobile" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required />
        </div>
        <div>
          <FormLabel required>Trade type</FormLabel>
          <FormSelect
            aria-label="Trade type"
            value={form.tradeTypePreset}
            onChange={(e) => setForm({ ...form, tradeTypePreset: e.target.value })}
            required
          >
            <option value="">Select trade type</option>
            {STAFF_TRADE_TYPES.map((trade) => (
              <option key={trade} value={trade}>
                {trade}
              </option>
            ))}
          </FormSelect>
        </div>
        {form.tradeTypePreset === 'Other' ? (
          <div>
            <FormLabel required>Custom trade</FormLabel>
            <FormInput
              aria-label="Custom trade"
              value={form.tradeTypeCustom}
              onChange={(e) => setForm({ ...form, tradeTypeCustom: e.target.value })}
              required
            />
          </div>
        ) : null}
        <PayBasisFields
          payBasis={form.payBasis}
          amount={form.rateAmount}
          onChange={(next) => setForm({ ...form, payBasis: next.payBasis, rateAmount: next.amount })}
        />
        <div>
          <FormLabel>Department</FormLabel>
          <FormInput aria-label="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
        </div>
        <div className="md:col-span-2">
          <FormLabel>Notes</FormLabel>
          <FormTextarea aria-label="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </div>
      </div>
      <FormActions saving={saving} submitLabel={initial ? 'Save manager' : 'Create manager'} cancelHref={backHref} error={error} />
    </form>
  )
}
