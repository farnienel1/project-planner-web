import Link from 'next/link'
import { MktIcon } from '@/components/marketing/icons'
import {
  ACCOUNT_DELETION_EMAIL_HREF,
  ACCOUNT_DELETION_PAGE as COPY,
  ACCOUNT_DELETION_SIGN_IN_HREF,
} from '@/lib/legal/accountDeletionPage'
import { PRIVACY_PATH, PROCESSORS_PATH } from '@/lib/legal/processors'

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="deletion-list">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

/** Information only: two links (sign in, email). No form and no request, so the page can never delete anything. */
export function AccountDeletionPage() {
  return (
    <div className="page">
      <div className="phero">
        <div className="wrap">
          <span className="eyebrow" data-hue="lib">
            <i>
              <MktIcon name="file" size={13} />
            </i>
            Legal
          </span>
          <h1>{COPY.heading}</h1>
          <p>{COPY.intro}</p>
        </div>
      </div>
      <section className="s" style={{ paddingTop: 20 }}>
        <div className="wrap" style={{ maxWidth: 880 }}>
          <article className="card pad prose deletion-page">
            <p>{COPY.provider}</p>

            <h2>{COPY.steps.title}</h2>
            <ol className="deletion-list">
              {COPY.steps.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
            <Link href={ACCOUNT_DELETION_SIGN_IN_HREF} className="btn primary deletion-action">
              {COPY.steps.button}
            </Link>
            <p className="muted small">{COPY.steps.note}</p>

            <h2>{COPY.superAdmin.title}</h2>
            <Bullets items={COPY.superAdmin.items} />

            <h2>{COPY.cannotSignIn.title}</h2>
            <p>{COPY.cannotSignIn.body}</p>
            <a href={ACCOUNT_DELETION_EMAIL_HREF} className="btn deletion-action">
              <MktIcon name="mail" size={18} />
              {COPY.cannotSignIn.emailLabel}
            </a>

            <h2>{COPY.removed.title}</h2>
            <Bullets items={COPY.removed.items} />

            <h2>{COPY.kept.title}</h2>
            <Bullets items={COPY.kept.items} />

            <p className="muted small" style={{ marginTop: 28 }}>
              Related: <Link href={PRIVACY_PATH}>Privacy Policy</Link>
              {' · '}
              <Link href={PROCESSORS_PATH}>Processors</Link>
            </p>
          </article>
        </div>
      </section>
    </div>
  )
}
