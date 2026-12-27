'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { formatPostcodeForSave, postcodeInputValue } from '@/lib/maps/ukPostcode'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuthStore } from '@/lib/stores/authStore'
import { loadLeaflet, type LeafletMap, type LeafletMarker } from '@/lib/maps/leafletLoader'
import { mapPinIconOptions } from '@/lib/maps/mapPinIcon'
import { cacheGeocodeResult, geocodeSiteProject, reverseGeocode } from '@/lib/maps/geocoding'
import { formatSiteAddress, googleMapsCoordinateUrl } from '@/lib/maps/siteAddress'

export type SitePinSavePayload = {
  latitude: number
  longitude: number
  addressLine1: string
  addressLine2?: string
  townCity: string
  postcode: string
  usesMapPinForLocation: true
}

type SitePinPickerSheetProps = {
  open: boolean
  siteName: string
  jobNumber?: string
  initial: {
    addressLine1?: string
    addressLine2?: string
    townCity?: string
    postcode?: string
    siteAddress?: string
    latitude?: number
    longitude?: number
  }
  onClose: () => void
  onSave: (payload: SitePinSavePayload) => Promise<void> | void
}

export function SitePinPickerSheet({
  open,
  siteName,
  jobNumber,
  initial,
  onClose,
  onSave,
}: SitePinPickerSheetProps) {
  // The address is looked up in the company's own country.
  const countryCode = useAuthStore((state) => state.organization?.countryCode)
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const markerRef = useRef<LeafletMarker | null>(null)
  const [draft, setDraft] = useState<{ latitude: number; longitude: number } | null>(null)
  const [resolvedAddress, setResolvedAddress] = useState('')
  const [addressFields, setAddressFields] = useState({
    addressLine1: initial.addressLine1 || '',
    addressLine2: initial.addressLine2 || '',
    townCity: initial.townCity || '',
    postcode: initial.postcode || '',
  })
  const [saving, setSaving] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addressDriven = useRef(false)
  const draftRef = useRef(draft)
  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  // Opening the sheet (or new starting values while open) starts again from the job's pin and address.
  const [startedFor, setStartedFor] = useState<{ open: boolean; initial: typeof initial } | null>(null)
  if (!startedFor || startedFor.open !== open || startedFor.initial !== initial) {
    setStartedFor({ open, initial })
    if (open) {
      const start =
        initial.latitude != null && initial.longitude != null
          ? { latitude: initial.latitude, longitude: initial.longitude }
          : null
      setDraft(start)
      setAddressFields({
        addressLine1: initial.addressLine1 || '',
        addressLine2: initial.addressLine2 || '',
        townCity: initial.townCity || '',
        postcode: initial.postcode || '',
      })
      setResolvedAddress(formatSiteAddress(initial))
      setError(null)
    }
  }
  useEffect(() => {
    if (open) addressDriven.current = false
  }, [open, initial])

  useEffect(() => {
    if (!open) return

    let cancelled = false

    const updateDraft = (latitude: number, longitude: number) => {
      setDraft({ latitude, longitude })
      const map = mapRef.current
      const L = window.L
      if (!map || !L) return

      if (markerRef.current) {
        markerRef.current.setLatLng([latitude, longitude])
      } else {
        markerRef.current = L.marker([latitude, longitude], {
          icon: L.divIcon(mapPinIconOptions('#2563eb', true)),
          draggable: true,
        }).addTo(map)
        markerRef.current.on('dragend', () => {
          const target = markerRef.current as LeafletMarker & {
            getLatLng?: () => { lat: number; lng: number }
          }
          const latlng = target.getLatLng?.()
          if (latlng) {
            addressDriven.current = false
            updateDraft(latlng.lat, latlng.lng)
          }
        })
      }
    }

    loadLeaflet()
      .then((L) => {
        if (cancelled || !mapContainerRef.current) return

        mapRef.current?.remove()
        markerRef.current = null

        const map = L.map(mapContainerRef.current, { zoomControl: true, scrollWheelZoom: true })
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(map)

        const start = draftRef.current || { latitude: 51.5074, longitude: -0.1278 }
        map.setView([start.latitude, start.longitude], draftRef.current ? 16 : 11)
        if (draftRef.current) updateDraft(draftRef.current.latitude, draftRef.current.longitude)

        map.on('click', (event: { latlng: { lat: number; lng: number } }) => {
          addressDriven.current = false
          updateDraft(event.latlng.lat, event.latlng.lng)
        })

        mapRef.current = map
        setTimeout(() => map.invalidateSize(), 150)
      })
      .catch((lookupError: unknown) => setError(plainErrorMessage(lookupError, 'The map could not be loaded.')))

    return () => {
      cancelled = true
      mapRef.current?.remove()
      mapRef.current = null
      markerRef.current = null
    }
  }, [open])

  useEffect(() => {
    if (!open || !addressDriven.current) return
    const handle = window.setTimeout(() => {
      void geocodeSiteProject(addressFields, countryCode).then((point) => {
        if (!point || !addressDriven.current) return
        setDraft(point)
        const map = mapRef.current
        if (map) map.setView([point.latitude, point.longitude], 16)
        if (markerRef.current) {
          markerRef.current.setLatLng([point.latitude, point.longitude])
          return
        }
        const L = window.L
        if (!map || !L) return
        markerRef.current = L.marker([point.latitude, point.longitude], {
          icon: L.divIcon(mapPinIconOptions('#2563eb', true)),
          draggable: true,
        }).addTo(map)
        markerRef.current.on('dragend', () => {
          const target = markerRef.current as LeafletMarker & {
            getLatLng?: () => { lat: number; lng: number }
          }
          const latlng = target.getLatLng?.()
          if (!latlng) return
          addressDriven.current = false
          setDraft({ latitude: latlng.lat, longitude: latlng.lng })
        })
      })
    }, 450)
    return () => window.clearTimeout(handle)
  }, [addressFields, countryCode, open])

  useEffect(() => {
    if (!open || !draft || addressDriven.current) return

    let cancelled = false
    setLookingUp(true)

    reverseGeocode(draft.latitude, draft.longitude)
      .then((result) => {
        if (cancelled || !result) return
        setResolvedAddress(result.displayName)
        setAddressFields((current) => ({
          addressLine1: result.addressLine1 || current.addressLine1,
          addressLine2: result.addressLine2 || current.addressLine2,
          townCity: result.townCity || current.townCity,
          postcode: result.postcode || current.postcode,
        }))
      })
      .finally(() => {
        if (!cancelled) setLookingUp(false)
      })

    return () => {
      cancelled = true
    }
  }, [draft, open])

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  if (!open) return null

  const googleVerifyUrl = draft ? googleMapsCoordinateUrl(draft.latitude, draft.longitude) : null

  return createPortal(
    <div className="fixed inset-0 z-9999 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center">
      <div className="relative z-10000 flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-lg font-bold text-slate-900">Set pin on map</h2>
          <p className="mt-1 text-sm text-slate-500">
            {siteName}
            {jobNumber ? ` · #${jobNumber}` : ''}
          </p>
          <p className="mt-1 text-xs text-slate-400">Click or drag the pin to mark the exact site location.</p>
        </div>

        <div ref={mapContainerRef} className="relative isolate z-0 h-[340px] w-full bg-slate-100" />

        <div className="space-y-3 overflow-y-auto px-5 py-4">
          {!draft ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              Click the map to drop a pin for this site.
            </p>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <p className="font-semibold text-slate-900">Pin coordinates</p>
                <p className="mt-1 font-mono text-xs">
                  {draft.latitude.toFixed(6)}, {draft.longitude.toFixed(6)}
                </p>
                {lookingUp ? (
                  <p className="mt-2 text-xs text-slate-500">Looking up address…</p>
                ) : (
                  <p className="mt-2 text-xs text-slate-600">{resolvedAddress || 'Address lookup unavailable'}</p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Address line 1
                  </span>
                  <input
                    value={addressFields.addressLine1}
                    onChange={(e) => {
                      addressDriven.current = true
                      setAddressFields((f) => ({ ...f, addressLine1: e.target.value }))
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Town / city
                  </span>
                  <input
                    value={addressFields.townCity}
                    onChange={(e) => {
                      addressDriven.current = true
                      setAddressFields((f) => ({ ...f, townCity: e.target.value }))
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Postcode
                  </span>
                  <input
                    value={addressFields.postcode}
                    onChange={(e) => {
                      addressDriven.current = true
                      setAddressFields((f) => ({ ...f, postcode: postcodeInputValue(e.target.value) }))
                    }}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="postal-code"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              {googleVerifyUrl && (
                <a
                  href={googleVerifyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-100"
                >
                  Verify on Google Maps
                </a>
              )}
            </>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!draft || saving}
            onClick={async () => {
              setSaving(true)
              setError(null)
              try {
                let point = draft
                if (addressDriven.current) {
                  const lookedUp = await geocodeSiteProject(addressFields, countryCode)
                  if (lookedUp) point = lookedUp
                }
                if (!point) return
                const payload: SitePinSavePayload = {
                  latitude: point.latitude,
                  longitude: point.longitude,
                  addressLine1: addressFields.addressLine1.trim(),
                  addressLine2: addressFields.addressLine2.trim() || undefined,
                  townCity: addressFields.townCity.trim(),
                  postcode: formatPostcodeForSave(addressFields.postcode),
                  usesMapPinForLocation: true,
                }
                cacheGeocodeResult(formatSiteAddress(payload), point, countryCode)
                await onSave(payload)
                onClose()
              } catch (saveError: unknown) {
                setError(plainErrorMessage(saveError, 'Failed to save pin'))
              } finally {
                setSaving(false)
              }
            }}
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save pin & address'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
