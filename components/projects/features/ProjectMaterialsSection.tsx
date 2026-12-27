/**
 * iOS parity source: Views/MaterialsView.swift, Views/AdminManagerMaterialsView.swift
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 */
'use client'

import { canSendMaterialOrders } from '@/lib/canonical/materialOrderAccess'
import { useEffect, useMemo, useState } from 'react'
import { addDays, format, startOfDay } from 'date-fns'
import {
  calendarDateOfKey,
  calendarDayKey,
  organizationCalendarWeekStart,
  organizationCurrentWeekStart,
  organizationMidnightOfCalendarDate,
  organizationTimeText,
  organizationTodayCalendarDate,
} from '@/lib/orgTime/organizationWeek'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { useMaterialProjectStore } from '@/lib/stores/materialProjectStore'
import { useWholesalerStore } from '@/lib/stores/wholesalerStore'
import { canChangeMaterialLine } from '@/lib/materials/materialLineAccess'
import { ErrorBanner, LoadingSpinner } from '@/components/dashboard/PageShell'
import { MaterialsAddSheet } from '@/components/projects/materials/MaterialsAddSheet'
import { MaterialsSendListSheet } from '@/components/projects/materials/MaterialsSendListSheet'
import {
  MATERIAL_NO_DATE_TEXT,
  canViewMaterialOrderHistory,
  formatMaterialDeliveryRequired,
  materialBrandStored,
  materialDraftSend,
  materialSendLineText,
  materialSizeText,
  materialStatusLabel,
  jobRecordRows,
} from '@/lib/canonical'
import { staffAccountRole } from '@/lib/permissions'
import type { Project, ProjectMaterialLine } from '@/types'
import {
  FeatureCard,
  FeatureScreen,
  FeatureSectionLabel,
  MaterialsDayStrip,
  MaterialsWeekNavigator,
  StatusPill,
  countItemsOnDay,
  itemsOnDay,
  materialStatusTone,
} from '@/components/projects/features/featureUi'
import { safeExternalUrl } from '@/lib/canonical/uploadPolicy'

/** Keep the selected day inside the week strip. iOS `MaterialsWeekNavigation.applyWeekDelta`. */
function shiftMaterialsWeek(weekStart: Date, selectedDate: Date, weeks: number) {
  const nextWeek = addDays(weekStart, weeks * 7)
  const rawOffset = Math.round(
    (startOfDay(selectedDate).getTime() - startOfDay(weekStart).getTime()) / 86_400_000
  )
  const dayOffset = Math.max(0, Math.min(6, rawOffset))
  return { weekStart: nextWeek, selectedDate: addDays(nextWeek, dayOffset) }
}

function MaterialLineCard({
  line,
  canManage,
  onDelete,
  onOpen,
}: {
  line: ProjectMaterialLine
  /** Whether this person may open and delete the line (`canChangeMaterialLine`). */
  canManage: boolean
  onDelete: () => void
  onOpen: () => void
}) {
  const sentMeta = line.lastSentAt
    ? `${line.addedBy.split('@')[0]} · ${organizationTimeText(line.lastSentAt, 'd MMM')}`
    : 'Not yet sent'
  const extras = [
    line.brand,
    line.productCode,
    materialSizeText(line.size),
    line.category,
  ]
    .filter(Boolean)
    .join(' · ')
  const details = (
    <>
      <p className="text-sm font-semibold text-slate-900">{line.material}</p>
      <p className="mt-0.5 text-xs text-slate-500">
        {line.quantityText}
        {extras ? ` · ${extras}` : ''}
      </p>
      {safeExternalUrl(line.websiteURL, { allowHttp: true }) ? (
        <a
          href={safeExternalUrl(line.websiteURL, { allowHttp: true }) ?? undefined}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="mt-1 block truncate text-[11px] font-medium text-(--blue)"
        >
          {line.websiteURL}
        </a>
      ) : null}
      {line.notes ? <p className="mt-1 text-[11px] text-slate-500">{line.notes}</p> : null}
      <p className="mt-1 text-[10px] text-slate-400">{sentMeta}</p>
    </>
  )
  return (
    <FeatureCard className="p-3">
      <div className="flex items-start justify-between gap-2">
        {canManage ? (
          <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
            {details}
          </button>
        ) : (
          <div className="min-w-0 flex-1 text-left">{details}</div>
        )}
        <div className="flex shrink-0 flex-col items-end gap-2">
          <StatusPill label={materialStatusLabel(line.status)} tone={materialStatusTone(line.status)} />
          {canManage ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onDelete()
              }}
              className="text-[11px] font-semibold text-red-600 hover:underline"
            >
              Delete
            </button>
          ) : null}
        </div>
      </div>
    </FeatureCard>
  )
}

