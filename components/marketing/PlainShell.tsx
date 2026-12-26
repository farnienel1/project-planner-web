import type { ReactNode } from 'react'
import { LogoMark } from '@/components/marketing/LogoMark'
import { COMPANY } from '@/lib/marketing/content'

/**
 * The legal pages as the phone apps open them: the same words, no menu, no prices, no trial and no way to pay or to
 * sign up. Google and Apple refuse an app whose own links lead to another way to pay.
 */
export function PlainShell({ children }: { children: ReactNode }) {
  return (
    <div className="mkt">
      <header className="nav">
        <div className="wrap">
          <span className="logo">
            <LogoMark />
            <span className="lt">Project Planner</span>
          </span>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer>
        <div className="wrap">
          <p className="muted small">
            © {new Date().getFullYear()} {COMPANY.legalName}
          </p>
        </div>
      </footer>
    </div>
  )
}
