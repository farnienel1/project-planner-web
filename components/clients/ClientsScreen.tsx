/**
 * iOS parity source: Views/ClientsView.swift, CreateClientView.swift, EditClientView.swift
 * Spec: docs/ios-parity/sections/09-clients.md
 */

'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { jobKind } from '@/lib/canonical/staffAccess'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { usePendingNavigation } from '@/lib/navigation/usePendingNavigation'
import { PendingSpinner } from '@/components/shell/PendingSpinner'
import {
  EnvelopeIcon,
  PhoneIcon,
  MapPinIcon,
  UserGroupIcon,
} from '@heroicons/react/24/solid'
import type { Client } from '@/types'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useJobListsAnswered } from '@/lib/stores/listsAnswered'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useTaskStore } from '@/lib/stores/taskStore'
import { canViewClients } from '@/lib/permissions'
import { useCreateQuery } from '@/lib/navigation/useCreateQuery'
import { clientWorks } from '@/lib/access/workAccess'
import { useDeadlineAssignedProjectIds } from '@/lib/deadlines/useDeadlineAssignedProjectIds'
import { notifyClientCreated } from '@/lib/notifications/companyActivity'
import { EmptyState, IosFormModal, PageHeader } from '@/components/ios/primitives'
import { WorkCards } from '@/components/projects/WorkCard'
import { afterPrimaryWrite } from '@/lib/client/afterPrimaryWrite'
import { usePageOpen } from '@/lib/client/usePageOpen'
import { tidyUkPostcodesInText } from '@/lib/maps/ukPostcode'
import { canDeleteClient, clientsListOrder } from '@/lib/canonical'

function Field({
  label,
  value,
  onChange,
  type = 'text',
  autoCapitalize,
  inputMode,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  autoCapitalize?: string
  inputMode?: 'email' | 'tel' | 'text'
}) {
  return (
    <label className="f">
      {label}
      <input
        type={type}
        value={value}
        autoCapitalize={autoCapitalize}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        className="pp-in"
      />
    </label>
  )
}

const clientHref = (client: Client) => `/dashboard/clients/${client.id}`

function ClientCard({
  client,
  onClick,
  onWarm,
  selected,
  pending,
}: {
  client: Client
  onClick: () => void
  /** Prefetch the client's page on hover or focus. */
  onWarm?: () => void
  selected?: boolean
  /** True while this client's page is on its way. */
  pending?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={onWarm}
      onFocus={onWarm}
      aria-busy={pending || undefined}
      className={`ritem ${selected ? 'sel' : ''}`}
      data-hue="blue"
    >
      <span className="ico-chip">
        <UserGroupIcon className="h-5 w-5" />
      </span>
      <span className="grow">
        <span className="t">{client.name}</span>
        <span className="s">{client.email || client.phone || (client.address ? tidyUkPostcodesInText(client.address) : '') || 'No contact details'}</span>
      </span>
      {pending ? <PendingSpinner /> : null}
    </button>
  )
}

function ClientInfo({ client }: { client: Client }) {
  return (
    <div className="card pad">
      <h2 className="h2" style={{ fontSize: 28 }}>{client.name}</h2>
      <div className="stack" style={{ gap: 10, marginTop: 16 }}>
        {client.email ? (
          <p className="row">
            <EnvelopeIcon className="h-4 w-4 text-(--blue)" />
            {client.email}
          </p>
        ) : null}
        {client.phone ? (
          <p className="row">
            <PhoneIcon className="h-4 w-4 text-(--ops)" />
            {client.phone}
          </p>
        ) : null}
        {client.address ? (
          <p className="row" style={{ alignItems: 'flex-start' }}>
            <MapPinIcon className="mt-0.5 h-4 w-4 shrink-0 text-(--sw)" />
            {tidyUkPostcodesInText(client.address)}
          </p>
        ) : null}
      </div>
    </div>
  )
}

