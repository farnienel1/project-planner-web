import type { ReactNode } from 'react'

/**
 * Fields that cannot be changed while the form saves: what is saved was read when Save was pressed, so a word typed
 * while its files go up would be lost with the closed form. Buttons that stay usable (Cancel) go outside it.
 */
export function HeldWhileSaving({ saving, children }: { saving: boolean; children?: ReactNode }) {
  return (
    <div inert={saving} style={{ display: 'contents' }}>
      {children}
    </div>
  )
}
