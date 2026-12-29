import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { bedApi, propertyApi, roomApi, allocationApi } from '../../services/apis'
import { Button, Card, ErrorState, Field, Input, PageHeader, Select, StatusBadge, TableSkeleton, Tabs } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { RoomMap } from './RoomMap'
import { countStates, ROOM_STATUS, ROOM_TYPE, RoomBeds, useRoomForms } from './RoomBeds'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { fieldErrors } from '../../services/apiClient'
import { cx, formatDate, nameOf } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'
import { floorName, useRefreshRooms } from './RoomMapForms'

const BED_STATUS = { AVAILABLE: 'Free to use', MAINTENANCE: 'Under repair', INACTIVE: 'Not in use' }

export function RoomListPage() {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  // The chosen view stays when you open a room and come back.
  const [params, setParams] = useSearchParams()
  const list = params.get('view') === 'list'
  const show = (id) => setParams((now) => { if (id === 'LIST') now.set('view', 'list'); else now.delete('view'); return now }, { replace: true })
  return (
    <div>
      <PageHeader title="Rooms & Beds" />
      <div className="mb-4 max-sm:[&_[role=tab]]:flex-1"><Tabs value={list ? 'LIST' : 'MAP'} onChange={show} tabs={[{ id: 'MAP', label: 'Floor map' }, { id: 'LIST', label: 'Room list' }]} /></div>
      <RoomMap propertyId={propertyId} list={list} />
    </div>
  )
}