export function ClientsScreen({ selectedId }: { selectedId?: string }) {
  const router = useRouter()
  const pageOpen = usePageOpen()
  const { navigate: navigateTo, prefetch, pendingHref } = usePendingNavigation()
  const { user, organization } = useAuthStore()
  const { clients, projects, smallWorks, loadClients, loadProjects, loadSmallWorks, createClient, updateClient, deleteClient, clientsLoadedOrgId, clientsError, error: storeError } =
    useProjectStore()
  const clientsAnswered = useJobListsAnswered(organization?.id, 'clients')
  const clientsLoaded = clientsLoadedOrgId === organization?.id
  const loadError = clientsError ?? storeError
  const clientNotShown = clientsLoaded ? 'Client not found.' : loadError || (clientsAnswered ? 'Client not found.' : 'Loading…')
  const { bookings, loadBookings } = useBookingStore()
  const { managerSiteBookings, loadManagerSiteBookings } = useManagerScheduleStore()
  const { operatives, loadOperatives, managers, loadManagers } = useOperativeStore()
  const { tasks, loadTasks } = useTaskStore()
  // Rulebook 1.122.0 §21: the job cards name managers from the users documents too (`jobManagerDisplayName`).
  const loadUsers = useOrgUserStore((state) => state.loadUsers)
  const deadlineAssignedProjectIds = useDeadlineAssignedProjectIds()

  const [createOpen, setCreateOpen] = useState(false)
  /** The client as Edit opened it, whose values filled the boxes; null while Edit is closed. */
  const [editing, setEditing] = useState<Client | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [createdAlert, setCreatedAlert] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')

  useEffect(() => {
    if (user && !canViewClients(user)) router.replace('/dashboard')
  }, [user, router])

  useEffect(() => {
    if (!organization?.id) return
    loadClients(organization.id)
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
    loadBookings(organization.id, { fullHistory: true })
    loadManagerSiteBookings(organization.id, { fullHistory: true })
    loadOperatives(organization.id)
    // Rulebook 1.10.0: a manager's job list is `canSeeJob`, which reads the managers list.
    void loadManagers(organization.id)
    loadTasks(organization.id)
    loadUsers(organization.id)
  }, [
    organization?.id,
    loadClients,
    loadProjects,
    loadSmallWorks,
    loadBookings,
    loadManagerSiteBookings,
    loadOperatives,
    loadManagers,
    loadTasks,
    loadUsers,
  ])

  const orderedClients = useMemo(() => clientsListOrder(clients), [clients])

  const selected = useMemo(
    () => clients.find((c) => c.id === selectedId) || null,
    [clients, selectedId]
  )

  // Rulebook 1.158.0 `clientJobs`: their projects, then their small works, each only when this viewer's job lists show it.
  const clientProjects = useMemo(() => {
    if (!selected || !user) return []
    return clientWorks(selected, {
      projects: [...projects, ...smallWorks],
      user,
      operatives,
      managers,
      bookings,
      managerBookings: managerSiteBookings,
      tasks,
      deadlineAssignedProjectIds,
    })
  }, [selected, user, projects, smallWorks, operatives, managers, bookings, managerSiteBookings, tasks, deadlineAssignedProjectIds])

  const canDelete = canDeleteClient(user)
  const formValid = name.trim().length > 0

  const openCreate = () => {
    setName('')
    setEmail('')
    setPhone('')
    setAddress('')
    setError(null)
    setCreateOpen(true)
  }

  useCreateQuery(true, openCreate)

  const openEdit = (client: Client) => {
    setName(client.name)
    setEmail(client.email || '')
    setPhone(client.phone || '')
    setAddress(client.address || '')
    setError(null)
    setEditing(client)
  }

  const selectClient = (client: Client) => {
    navigateTo(clientHref(client))
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id || !formValid) return
    setSaving(true)
    setError(null)
    try {
      const created = await createClient({ name, email, phone, address, organizationId: organization.id })
      afterPrimaryWrite('notifyClientCreated', notifyClientCreated({
        organizationId: organization.id,
        client: created,
        actor: user,
        users: useOrgUserStore.getState().users,
      }))
      setCreateOpen(false)
      setCreatedAlert(`Client '${created.name}' has been created successfully!`)
      if (pageOpen.current) router.push(`/dashboard/clients/${created.id}`)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Failed to create client'))
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!organization?.id || !editing || !formValid) return
    setSaving(true)
    setError(null)
    try {
      await updateClient(organization.id, editing, { name, email, phone, address })
      setEditing(null)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Failed to save client'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!organization?.id || !selected || !canDelete) return
    setSaving(true)
    try {
      await deleteClient(organization.id, selected.id)
      setDeleteOpen(false)
      setEditing(null)
      if (pageOpen.current) router.push('/dashboard/clients')
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Failed to delete client'))
    } finally {
      setSaving(false)
    }
  }

  if (!user || !canViewClients(user)) return null

  if (!clientsAnswered && clients.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-(--blue)" />
      </div>
    )
  }

  const list = (
    <div className="rows">
      {clients.length === 0 && loadError && !clientsLoaded ? (
        <EmptyState icon={<UserGroupIcon className="h-12 w-12" />} title="Could not load clients" subtitle={loadError} hue="blue" />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={<UserGroupIcon className="h-12 w-12" />}
          title="No clients added yet"
          subtitle="Add clients to your organisation. Clients are the companies or individuals you work for."
          hue="blue"
          action={
            <button type="button" onClick={openCreate} className="btn primary">
              Create client…
            </button>
          }
        />
      ) : (
        orderedClients.map((client) => (
          <ClientCard
            key={client.id}
            client={client}
            selected={selected?.id === client.id}
            pending={pendingHref === clientHref(client)}
            onWarm={() => prefetch(clientHref(client))}
            onClick={() => selectClient(client)}
          />
        ))
      )}
    </div>
  )

  const detail = selected ? (
    <div className="stack">
      <div className="row">
        <h2 className="h2">Client details</h2>
        <span className="grow" />
        <button type="button" onClick={() => openEdit(selected)} className="btn sm">
          Edit
        </button>
      </div>
      <ClientInfo client={selected} />
      {clientProjects.length > 0 ? (
        <div>
          <h3 className="h2 mb-3">Projects and small works ({clientProjects.length})</h3>
          <div className="grid g2">
            <WorkCards
              projects={clientProjects}
              keyOf={(project) => `${project.collection ?? ''}:${project.id}`}
              hrefOf={(project) =>
                jobKind(project, project.collection) === 'smallWorks'
                  ? `/dashboard/small-works/${project.id}`
                  : `/dashboard/projects/${project.id}`
              }
            />
          </div>
        </div>
      ) : null}
    </div>
  ) : (
    <div className="empty card pad hidden xl:block">
      <h3>Select a client</h3>
      <p>Choose someone from the list to see contact details and their jobs.</p>
    </div>
  )

  const formFields = (
    <div className="form" style={{ gridTemplateColumns: '1fr' }}>
      <Field label="Client name" value={name} onChange={setName} />
      <Field label="Email" value={email} onChange={setEmail} type="email" autoCapitalize="none" inputMode="email" />
      <Field label="Phone" value={phone} onChange={setPhone} type="tel" inputMode="tel" />
      <Field label="Address" value={address} onChange={setAddress} />
    </div>
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Clients"
        subtitle="Who you work for, and how to reach them"
        hue="blue"
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="btn primary"
          >
            New Client
          </button>
        }
      />

      <div className="grid gmain">
        <div className={selectedId ? 'hidden xl:block' : ''}>{list}</div>
        <div className={!selectedId ? 'hidden xl:block' : ''}>
          {selectedId && !selected ? <p className="muted">{clientNotShown}</p> : detail}
        </div>
      </div>

      {createOpen ? (
        <IosFormModal
          title="New Client"
          error={error}
          onCancel={() => setCreateOpen(false)}
          saving={saving}
          footer={
            <button
              type="submit"
              form="create-client-form"
              disabled={!formValid || saving}
              className="btn primary block"
            >
              {saving ? 'Creating…' : 'Create client…'}
            </button>
          }
        >
          <form id="create-client-form" onSubmit={handleCreate}>
            {formFields}
          </form>
        </IosFormModal>
      ) : null}

      {editing && selected ? (
        <IosFormModal
          title="Edit Client"
          error={error}
          onCancel={() => setEditing(null)}
          saving={saving}
          footer={
            <div className="space-y-3">
              <button
                type="submit"
                form="edit-client-form"
                disabled={!formValid || saving}
                className="btn primary block"
              >
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
              {canDelete ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null)
                    setDeleteOpen(true)
                  }}
                  className="btn danger block"
                >
                  Delete Client
                </button>
              ) : null}
            </div>
          }
        >
          <form id="edit-client-form" onSubmit={handleSave}>
            {formFields}
          </form>
        </IosFormModal>
      ) : null}

      {deleteOpen && selected ? (
        <IosFormModal
          title="Delete Client"
          error={error}
          onCancel={() => setDeleteOpen(false)}
          saving={saving}
          footer={
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                className="btn flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="btn hue flex-1"
                data-hue="red"
              >
                Delete
              </button>
            </div>
          }
        >
          <p className="text-[15px]">
            Are you sure you want to delete {selected.name}? This action cannot be undone.
          </p>
        </IosFormModal>
      ) : null}

      {createdAlert ? (
        <IosFormModal
          title="Client Created"
          onCancel={() => setCreatedAlert(null)}
          footer={
            <button
              type="button"
              onClick={() => setCreatedAlert(null)}
              className="btn primary block"
            >
              OK
            </button>
          }
        >
          <p className="text-[15px]">{createdAlert}</p>
        </IosFormModal>
      ) : null}
    </div>
  )
}