export function ProjectMaterialsSection({ project }: { project: Project }) {
  const { organization, user } = useAuthStore()
  const timeZone = useOrganizationTimeZone()
  const { materials, sendRecords, loading, error, watchProjectMaterials, deleteMaterialLine } = useMaterialProjectStore()
  const { wholesalers, loadWholesalers } = useWholesalerStore()

  // Rulebook §1 (1.36.0, FU-4): the organisation's current Monday–Sunday week, not the browser's.
  const [weekStart, setWeekStart] = useState(() => organizationCurrentWeekStart())
  // The picked day of the strip, a calendar date like every day in it: today is the company's today, and a line or a
  // send is saved on the company's midnight of it (`selectedDay`), whatever zone the computer is in.
  const [selectedDate, setSelectedDate] = useState(() => organizationTodayCalendarDate())
  const selectedDay = useMemo(() => organizationMidnightOfCalendarDate(selectedDate), [selectedDate])
  const [showAdd, setShowAdd] = useState(false)
  const [editingLine, setEditingLine] = useState<ProjectMaterialLine | null>(null)
  const [showSend, setShowSend] = useState(false)
  /** The lines the send list opens with ticked; null for every line of the day. */
  const [sendTickedIds, setSendTickedIds] = useState<string[] | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [historyRecordId, setHistoryRecordId] = useState<string | null>(null)

  // Rulebook 1.15.0 `canSendMaterialOrders`: admins and managers send quotes and orders; operatives never.
  const canSend = canSendMaterialOrders(staffAccountRole(user))
  // Standard for every admin and manager, never operative mode. Not the Wholesalers toggle.
  const canViewHistory = canViewMaterialOrderHistory(staffAccountRole(user))

  // Live while the screen is open: a line added on iOS or another browser appears without a reload.
  const organizationId = organization?.id
  useEffect(() => {
    if (!organizationId) return
    return watchProjectMaterials(organizationId, project.id, { includeSendRecords: canViewHistory })
  }, [organizationId, project.id, watchProjectMaterials, canViewHistory])

  // Every send for this job from either app, newest first.
  const jobSendRecords = useMemo(
    () =>
      canViewHistory
        ? jobRecordRows(sendRecords, project.id)
            .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
        : [],
    [canViewHistory, sendRecords, project.id]
  )

  useEffect(() => {
    if (organizationId && canSend) loadWholesalers(organizationId)
  }, [organizationId, loadWholesalers, canSend])

  const projectMaterials = useMemo(
    () => jobRecordRows(materials, project.id),
    [materials, project.id]
  )

  const dayMaterials = useMemo(
    () =>
      itemsOnDay(projectMaterials, selectedDate)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [projectMaterials, selectedDate]
  )

  // Lines with no day at all are in no week: they are listed under "No date" below the day (rulebook §28).
  const undatedMaterials = useMemo(() => projectMaterials.filter((line) => !line.dayKey), [projectMaterials])

  const weekItemCount = useMemo(() => {
    let n = 0
    for (let i = 0; i < 7; i++) {
      n += countItemsOnDay(projectMaterials, addDays(weekStart, i))
    }
    return n
  }, [projectMaterials, weekStart])

  const draftSend = materialDraftSend({ lines: projectMaterials, selectedDayKey: calendarDayKey(selectedDate) })

  if (loading && projectMaterials.length === 0) return <LoadingSpinner />

  const lineCard = (line: ProjectMaterialLine, removeQuestion: string) => (
    <MaterialLineCard
      key={line.id}
      line={line}
      canManage={canChangeMaterialLine(user, line)}
      onOpen={() => setEditingLine(line)}
      onDelete={async () => {
        if (!organization?.id) return
        if (!window.confirm(removeQuestion)) return
        await deleteMaterialLine(organization.id, line.id)
      }}
    />
  )

  return (
    <FeatureScreen>
      {error && <div className="stay-in-view mb-4" role="alert"><ErrorBanner message={error} /></div>}

      <MaterialsWeekNavigator
        weekStart={weekStart}
        itemCount={weekItemCount}
        onPrev={() => {
          const next = shiftMaterialsWeek(weekStart, selectedDate, -1)
          setWeekStart(next.weekStart)
          setSelectedDate(next.selectedDate)
        }}
        onNext={() => {
          const next = shiftMaterialsWeek(weekStart, selectedDate, 1)
          setWeekStart(next.weekStart)
          setSelectedDate(next.selectedDate)
        }}
      />

      <MaterialsDayStrip
        weekStart={weekStart}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
        materials={projectMaterials}
      />

      {/* Day header — matches iOS day toolbar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-600">
          {format(selectedDate, 'd MMM')} · {dayMaterials.length} item{dayMaterials.length !== 1 ? 's' : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {canViewHistory && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            >
              Quote/Order History
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-(--blue) px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs hover:bg-[#134d88]"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add
          </button>
          {canSend && (
            <button
              type="button"
              disabled={dayMaterials.length === 0}
              onClick={() => {
                setSendTickedIds(null)
                setShowSend(true)
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E1F5EE] bg-[#E1F5EE] text-[#0F6E56] disabled:opacity-40"
              title="Send to wholesaler"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {showAdd && (
        <MaterialsAddSheet
          project={project}
          selectedDate={selectedDay}
          onClose={() => setShowAdd(false)}
          onSaved={() => setShowAdd(false)}
        />
      )}
      {editingLine && (
        <MaterialsAddSheet
          project={project}
          selectedDate={selectedDay}
          existing={editingLine}
          onClose={() => setEditingLine(null)}
          onSaved={() => setEditingLine(null)}
        />
      )}

      {showSend && canSend && (
        <MaterialsSendListSheet
          project={project}
          materials={dayMaterials}
          materialsDay={selectedDay}
          tickedIds={sendTickedIds}
          wholesalers={wholesalers}
          onClose={() => setShowSend(false)}
          onSent={() => setShowSend(false)}
        />
      )}

      {/* Day list */}
      <div className="mt-3 space-y-2">
        {dayMaterials.length === 0 && !showAdd ? (
          <FeatureCard className="py-12 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
              <svg className="h-7 w-7 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
              </svg>
            </div>
            <p className="text-sm font-semibold text-slate-800">No materials for {format(selectedDate, 'd MMM')}</p>
            <p className="mt-1 text-xs text-slate-500">Add what you need delivered on this day.</p>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="mt-4 inline-flex items-center gap-1 rounded-xl bg-(--blue) px-4 py-2 text-sm font-semibold text-white"
            >
              Add material
            </button>
          </FeatureCard>
        ) : (
          dayMaterials.map((line) => lineCard(line, `Remove ${line.material} from this day's list?`))
        )}
      </div>

      {undatedMaterials.length > 0 ? (
        <div className="mt-4 space-y-2">
          <FeatureSectionLabel>{MATERIAL_NO_DATE_TEXT}</FeatureSectionLabel>
          {undatedMaterials.map((line) => lineCard(line, `Remove ${line.material}?`))}
        </div>
      ) : null}

      {canSend && draftSend.show && (
        <FeatureCard className="mt-4 border-[#FAEEDA] bg-[#FAEEDA]/40 p-3">
          <p className="text-xs font-semibold text-[#854F0B]">Draft ready to send</p>
          <button
            type="button"
            onClick={() => {
              // Rulebook §28 `materialDraftSend`: the nearest day with a draft, only its drafts ticked.
              const day = calendarDateOfKey(draftSend.dayKey)
              setWeekStart(organizationCalendarWeekStart(day))
              setSelectedDate(day)
              setSendTickedIds(draftSend.lineIds)
              setShowSend(true)
            }}
            className="mt-2 w-full rounded-xl bg-[#0F6E56] py-2.5 text-sm font-semibold text-white"
          >
            Send to wholesaler
          </button>
        </FeatureCard>
      )}

      {canViewHistory && showHistory && (
        <div className="mt-4">
          <FeatureSectionLabel>Quote &amp; order history</FeatureSectionLabel>
          {jobSendRecords.length === 0 ? (
            <FeatureCard className="px-4 py-3">
              <p className="text-sm font-semibold text-slate-800">No quotes or orders for this job yet</p>
              <p className="mt-1 text-xs text-slate-500">When you send a quote or order to a wholesaler, it appears here.</p>
            </FeatureCard>
          ) : null}
          <div className="space-y-2">
            {jobSendRecords.map((record) => {
              const open = historyRecordId === record.id
              return (
                <button
                  key={record.id}
                  type="button"
                  onClick={() => setHistoryRecordId(open ? null : record.id)}
                  className="w-full text-left"
                >
                  <FeatureCard className="px-4 py-3 hover:bg-slate-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold capitalize text-slate-800">
                        {record.requestType === 'order' ? 'Order' : 'Quote'}
                      </span>
                      <StatusPill label="Sent" tone="green" />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {organizationTimeText(record.sentAt, 'd MMM yyyy HH:mm', timeZone)} · {record.sentBy.split('@')[0]}
                    </p>
                    {record.requestType === 'order' && record.deliveryRequiredAt ? (
                      <p className="mt-0.5 text-xs text-slate-500">
                        Required {formatMaterialDeliveryRequired(record.deliveryRequiredAt, timeZone)}
                      </p>
                    ) : null}
                    <p className="mt-0.5 text-xs text-slate-400">
                      {record.recipients.map((r) => r.wholesalerName || r.email).join(', ')}
                    </p>
                    <p className="mt-1 text-[11px] font-semibold text-(--blue)">
                      {open ? 'Hide items' : `View ${record.lines.length} item${record.lines.length === 1 ? '' : 's'}`}
                    </p>
                    {open ? (
                      <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                        {record.lines.map((line) => (
                          <li key={line.materialId || line.name} className="text-[13px] text-slate-700">
                            {line.name} · {materialSendLineText(line)}
                            {materialBrandStored(line.brand) ? ` · ${materialBrandStored(line.brand)}` : ''}
                            {line.productCode ? ` · ${line.productCode}` : ''}
                          </li>
                        ))}
                        {record.lines.length === 0 ? (
                          <li className="text-[13px] text-slate-400">No line items stored on this send.</li>
                        ) : null}
                      </ul>
                    ) : null}
                  </FeatureCard>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </FeatureScreen>
  )
}