export function RoomFormPage({ mode }) {
  const { roomId } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const existing = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => roomApi.get(roomId),
    enabled: mode === 'edit',
  })
  const [form, setForm] = useState({
    propertyId: params.get('propertyId') || '',
    roomNumber: '',
    floor: 0,
    type: 'DOUBLE',
    capacity: 2,
    status: 'ACTIVE',
  })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')

  useEffect(() => {
    if (existing.data) {
      setForm({
        propertyId: existing.data.property?._id || existing.data.property || '',
        roomNumber: existing.data.roomNumber || '',
        floor: existing.data.floor ?? 0,
        type: existing.data.type || 'DOUBLE',
        capacity: existing.data.capacity || 1,
        status: existing.data.status || 'ACTIVE',
      })
    }
  }, [existing.data])

  const mutation = useMutation({
    mutationFn: () => {
      if (mode === 'edit') {
        const { roomNumber, floor, type, capacity, status } = form
        return roomApi.update(roomId, { roomNumber, floor: Number(floor), type, capacity: Number(capacity), status })
      }
      return roomApi.create({
        propertyId: form.propertyId,
        roomNumber: form.roomNumber,
        floor: Number(form.floor),
        type: form.type,
        capacity: Number(form.capacity),
      })
    },
    onSuccess: (room) => {
      toast.success(mode === 'edit' ? 'Room updated successfully.' : 'Room created successfully.')
      navigate(`/rooms/${room._id || roomId}`)
    },
    onError: (err) => {
      setErrors(fieldErrors(err))
      setError(err.message)
    },
  })

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={mode === 'edit' ? 'Edit room' : 'Add room'} />
      <Card className="p-4 sm:p-6">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          {mode === 'create' ? (
            <Field label="Property" required error={errors.propertyId}>
              <Select value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value })}>
                <option value="">Select property</option>
                {asArray(properties.data).map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Room number" required error={errors.roomNumber}>
            <Input value={form.roomNumber} onChange={(e) => setForm({ ...form, roomNumber: e.target.value })} />
          </Field>
          <Field label="Floor" required hint="0 is the ground floor" error={errors.floor}>
            <Input type="number" min="0" value={form.floor} onChange={(e) => setForm({ ...form, floor: e.target.value })} />
          </Field>
          <Field label="Type">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {Object.entries(ROOM_TYPE).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Number of beds" required>
            <Input type="number" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
          </Field>
          {mode === 'edit' ? (
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {Object.entries(ROOM_STATUS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </Select>
            </Field>
          ) : null}
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending}>
            Save
          </Button>
        </form>
      </Card>
    </div>
  )
}

// Removes a room or bed for good, after asking.
function DeleteButton({ what, label, run }) {
  const navigate = useNavigate()
  const refresh = useRefreshRooms()
  const remove = useMutation({
    mutationFn: run,
    onSuccess: () => {
      toast.success('Deleted.')
      refresh()
      navigate('/rooms')
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Button variant="danger" loading={remove.isPending} onClick={() => { if (window.confirm(`Delete ${what}? This cannot be undone.`)) remove.mutate() }}>
      {label}
    </Button>
  )
}

// One row in the Actions sheet of a room.
const ACTION = 'flex min-h-12 w-full items-center rounded-xl border border-line bg-card px-4 text-left text-sm font-semibold text-ink-950 transition hover:border-brand/40'

export function RoomDetailPage() {
  const { roomId } = useParams()
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const refresh = useRefreshRooms()
  const [confirm, setConfirm] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const { open: openForm, forms } = useRoomForms()
  const room = useQuery({ queryKey: ['room', roomId], queryFn: () => roomApi.get(roomId) })
  const propertyId = room.data?.property?._id || room.data?.property
  // The same beds as on the map, so both always say the same.
  const map = useQuery({ queryKey: ['room-map', propertyId], queryFn: () => roomApi.map({ propertyId }), enabled: Boolean(propertyId), refetchOnMount: 'always' })
  const allocations = useQuery({ queryKey: ['allocations'], queryFn: () => allocationApi.list(), enabled: can(user, PERMISSIONS.VIEW_ALLOCATIONS) })
  const deactivate = useMutation({
    mutationFn: () => roomApi.deactivate(roomId),
    onSuccess: () => {
      toast.success('Room is no longer in use.')
      refresh()
      navigate('/rooms')
    },
    onError: (e) => toast.error(e.message),
  })
  if (room.isError) return <ErrorState message={room.error.message} onRetry={room.refetch} />
  if (map.isError) return <ErrorState message={map.error.message} onRetry={map.refetch} />
  const property = map.data?.properties?.[0]
  const r = asArray(property?.floors).flatMap((f) => f.rooms).find((x) => x._id === roomId)
  if (room.isLoading || map.isLoading) return <TableSkeleton rows={4} />
  if (!r) return <ErrorState title="Room not found." message="It may have been deleted." />
  const n = countStates(r.beds)
  const past = asArray(allocations.data).filter((a) => (a.room?._id || a.room) === roomId && a.status !== 'ACTIVE')

  return (
    <div>
      <PageHeader
        title={`Room ${r.roomNumber}`}
        description={`${property.name} · ${floorName(r.floor)} · ${ROOM_TYPE[r.type] || r.type}`}
        actions={property.canEditRooms || property.canRemoveRooms ? <Button variant="secondary" size="sm" onClick={() => setActionsOpen(true)}>Actions</Button> : null}
      />
      {actionsOpen ? (
        <Modal open title={`Room ${r.roomNumber}`} onClose={() => setActionsOpen(false)}>
          <div className="grid gap-2.5">
            {property.canEditRooms ? <button type="button" className={ACTION} onClick={() => { setActionsOpen(false); openForm({ type: 'EDIT', room: r }) }}>Edit room</button> : null}
            {property.canRemoveRooms ? (
              <>
                {r.status !== 'INACTIVE' ? <button type="button" className={ACTION} onClick={() => { setActionsOpen(false); setConfirm(true) }}>Stop using this room</button> : null}
                <DeleteButton what={`room ${r.roomNumber} and its beds`} label="Delete room" run={() => roomApi.remove(roomId)} />
              </>
            ) : null}
          </div>
        </Modal>
      ) : null}
      {r.status !== 'ACTIVE' ? <p className="mb-3 rounded-xl border border-warning/50 px-3.5 py-2.5 text-sm font-medium text-warning">{ROOM_STATUS[r.status] || r.status}</p> : null}
      <Card className="grid grid-cols-3 divide-x divide-line py-3 text-center">
        {[['Beds', r.beds.length], ['Living here', (n.OCCUPIED || 0) + (n.VACATING || 0)], ['Vacant', n.VACANT || 0]].map(([label, value]) => (
          <div key={label}><p className={cx('font-display text-2xl font-semibold tabular', label === 'Vacant' && value ? 'text-brand' : 'text-ink-950')}>{value}</p><p className="text-xs text-ink-600">{label}</p></div>
        ))}
      </Card>
      <h2 className="mb-3 mt-6 font-display text-xl font-semibold text-ink-950">Beds</h2>
      <RoomBeds room={r} property={property} onForm={openForm} />
      {forms}
      {past.length ? (
        <>
          <h2 className="mb-3 mt-6 font-display text-xl font-semibold text-ink-950">Stayed here before</h2>
          <DataTable
            rows={past}
            rowTo={(a) => `/tenants/${a.tenant?._id || a.tenant}`}
            columns={[
              { key: 'tenant', header: 'Resident', render: (a) => nameOf(a.tenant) },
              { key: 'bed', header: 'Bed', render: (a) => a.bed?.bedNumber },
              { key: 'startDate', header: 'From', render: (a) => formatDate(a.startDate) },
              { key: 'endDate', header: 'To', render: (a) => (a.endDate ? formatDate(a.endDate) : '—') },
            ]}
          />
        </>
      ) : null}
      <ConfirmDialog
        open={confirm}
        title="Stop using this room?"
        description="Nobody can be booked into it until you make it active again under Edit room. Its records stay."
        confirmLabel="Stop using"
        danger
        onClose={() => setConfirm(false)}
        onConfirm={() => deactivate.mutate()}
        loading={deactivate.isPending}
      />
    </div>
  )
}

export function BedFormPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const roomId = params.get('roomId')
  const [bedNumber, setBedNumber] = useState('')
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: () => bedApi.create(roomId, { bedNumber }),
    onSuccess: (bed) => {
      toast.success('Bed created successfully.')
      navigate(`/beds/${bed._id}`)
    },
    onError: (e) => setError(e.message),
  })
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Add bed" />
      <Card className="p-4 sm:p-6">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <Field label="Bed number" required>
            <Input value={bedNumber} onChange={(e) => setBedNumber(e.target.value)} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending} disabled={!roomId}>
            Create
          </Button>
        </form>
      </Card>
    </div>
  )
}

