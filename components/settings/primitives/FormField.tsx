import { useId, type ReactNode } from 'react'
import { labelledControl } from './labelledControl'

export function FormField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const { htmlFor, control } = labelledControl(children, useId())
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-semibold text-(--ink)">{label}</label>
      {control}
      {hint && <p className="text-[12.5px] leading-relaxed text-(--ink3)">{hint}</p>}
    </div>
  )
}
