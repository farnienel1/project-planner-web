'use client'

/**
 * Rulebook 1.40.0 §4.4 (owner decisions 11 Nov H28–H35): manual annual-leave adjustments on screen.
 *
 * `LeaveAdjustmentsList` — the person sees each adjustment (amount, reason, date) on My leave; admins and their line
 * managers see the history with who made it on the person's annual leave page. `LeaveAdjustmentForm` — add or take
 * off days for this leave year with a reason (online only; admins and the person's line managers, never the person).
 * Every rule is the rulebook's: `annualLeaveAdjustmentValidationError`, `annualLeaveAdjustmentLabel`, `canAdjustAnnualLeave`,
 * and what a save whose answer was lost is told (`annualLeaveAdjustmentSaveMessage`, through `leaveAdjustmentAnswer`).
 */

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useRef, useState } from 'react'
import { leaveAdjustmentAnswer, type AnnualLeaveAdjustmentSave, type LeaveAdjustmentFormState } from '@/lib/annualLeave/leaveAdjustments'
import { organizationTimeText } from '@/lib/orgTime/organizationWeek'
import {
  ANNUAL_LEAVE_ADJUSTMENT_COPY,
  ANNUAL_LEAVE_ADJUSTMENT_MAX_DAYS,
  ANNUAL_LEAVE_ADJUSTMENT_MIN_DAYS,
  ANNUAL_LEAVE_ADJUSTMENT_STEP_DAYS,
  annualLeaveAdjustmentPreview,
  annualLeaveAdjustmentTitle,
  ANNUAL_LEAVE_ADJUSTMENT_NOTE,
  ANNUAL_LEAVE_ADJUSTMENT_REASON_MAX,
  LEAVE_NOTE_HINT,
  annualLeaveAdjustmentAuthorName,
  annualLeaveAdjustmentLabel,
  annualLeaveAdjustmentValidationError,
  type AnnualLeaveAdjustment,
} from '@/lib/canonical'

function when(ms: number | null): string {
  return ms ? organizationTimeText(new Date(ms), 'd MMM yyyy') : 'Saving…'
}

