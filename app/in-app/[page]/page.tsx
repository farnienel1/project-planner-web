import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { legalDocumentById } from '@/lib/legal/customerLegalPack'
import { LegalPage } from '@/components/marketing/LegalPage'
import { PlainShell } from '@/components/marketing/PlainShell'
import { ProcessorsPage } from '@/components/marketing/ProcessorsPage'

/** `/in-app/privacy`, `/in-app/terms`, `/in-app/processors`: what the phone apps open. The public pages stay as they are. */
const PAGES = {
  privacy: { title: 'Privacy Policy', body: <LegalPage document={legalDocumentById('privacy')} heading="Privacy Policy" /> },
  terms: { title: 'Terms of Service', body: <LegalPage document={legalDocumentById('saas')} heading="Terms of Service" /> },
  processors: { title: 'Processors', body: <ProcessorsPage base="/in-app" /> },
}
type Page = keyof typeof PAGES
type Props = { params: Promise<{ page: string }> }

export const dynamicParams = false
export const generateStaticParams = () => Object.keys(PAGES).map((page) => ({ page }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { page } = await params
  // Search engines keep the public page only.
  return { title: `${PAGES[page as Page]?.title ?? 'Legal'} | Project Planner`, robots: { index: false }, alternates: { canonical: `/${page}` } }
}

export default async function InAppLegalRoute({ params }: Props) {
  const { page } = await params
  if (!Object.hasOwn(PAGES, page)) notFound()
  return <PlainShell>{PAGES[page as Page].body}</PlainShell>
}
