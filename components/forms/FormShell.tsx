'use client'

import Link from 'next/link'
import { ErrorBanner } from '@/components/dashboard/PageShell'

export function FormLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="mb-1 block text-[13.5px] font-semibold text-(--ink2)">
      {children}
      {required && <span className="text-red-500"> *</span>}
    </label>
  )
}

export function FormInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`pp-in ${props.className || ''}`}
    />
  )
}

export function FormSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`pp-in ${props.className || ''}`}
    />
  )
}

export function FormTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`pp-in ${props.className || ''}`}
    />
  )
}

export function FormBackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="btn sm ghost mb-4">
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
      </svg>
      {label}
    </Link>
  )
}

export function FormActions({
  saving,
  submitLabel,
  cancelHref,
  disabled = false,
  error,
}: {
  saving: boolean
  submitLabel: string
  cancelHref: string
  /** Disables submit without the "Saving…" label (e.g. while the form's starting values reload). */
  disabled?: boolean
  /** Why the save was refused: above the button that was pressed, not at the top of a long form. */
  error?: string | null
}) {
  return (
    <div className="flex flex-wrap gap-3 pt-4">
      {error ? (
        <div role="alert" className="basis-full">
          <ErrorBanner message={error} />
        </div>
      ) : null}
      <button
        type="submit"
        disabled={saving || disabled}
        className="btn primary disabled:opacity-50!"
      >
        {saving ? 'Saving…' : submitLabel}
      </button>
      <Link href={cancelHref} className="btn">
        Cancel
      </Link>
    </div>
  )
}