export function BedDetailPage() {
  const { bedId } = useParams()
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(false)
  const [bedNumber, setBedNumber] = useState('')
  const [status, setStatus] = useState('AVAILABLE')
  const refresh = useRefreshRooms()
  const bed = useQuery({ queryKey: ['bed', bedId], queryFn: () => bedApi.get(bedId) })
  const allocations = useQuery({ queryKey: ['allocations'], queryFn: () => allocationApi.list() })
  useEffect(() => {
    if (bed.data) {
      setBedNumber(bed.data.bedNumber)
      setStatus(bed.data.status)
    }
  }, [bed.data])
  const update = useMutation({
    // The status of a bed someone lives on follows the stay, so only what changed is sent.
    mutationFn: () => bedApi.update(bedId, { bedNumber: bedNumber.trim(), ...(status !== bed.data.status ? { status } : {}) }),
    onSuccess: () => { toast.success('Bed saved.'); refresh(); bed.refetch() },
    onError: (e) => toast.error(e.message),
  })
  const deactivate = useMutation({
    mutationFn: () => bedApi.deactivate(bedId),
    onSuccess: () => {
      toast.success('Bed is no longer in use.')
      refresh()
      navigate('/rooms')
    },
    onError: (e) => toast.error(e.message),
  })
  if (bed.isError) return <ErrorState message={bed.error.message} onRetry={bed.refetch} />
  const b = bed.data
  const occupied = b?.status === 'OCCUPIED'
  const related = asArray(allocations.data).filter((a) => (a.bed?._id || a.bed) === bedId)
  return (
    <div className="max-w-2xl">
      <PageHeader title={b ? `Bed ${b.bedNumber}` : 'Bed'} description={b ? `Room ${nameOf(b.room, '')}` : ''} />
      <Card className="p-4 sm:p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); update.mutate() }}>
          <Field label="Bed name" required>
            <Input value={bedNumber} onChange={(e) => setBedNumber(e.target.value)} required maxLength={50} />
          </Field>
          {occupied ? <p className="text-sm text-ink-600">Someone is staying on this bed, so its status changes by itself when they leave or shift.</p> : (
            <Field label="Status">
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                {Object.entries(BED_STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </Select>
            </Field>
          )}
          <Button type="submit" className="w-full sm:w-auto sm:justify-self-start" disabled={!b} loading={update.isPending}>Save</Button>
        </form>
        {b && !occupied && can(user, PERMISSIONS.REMOVE_ROOMS) ? (
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4 [&>:last-child:nth-child(odd)]:col-span-2 sm:flex">
            {b.status !== 'INACTIVE' ? <Button variant="secondary" onClick={() => setConfirm(true)}>Stop using</Button> : null}
            <DeleteButton what={`bed ${b.bedNumber}`} label="Delete bed" run={() => bedApi.remove(bedId)} />
          </div>
        ) : null}
      </Card>
      <h2 className="mb-3 mt-6 font-display text-xl font-semibold text-ink-950">Who stayed here</h2>
      <DataTable
        rows={related}
        rowTo={(a) => `/tenants/${a.tenant?._id || a.tenant}`}
        emptyTitle="Nobody has stayed on this bed"
        columns={[
          { key: 'tenant', header: 'Resident', render: (a) => nameOf(a.tenant) },
          { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
          { key: 'startDate', header: 'From', render: (a) => formatDate(a.startDate) },
        ]}
      />
      <ConfirmDialog
        open={confirm}
        title="Stop using this bed?"
        description="Nobody can be booked on it until you set it to “Free to use” again."
        confirmLabel="Stop using"
        danger
        onClose={() => setConfirm(false)}
        onConfirm={() => deactivate.mutate()}
        loading={deactivate.isPending}
      />
    </div>
  )
}
