import type { ComponentType } from 'react'
import { reportCaught } from '@/lib/clientErrors/reportCaught'

/** Home's map card when its script did not arrive. The rest of Home stays; only a reload asks for the script again. */
export function MapNotLoaded() {
  return (
    <section className="dash-card" aria-label="Site map">
      <p className="dash-empty">The map could not be loaded. Reload the page.</p>
    </section>
  )
}

/** The map card's script, or `MapNotLoaded` in its place. */
export function orMapNotLoaded<Props>(card: Promise<{ default: ComponentType<Props> }>): Promise<{ default: ComponentType<Props> }> {
  return card.catch((error) => {
    reportCaught(error)
    return { default: MapNotLoaded }
  })
}