export function LeaveAdjustmentsList({
  adjustments,
  yearKey,
  showAuthor,
  hasAllowance,
  roster = [],
}: {
  /** The organisation roster: the author is shown by name from it (`annualLeaveAdjustmentAuthorName`, by `createdBy`). */
  roster?: ReadonlyArray<{ id: string; email?: string | null; firstName?: string | null; surname?: string | null; formerUserIds?: string[] | null }>
  adjustments: AnnualLeaveAdjustment[]
  /** The leave year shown (`annualLeaveBalance.yearKey`): only its adjustments are listed. */
  yearKey: string
  /** True for admins and line managers (the history with who made each one). */
  showAuthor: boolean
  hasAllowance: boolean
}) {
  const rows = adjustments.filter((row) => row.yearKey === yearKey)
  if (rows.length === 0) return null
  return (
    <section className="rounded-2xl border border-slate-200 bg-(--card) p-4 shadow-xs">
      <p className="text-sm font-bold text-slate-900">Adjustments this leave year</p>
      {!hasAllowance ? (
        <p className="mt-0.5 text-xs text-slate-500">Kept, but not counted while there is no paid allowance.</p>
      ) : null}
      <ul className="mt-2 divide-y divide-slate-100">
        {rows.map((row) => (
          <li key={row.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="text-sm text-slate-800">{row.reason || 'No reason given'}</p>
              <p className="text-xs text-slate-500">
                {when(row.createdAtMs)}
                {showAuthor ? ` · by ${annualLeaveAdjustmentAuthorName(row, roster as never)}` : ''}
              </p>
            </div>
            <span className={`shrink-0 text-sm font-bold ${row.days < 0 ? 'text-(--red)' : 'text-emerald-700'}`}>
              {annualLeaveAdjustmentLabel(row.days)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function LeaveAdjustmentForm({
  personName,
  remaining,
  onSave,
}: {
  personName: string
  /** Remaining now (`annualLeaveBalance.remaining`), to show what it becomes. */
  remaining: number | null
  /** `onLater`: the server answered after the wait (the form said it is not known yet). True when the form showed it. */
  onSave: (days: number, reason: string, onLater: (save: AnnualLeaveAdjustmentSave) => boolean) => Promise<AnnualLeaveAdjustmentSave>
}) {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState(1)
  const [direction, setDirection] = useState<'add' | 'remove'>('add')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Not a failure: it is not known yet, or an earlier press was saved. */
  const [note, setNote] = useState<string | null>(null)
  const signed = direction === 'add' ? days : -days
  const preview = remaining == null ? null : annualLeaveAdjustmentPreview({ remaining, days: signed })
  /** What the form holds when an answer comes; null once the page is left. */
  const now = useRef<LeaveAdjustmentFormState | null>(null)
  useEffect(() => {
    now.current = { open, saving, days: signed, reason }
  }, [open, saving, signed, reason])
  useEffect(
    () => () => {
      now.current = null
    },
    []
  )

  if (!open) {
    return (
      <>
        <button
          type="button"
          onClick={() => {
            setNote(null)
            setOpen(true)
          }}
          className="w-full rounded-2xl border border-slate-200 bg-white py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          {ANNUAL_LEAVE_ADJUSTMENT_COPY.heading}
        </button>
        {note ? <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{note}</p> : null}
      </>
    )
  }

  /** True when the form showed it. */
  const show = (save: AnnualLeaveAdjustmentSave, sent: { days: number; reason: string }, late = false): boolean => {
    const answer = now.current && leaveAdjustmentAnswer({ save, sent, now: now.current, late })
    if (!answer) return false
    setError(answer.error)
    setNote(answer.note)
    if (answer.closes) {
      setOpen(false)
      setReason('')
      setDays(1)
      setDirection('add')
    }
    return true
  }

  const save = async () => {
    const problem = annualLeaveAdjustmentValidationError({ days: signed, reason })
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError(null)
    setNote(null)
    try {
      const sent = { days: signed, reason }
      show(await onSave(signed, reason, (late) => show(late, sent, true)), sent)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, ANNUAL_LEAVE_ADJUSTMENT_COPY.failed))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-(--card) p-4 shadow-xs">
      <p className="text-sm font-bold text-slate-900">{annualLeaveAdjustmentTitle(personName)}</p>
      <p className="mt-0.5 text-xs text-slate-500">{ANNUAL_LEAVE_ADJUSTMENT_NOTE}</p>
      <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Add or take off">
        {(['add', 'remove'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={direction === value}
            onClick={() => setDirection(value)}
            className={`rounded-xl border py-2.5 text-sm font-semibold ${
              direction === value ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            {value === 'add' ? ANNUAL_LEAVE_ADJUSTMENT_COPY.addDays : ANNUAL_LEAVE_ADJUSTMENT_COPY.takeOffDays}
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
        <button
          type="button"
          aria-label="Half a day less"
          className="h-9 w-9 rounded-lg border border-slate-200 text-lg font-bold"
          onClick={() => setDays((value) => Math.max(ANNUAL_LEAVE_ADJUSTMENT_MIN_DAYS, value - ANNUAL_LEAVE_ADJUSTMENT_STEP_DAYS))}
        >
          −
        </button>
        <span className="text-lg font-bold text-slate-900">{annualLeaveAdjustmentLabel(signed)}</span>
        <button
          type="button"
          aria-label="Half a day more"
          className="h-9 w-9 rounded-lg border border-slate-200 text-lg font-bold"
          onClick={() => setDays((value) => Math.min(ANNUAL_LEAVE_ADJUSTMENT_MAX_DAYS, value + ANNUAL_LEAVE_ADJUSTMENT_STEP_DAYS))}
        >
          +
        </button>
      </div>
      <label className="mt-3 block text-[11px] font-bold uppercase tracking-widest text-slate-400" htmlFor="leave-adjust-reason">
        {ANNUAL_LEAVE_ADJUSTMENT_COPY.reasonLabel}
      </label>
      <textarea
        id="leave-adjust-reason"
        value={reason}
        maxLength={ANNUAL_LEAVE_ADJUSTMENT_REASON_MAX}
        onChange={(event) => setReason(event.target.value)}
        rows={2}
        placeholder="For example: long service day, or unpaid day off"
        aria-describedby="leave-adjust-hint"
        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
      />
      <p id="leave-adjust-hint" className="mt-1 text-xs text-slate-500">{LEAVE_NOTE_HINT}</p>
      {preview ? (
        <p className={`mt-2 text-xs ${preview.belowZero ? 'font-semibold text-(--red)' : 'text-slate-500'}`}>{preview.text}</p>
      ) : null}
      {error ? <p role="alert" className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
      {note ? <p role="status" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{note}</p> : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" className="rounded-xl border border-slate-200 py-2.5 text-sm font-semibold" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {saving ? ANNUAL_LEAVE_ADJUSTMENT_COPY.saving : ANNUAL_LEAVE_ADJUSTMENT_COPY.save}
        </button>
      </div>
    </section>
  )
}
