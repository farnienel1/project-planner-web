/**
 * iOS parity source: Views/SubcontractorsView.swift
 * Spec: docs/ios-parity/sections/08-sub-contractors.md
 */
'use client'

import { FormEvent, Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { PlusIcon, UserGroupIcon } from '@heroicons/react/24/solid'
import type { Subcontractor, SubcontractorContact } from '@/types'
import { plainErrorMessage } from '@/lib/errors/plainError'
import { useAuthStore } from '@/lib/stores/authStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { canManageSubcontractors } from '@/lib/permissions'
import { useCreateQuery } from '@/lib/navigation/useCreateQuery'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { IosFormModal } from '@/components/ios/primitives'
import { usePageOpen } from '@/lib/client/usePageOpen'
import { SubcontractorDocumentsSection } from '@/components/subcontractors/SubcontractorDocumentsSection'
import { tidyUkPostcodesInText } from '@/lib/maps/ukPostcode'
import {
  SUBCONTRACTOR_ALL_TRADES,
  SUBCONTRACTOR_CONTACT_POSITIONS,
  SUBCONTRACTOR_DEFAULT_POSITION,
  subcontractorContactFields,
  subcontractorContactNameParts,
  subcontractorContactReady,
  subcontractorContactsWith,
  subcontractorFirmInTrade,
  subcontractorFirmList,
  subcontractorFirmMatches,
  subcontractorFirmReady,
  subcontractorTrades,
} from '@/lib/canonical'

export function SubcontractorsScreen({ selectedId }: { selectedId?: string }) {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-(--blue)" />
        </div>
      }
    >
      <SubcontractorsScreenInner selectedId={selectedId} />
    </Suspense>
  )
}

function firmHref(id: string | undefined, trade: string) {
  const base = id ? `/dashboard/sub-contractors/${id}` : '/dashboard/sub-contractors'
  if (!trade || trade === SUBCONTRACTOR_ALL_TRADES) return base
  return `${base}?trade=${encodeURIComponent(trade)}`
}

