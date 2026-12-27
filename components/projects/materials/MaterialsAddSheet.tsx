'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { afterPrimaryWrite } from '@/lib/client/afterPrimaryWrite'
import { materialLineNeedsClaim } from '@/lib/materials/materialLineAccess'
import { notifyMaterialOrderPlaced } from '@/lib/materials/materialOrderNotifications'
import { staffAccountRole } from '@/lib/permissions'
import { useMaterialCatalogStore } from '@/lib/stores/materialCatalogStore'
import { useMaterialProjectStore } from '@/lib/stores/materialProjectStore'
import { searchMaterialCatalogue, type MaterialSuggestion } from '@/lib/materials/materialCatalogSearch'
import { FormInput, FormLabel, FormTextarea } from '@/components/forms/FormShell'
import { ErrorBanner } from '@/components/dashboard/PageShell'
import type { MaterialContentMeasure, Project, ProjectMaterialLine } from '@/types'
import { jobRecordRows, materialBrandText, materialLineText, materialQuantityError, materialSizeText, personSignatureName } from '@/lib/canonical'
import {
  OrderUnitFields,
  orderUnitDraftFrom,
  orderUnitDraftValues,
  type OrderUnitDraft,
} from '@/components/materials/OrderUnitFields'

type Props = {
  project: Project
  /** The day a new line is saved on: the company's midnight of the picked day. */
  selectedDate: Date
  existing?: ProjectMaterialLine | null
  onClose: () => void
  onSaved: () => void
}