function SubcontractorsScreenInner({ selectedId }: { selectedId?: string }) {
  const router = useRouter()
  const pageOpen = usePageOpen()
  const searchParams = useSearchParams()
  const { user, organization } = useAuthStore()
  const { subcontractors, loading, error, loadSubcontractors, saveSubcontractor, deleteSubcontractor } =
    useSubcontractorStore()
  const [search, setSearch] = useState('')
  const trade = searchParams.get('trade') || SUBCONTRACTOR_ALL_TRADES
  const [editor, setEditor] = useState<Subcontractor | null>(null)
  const [operativeEditor, setOperativeEditor] = useState<{ firm: Subcontractor; contact?: SubcontractorContact } | null>(
    null
  )
  const canManage = canManageSubcontractors(user)

  useEffect(() => {
    if (user && !canManage) router.replace('/dashboard')
  }, [user, canManage, router])

  useCreateQuery(canManage, () => setEditor(emptyFirm()))

  useEffect(() => {
    if (organization?.id) loadSubcontractors(organization.id)
  }, [organization?.id, loadSubcontractors])

  const trades = useMemo(() => subcontractorTrades(subcontractors), [subcontractors])
  const filtered = useMemo(() => subcontractorFirmList(subcontractors, { trade, query: search }), [subcontractors, search, trade])

  const selected = filtered.find((row) => row.id === selectedId) || filtered[0] || null
  const operativeCount = subcontractors.reduce((sum, row) => sum + row.contacts.length, 0)

  function chooseTrade(next: string) {
    const first = subcontractorFirmList(subcontractors, { trade: next, query: search })[0]
    if (first) router.push(firmHref(first.id, next))
    else router.push(firmHref(undefined, next))
  }

  useEffect(() => {
    if (loading || subcontractors.length === 0) return
    const inFilter = selectedId ? filtered.some((row) => row.id === selectedId) : false
    if (inFilter) return
    const first = filtered[0]
    if (first) router.replace(firmHref(first.id, trade))
    else if (selectedId) router.replace(firmHref(undefined, trade))
  }, [loading, subcontractors.length, selectedId, trade, filtered, router])

  if (!user || !canManage) return null
  if (loading && subcontractors.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-(--blue)" />
      </div>
    )
  }

  const initials = (name: string) =>
    name
      .split(' ')
      .filter(Boolean)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'SC'

  const list = (
    <div className="stack" style={{ gap: 12 }}>
      {filtered.length === 0 && subcontractors.length > 0 ? (
        <p className="py-8 text-center text-[15px] text-(--ink3)">No sub contractors match.</p>
      ) : filtered.length === 0 && error ? (
        <div className="empty card pad">
          <h3>Could not load sub contractors</h3>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty card pad">
          <h3>No sub contractors yet</h3>
          <p>Add your first sub contractor to start booking them to projects and small works.</p>
          <button type="button" className="btn primary" onClick={() => setEditor(emptyFirm())}>
            New sub contractor
          </button>
        </div>
      ) : (
        <div className="rows">
          {filtered.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => router.push(firmHref(row.id, trade))}
              className={`ritem ${selected?.id === row.id ? 'sel' : ''}`}
              data-hue="sched"
            >
              <span className="ico-chip" style={{ borderRadius: 12 }}>
                {initials(row.name)}
              </span>
              <span className="grow">
                <span className="t">{row.name}</span>
                <span className="s">
                  {row.contacts.map((c) => c.name).filter(Boolean).slice(0, 3).join(', ') || 'Roster on record'}
                </span>
              </span>
              <span className="row" style={{ gap: 6 }}>
                <span className="pill" data-hue="daily">
                  {row.subcontractorType}
                </span>
                <span className="count soft">{row.contacts.length}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )

  const detail = selected ? (
    <section className="card pad" data-hue="sched">
      <div className="row" style={{ marginBottom: 16 }}>
        <span className="ico-chip lg" style={{ borderRadius: 24 }}>
          {initials(selected.name)}
        </span>
        <div className="grow">
          <h2 className="h2" style={{ fontSize: 22 }}>{selected.name}</h2>
          <span className="pill" data-hue="daily">
            {selected.subcontractorType}
          </span>
          {selected.website ? <p className="small" style={{ marginTop: 6 }}>{selected.website}</p> : null}
          {selected.address ? <p className="muted small">{tidyUkPostcodesInText(selected.address)}</p> : null}
        </div>
        <button type="button" onClick={() => setEditor(selected)} className="btn">
          Edit
        </button>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <h3 className="h2 grow" style={{ fontSize: 16 }}>
          Roster · {selected.contacts.length} operative{selected.contacts.length === 1 ? '' : 's'}
        </h3>
        <button type="button" className="btn sm tint" onClick={() => setOperativeEditor({ firm: selected })}>
          Add operative
        </button>
      </div>
      {selected.contacts.length === 0 ? (
        <p className="muted">No operatives added yet.</p>
      ) : (
        <div className="rows">
          {selected.contacts.map((contact) => (
            <button
              key={contact.id}
              type="button"
              className="ritem"
              style={{ boxShadow: 'none', background: 'var(--soft)' }}
              onClick={() => setOperativeEditor({ firm: selected, contact })}
            >
              <span className="ico-chip" data-hue="daily">
                {initials(contact.name)}
              </span>
              <span className="grow">
                <span className="t">{contact.name}</span>
                <span className="s">
                  {[contact.position, contact.tradeType, contact.email, contact.contactNumber].filter(Boolean).join(' · ') ||
                    selected.subcontractorType}
                </span>
              </span>
              <span className="btn sm">Edit</span>
            </button>
          ))}
        </div>
      )}
      {organization?.id && user ? (
        <SubcontractorDocumentsSection
          key={selected.id}
          organizationId={organization.id}
          subcontractorId={selected.id}
          firmName={selected.name}
          documents={selected.documents}
          user={user}
        />
      ) : null}
    </section>
  ) : (
    <div className="empty card pad">
      <h3>Select a firm</h3>
      <p>See its roster, add operatives, upload its insurance and RAMS, and edit firm details.</p>
    </div>
  )

  return (
    <div className="stack" data-hue="sched">
      <div className="phead" data-hue="sched">
        <div className="badge-ico">
          <UserGroupIcon className="h-6 w-6" />
        </div>
        <div>
          <h1>Sub contractors</h1>
          <div className="sub">
            Your sub contractors · {subcontractors.length} firm{subcontractors.length === 1 ? '' : 's'} · {operativeCount}{' '}
            operative{operativeCount === 1 ? '' : 's'}
          </div>
        </div>
        <div className="acts">
          <button type="button" className="btn primary" onClick={() => setEditor(emptyFirm())}>
            <PlusIcon className="h-4 w-4" />
            New sub contractor
          </button>
        </div>
      </div>
      {error ? <p className="banner" data-hue="red">{error}</p> : null}
      <div className="row wrap" style={{ marginBottom: 2 }}>
        <div className="chips">
          {[SUBCONTRACTOR_ALL_TRADES, ...trades].map((item) => (
            <button
              key={item}
              type="button"
              className={`chip ${trade === item ? 'on' : ''}`}
              data-hue="sched"
              onClick={() => chooseTrade(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <span className="grow" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search firms or trades…"
          className="in"
          style={{ maxWidth: 280 }}
          aria-label="Search firms or trades"
        />
      </div>
      <div className="grid gmaster">
        {list}
        <div style={{ position: 'sticky', top: 10 }}>{detail}</div>
      </div>
      {editor ? (
        <FirmEditor
          value={editor}
          tradeSuggestions={trades}
          onCancel={() => setEditor(null)}
          onSave={async (next) => {
            if (!organization?.id) return
            await saveSubcontractor(organization.id, next, editor)
            setEditor(null)
            // A firm the current trade chip or search would hide is not selectable, so the page used to jump to
            // another firm and its documents panel (owner report 25 Nov). Show the saved firm.
            if (!subcontractorFirmMatches(next, search)) setSearch('')
            if (pageOpen.current) router.push(firmHref(next.id, subcontractorFirmInTrade(next, trade) ? trade : SUBCONTRACTOR_ALL_TRADES))
          }}
          onDelete={
            subcontractors.some((row) => row.id === editor.id)
              ? async () => {
                  if (!organization?.id) return
                  if (!window.confirm(`Delete ${editor.name}?`)) return
                  await deleteSubcontractor(organization.id, editor.id)
                  setEditor(null)
                  if (pageOpen.current) router.push(firmHref(undefined, trade))
                }
              : undefined
          }
        />
      ) : null}
      {operativeEditor ? (
        <OperativeEditor
          firmName={operativeEditor.firm.name}
          value={operativeEditor.contact}
          onCancel={() => setOperativeEditor(null)}
          onSave={async (contact) => {
            if (!organization?.id) return
            const firm = operativeEditor.firm
            await saveSubcontractor(organization.id, { ...firm, contacts: subcontractorContactsWith(firm.contacts, contact), updatedAt: new Date() }, firm)
            setOperativeEditor(null)
          }}
        />
      ) : null}
    </div>
  )
}

function emptyFirm(): Subcontractor {
  return {
    id: newUuid(),
    name: '',
    subcontractorType: '',
    website: '',
    address: '',
    contacts: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

function FirmEditor({
  value,
  tradeSuggestions,
  onCancel,
  onSave,
  onDelete,
}: {
  value: Subcontractor
  tradeSuggestions: string[]
  onCancel: () => void
  onSave: (next: Subcontractor) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const valid = subcontractorFirmReady(draft)
  return (
    <IosFormModal
      title={value.name ? 'Edit sub contractor' : 'New sub contractor'}
      error={refused}
      onCancel={onCancel}
      saving={saving}
      footer={
        <button
          type="submit"
          form="firm-editor"
          disabled={!valid || saving}
          className="w-full rounded-xl bg-(--blue) py-3 font-semibold text-white disabled:opacity-50"
        >
          Save
        </button>
      }
    >
      <form
        id="firm-editor"
        onSubmit={async (event: FormEvent) => {
          event.preventDefault()
          if (!valid) return
          setSaving(true)
          setRefused(null)
          try {
            await onSave({
              ...draft,
              name: draft.name.trim(),
              subcontractorType: draft.subcontractorType.trim(),
              website: draft.website?.trim(),
              address: draft.address?.trim(),
              updatedAt: new Date(),
            })
          } catch (error) {
            setRefused(plainErrorMessage(error, 'Could not save this sub contractor. Try again.'))
          } finally {
            setSaving(false)
          }
        }}
        className="space-y-3"
      >
        <label className="block text-sm font-medium">
          Sub Contractor Name *
          <input
            required
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Enter sub contractor name"
            className="mt-1 w-full rounded-lg border px-3 py-2"
          />
        </label>
        <label className="block text-sm font-medium">
          Trade *
          <input
            required
            list="trade-suggestions"
            value={draft.subcontractorType}
            onChange={(e) => setDraft({ ...draft, subcontractorType: e.target.value })}
            placeholder="Enter trade type here"
            className="mt-1 w-full rounded-lg border px-3 py-2"
          />
          <datalist id="trade-suggestions">
            {tradeSuggestions.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </label>
        <label className="block text-sm font-medium">
          Website · optional
          <input value={draft.website || ''} onChange={(e) => setDraft({ ...draft, website: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          Address · optional
          <input value={draft.address || ''} onChange={(e) => setDraft({ ...draft, address: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" />
        </label>
        <p className="text-[13px] text-(--ink3)">Names only · no logins</p>
        {onDelete ? (
          <button type="button" onClick={() => {
              setRefused(null)
              setSaving(true)
              void onDelete()
                .catch((error: unknown) => setRefused(plainErrorMessage(error, 'Could not delete this sub contractor. Try again.')))
                .finally(() => setSaving(false))
            }} className="text-sm font-semibold text-red-600">
            Delete
          </button>
        ) : null}
      </form>
    </IosFormModal>
  )
}

function OperativeEditor({
  firmName,
  value,
  onCancel,
  onSave,
}: {
  firmName: string
  value?: SubcontractorContact
  onCancel: () => void
  onSave: (contact: SubcontractorContact) => Promise<void>
}) {
  const [first, setFirst] = useState(() => subcontractorContactNameParts(value?.name).firstName)
  const [last, setLast] = useState(() => subcontractorContactNameParts(value?.name).lastName)
  const [email, setEmail] = useState(value?.email || '')
  const [phone, setPhone] = useState(value?.contactNumber || '')
  const [position, setPosition] = useState<string>(value?.position || SUBCONTRACTOR_DEFAULT_POSITION)
  const [tradeType, setTradeType] = useState(value?.tradeType || '')
  const [saving, setSaving] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const valid = subcontractorContactReady({ firstName: first, lastName: last })
  return (
    <IosFormModal
      title={value ? 'Edit operative' : 'Add operative'}
      error={refused}
      onCancel={onCancel}
      saving={saving}
      footer={
        <button
          type="submit"
          form="op-editor"
          disabled={!valid || saving}
          className="w-full rounded-xl bg-(--blue) py-3 font-semibold text-white disabled:opacity-50"
        >
          Save
        </button>
      }
    >
      <form
        id="op-editor"
        onSubmit={async (event: FormEvent) => {
          event.preventDefault()
          const contact = subcontractorContactFields(
            {
              id: value?.id || newUuid(),
              firstName: first,
              lastName: last,
              email,
              contactNumber: phone,
              position,
              tradeType,
              createdAtMs: value?.createdAt?.getTime(),
            },
            { nowMs: Date.now() }
          )
          if (!contact) return
          const { createdAtMs, ...rest } = contact
          setSaving(true)
          setRefused(null)
          try {
            await onSave({ ...rest, tradeType: rest.tradeType ?? '', createdAt: new Date(createdAtMs) })
          } catch (error) {
            setRefused(plainErrorMessage(error, 'Could not save this operative. Try again.'))
          } finally {
            setSaving(false)
          }
        }}
        className="space-y-3"
      >
        <p className="text-[13px] text-(--ink3)">Adding to this firm&apos;s roster · {firmName}</p>
        <label className="block text-sm font-medium">
          First name *
          <input required value={first} onChange={(e) => setFirst(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          Last name *
          <input required value={last} onChange={(e) => setLast(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          Phone
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          Position
          <select value={position} onChange={(e) => setPosition(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
            {SUBCONTRACTOR_CONTACT_POSITIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Trade type
          <input value={tradeType} onChange={(e) => setTradeType(e.target.value)} placeholder="Search trade type suggestions" className="mt-1 w-full rounded-lg border px-3 py-2" />
        </label>
      </form>
    </IosFormModal>
  )
}