export function MaterialsAddSheet({ project, selectedDate, existing, onClose, onSaved }: Props) {
  const { organization, user } = useAuthStore()
  const { items: catalogue, loadItems, addItemFromLine } = useMaterialCatalogStore()
  const { materials, saveMaterialLine, error: storeError } = useMaterialProjectStore()

  const [name, setName] = useState(existing?.material || '')
  const [search, setSearch] = useState('')
  const [quantity, setQuantity] = useState(existing ? String(existing.quantity) : '1')
  // Rulebook 1.48.0 §28: the order unit and what is in one (read from the old unit and length for older lines).
  const [quantityDraft, setQuantityDraft] = useState<OrderUnitDraft>(() =>
    orderUnitDraftFrom(existing ?? { orderUnit: 'Each' })
  )
  const [brand, setBrand] = useState(existing?.brand || '')
  const [productCode, setProductCode] = useState(existing?.productCode || '')
  const [notes, setNotes] = useState(existing?.notes || '')
  const [size, setSize] = useState(materialSizeText(existing?.size))
  const [category, setCategory] = useState(existing?.category || '')
  const [websiteURL, setWebsiteURL] = useState(existing?.websiteURL || '')
  const [catalogueItemId, setCatalogueItemId] = useState<string | undefined>(existing?.catalogueItemId)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [saving, setSaving] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const projectMaterials = useMemo(
    () => jobRecordRows(materials, project.id),
    [materials, project.id]
  )

  const suggestions = useMemo(
    () => searchMaterialCatalogue(search, catalogue, projectMaterials, 80),
    [search, catalogue, projectMaterials]
  )

  useEffect(() => {
    if (organization?.id) loadItems(organization.id)
  }, [organization?.id, loadItems])

  const applySuggestion = (s: MaterialSuggestion) => {
    setName(s.name)
    setSearch('')
    setBrand(s.brand)
    setProductCode(s.productCode || '')
    setQuantityDraft(orderUnitDraftFrom(s))
    setCatalogueItemId(s.catalogueItem?.id)
    setCategory(s.category || s.catalogueItem?.category || '')
    setSize(materialSizeText(s.catalogueItem?.size))
    setShowSuggestions(false)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id || !user) return
    const materialName = name.trim()
    if (!materialName) {
      setLocalError('Enter a material name')
      return
    }
    // Rulebook 1.48.0 (owner decision 3): whole numbers, except Metre, which may have decimals (12.5 m).
    // Checked only when the quantity, unit or contents changed, so an older line (2.5 boxes, a pallet in mm) can
    // still be saved to change its notes; its stored values are kept as they are.
    const original = existing ? orderUnitDraftFrom(existing) : null
    const quantityChanged = !existing || quantity.trim() !== String(existing.quantity)
    const unitChanged =
      !original ||
      original.orderUnit !== quantityDraft.orderUnit ||
      original.contentAmount.trim() !== quantityDraft.contentAmount.trim() ||
      (quantityDraft.contentAmount.trim() !== '' && original.contentMeasure !== quantityDraft.contentMeasure)
    const parsedQuantity = quantityChanged ? Number(quantity.trim().replace(',', '.')) : (existing?.quantity ?? 1)
    if (quantityChanged || unitChanged) {
      const quantityError = materialQuantityError(quantity.trim() ? parsedQuantity : null, quantityDraft.orderUnit)
      if (quantityError) {
        setLocalError(quantityError)
        return
      }
    }
    const content: { contentAmount: number | null; contentMeasure: MaterialContentMeasure | null } | { error: string } =
      unitChanged
        ? orderUnitDraftValues(quantityDraft)
        : { contentAmount: existing?.contentAmount ?? null, contentMeasure: existing?.contentMeasure ?? null }
    if ('error' in content) {
      setLocalError(content.error)
      return
    }
    setSaving(true)
    setLocalError(null)
    try {
      const displayName =
        existing?.addedBy ||
        personSignatureName({ firstName: user.firstName, surname: user.surname, email: user.email.split('@')[0] })
      await saveMaterialLine(organization.id, {
        id: existing?.id,
        quantity: parsedQuantity,
        orderUnit: quantityDraft.orderUnit,
        contentAmount: content.contentAmount,
        contentMeasure: content.contentMeasure,
        material: materialName,
        addedBy: displayName,
        addedByUserId: user.id,
        claimFirst: existing ? materialLineNeedsClaim(user, existing) : false,
        projectId: project.id,
        date: existing?.date || selectedDate,
        dayKey: existing?.dayKey,
        status: existing?.status || 'draft',
        brand: brand.trim() || undefined,
        productCode: productCode.trim() || undefined,
        catalogueItemId,
        notes: notes.trim() || undefined,
        size: size.trim() || undefined,
        category: category.trim() || undefined,
        websiteURL: websiteURL.trim() || undefined,
      }, existing)
      if (!existing) {
        // The job's managers (`materialOrderRecipients`). The line is saved; the inbox rows follow.
        void notifyMaterialOrderPlaced({
          organizationId: organization.id,
          project,
          materialName,
          addedByName: displayName,
          adder: user,
        }).catch(() => {})
      }
      // §28: a material an admin types on a job joins the company's catalogue, as on the iPhone. The line is saved.
      afterPrimaryWrite(
        'addItemFromLine',
        addItemFromLine(
          organization.id,
          {
            material: materialName,
            catalogueItemId,
            brand,
            productCode,
            orderUnit: quantityDraft.orderUnit,
            contentAmount: content.contentAmount,
            contentMeasure: content.contentMeasure,
            size,
            category,
          },
          { id: user.id, name: personSignatureName(user), role: staffAccountRole(user) }
        )
      )
      onSaved()
      onClose()
    } catch (err: unknown) {
      setLocalError(plainErrorMessage(err, 'Could not save material'))
    } finally {
      setSaving(false)
    }
  }

  const editing = Boolean(existing)

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <p className="text-base font-bold text-slate-900">{editing ? 'Edit material' : 'Add material'}</p>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600">
            ✕
          </button>
        </div>

        {(localError || storeError) && (
          <div className="stay-in-view in-panel mb-3" role="alert">
            <ErrorBanner message={localError || storeError || ''} />
          </div>
        )}

        <form onSubmit={submit} className="space-y-3">
          <div className="relative">
            <FormLabel>Search catalogue</FormLabel>
            <FormInput
              aria-label="Search catalogue"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setShowSuggestions(true)
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => {
                blurTimer.current = setTimeout(() => setShowSuggestions(false), 150)
              }}
              placeholder="Try 2.5mm LS or a product code"
              autoComplete="off"
            />
            {showSuggestions && search.trim() && suggestions.length === 0 ? (
              <p className="mt-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-500">
                No catalogue items match. Type a title below to add it anyway.
              </p>
            ) : null}
            {showSuggestions && suggestions.length > 0 && (
              <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                {search.trim() ? (
                  <li className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {suggestions.length} match{suggestions.length === 1 ? '' : 'es'}
                  </li>
                ) : null}
                {suggestions.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applySuggestion(s)}
                    >
                      <span className="font-medium text-slate-900">{s.name}</span>
                      <span className="ml-2 text-xs text-slate-500">
                        {materialBrandText(s.brand)}
                        {s.productCode ? ` · ${s.productCode}` : ''}
                        {s.category ? ` · ${s.category}` : ''}
                        {s.source === 'catalogue' ? ' · Catalogue' : ' · Recent'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <FormLabel required>Material title</FormLabel>
            <FormInput
              aria-label="Material title"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setCatalogueItemId(undefined)
              }}
              placeholder="Or type a name without using search"
              required
            />
          </div>

          <div>
            <FormLabel>{quantityDraft.orderUnit === 'Metre' ? 'Metres' : 'Quantity'}</FormLabel>
            <FormInput
              aria-label={quantityDraft.orderUnit === 'Metre' ? 'Metres' : 'Quantity'}
              type="number"
              min={0}
              step={quantityDraft.orderUnit === 'Metre' ? 'any' : 1}
              inputMode={quantityDraft.orderUnit === 'Metre' ? 'decimal' : 'numeric'}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <OrderUnitFields draft={quantityDraft} onChange={setQuantityDraft} />
          <p className="text-xs text-slate-500">
            Sent as:{' '}
            <span className="font-semibold text-slate-700">
              {materialLineText({
                quantity: Number(quantity.replace(',', '.')) || 0,
                orderUnit: quantityDraft.orderUnit,
                contentAmount: Number(quantityDraft.contentAmount.replace(',', '.')) || null,
                contentMeasure: quantityDraft.contentMeasure || null,
              })}
            </span>
          </p>

          <FormInput
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="Brand (optional)"
          />
          <FormInput
            value={productCode}
            onChange={(e) => setProductCode(e.target.value)}
            placeholder="Product code (optional)"
          />
          <FormInput
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category (optional)"
          />
          <FormInput value={size} onChange={(e) => setSize(e.target.value)} placeholder="Size (optional)" />

          <FormInput
            value={websiteURL}
            onChange={(e) => setWebsiteURL(e.target.value)}
            placeholder="Website · optional"
          />
          <FormTextarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            rows={2}
          />

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-xl bg-(--blue) py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              {saving ? 'Saving…' : editing ? 'Save material' : 'Add material'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-600"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
