import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CollectRent } from '../../components/money/CollectRent'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightLeft, CalendarClock, ClipboardCheck, IndianRupee, LogOut, MessageCircle, MoreHorizontal, Pencil, Phone, Share2, Undo2, Plus } from 'lucide-react'
import { allocationApi, bedApi, complaintApi, paymentApi, propertyApi, rentApi, roomApi, tenantApi, enquiryApi } from '../../services/apis'
import { Button, Card, Field, Input, PageHeader, Select, StatusBadge, Tabs, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { fieldErrors } from '../../services/apiClient'
import { formatDate, formatINR, nameOf, toInputDate } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { monthLabel } from '../../utils/dates'
import { usePropertyStore } from '../../store/propertyStore'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'
import { InviteShare } from '../../components/ui/InviteShare'
import { DepositPanel } from './DepositPages'
import { TenantProfile } from './TenantProfile'
import { KycPanel } from '../kyc/KycPanel'
import { TenantCards } from './TenantCards'
import { ResidentAvatar } from '../../components/people/ResidentAvatar'
import { mayShift, ShiftRoomModal } from '../../components/people/ShiftRoomModal'
import { mayChangeRent, RentPlanModal } from '../../components/people/RentPlanModal'

// One Add button: it asks who is being added, so a first-time user does not have to guess between two buttons.
function AddResidentButton({ user }) {
  const [open, setOpen] = useState(false)
  const options = [
    ...(can(user, PERMISSIONS.MANAGE_BOOKINGS) ? [{ to: '/bookings/new', title: 'Someone new', hint: 'They have decided to take a bed. Make a booking, then move them in.' }] : []),
    ...(user?.role === ROLES.BUSINESS_OWNER ? [{ to: '/rooms', title: 'Someone who already lives here', hint: 'Open Rooms, tap a vacant bed and press “Add resident”.' }, { to: '/import', title: 'Many people from Excel', hint: 'Fill in one sheet with everyone who already lives here.' }] : []),
  ]
  if (!options.length) return null
  if (options.length === 1) return <Link to={options[0].to}><Button><Plus size={16} aria-hidden="true" /> Add resident</Button></Link>
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus size={16} aria-hidden="true" /> Add resident</Button>
      <Modal open={open} title="Who are you adding?" onClose={() => setOpen(false)}>
        <div className="grid gap-3">
          {options.map((o) => (
            <Link key={o.to} to={o.to} className="rounded-2xl border border-line bg-card p-4 transition active:scale-[0.98] active:bg-ink-50">
              <span className="block font-display text-lg text-ink-950">{o.title}</span>
              <span className="mt-0.5 block text-sm text-ink-600">{o.hint}</span>
            </Link>
          ))}
        </div>
      </Modal>
    </>
  )
}

export function TenantListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [status, setStatus] = useState('ACTIVE')
  const [search, setSearch] = useState('')
  const tenants = useQuery({
    queryKey: ['tenants', 'cards', { propertyId, status }],
    queryFn: () => tenantApi.cards({ status, ...(propertyId ? { propertyId } : {}) }),
    refetchOnMount: 'always',
  })
  const rows = asArray(tenants.data).filter((t) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [t.name, t.phone, t.email, t.stay?.roomNumber].join(' ').toLowerCase().includes(q)
  })
  return (
    <div>
      <PageHeader
        title="Tenants"
        description="New residents are added from Bookings, when they move in."
        actions={<AddResidentButton user={user} />}
      />
      <div className="mb-4 grid grid-cols-[1fr_8.5rem] gap-2.5 sm:grid-cols-3 sm:gap-3">
        <Input type="search" placeholder="Name or room" aria-label="Search tenants" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={status} aria-label="Show tenants by status" onChange={(e) => setStatus(e.target.value)}>
          {Object.entries({ ACTIVE: 'Active', NOTICE_PERIOD: 'On notice', LEFT: 'Left', ALL: 'All' }).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </Select>
      </div>
      <TenantCards
        key={`${propertyId}-${status}`}
        query={tenants}
        rows={rows}
        emptyAction={
          can(user, PERMISSIONS.MANAGE_BOOKINGS) ? (
            <Link to="/bookings/new">
              <Button>New booking</Button>
            </Link>
          ) : null
        }
      />
    </div>
  )
}

export function TenantFormPage({ mode }) {
  const { tenantId } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const existing = useQuery({
    queryKey: ['tenant', tenantId],
    queryFn: () => tenantApi.get(tenantId),
    enabled: mode === 'edit',
  })
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  // "Add as tenant" on an enquiry arrives with the details already known.
  const [preset] = useSearchParams()
  const [form, setForm] = useState({
    propertyId: preset.get('propertyId') || currentPropertyId || '',
    name: preset.get('name') || '',
    phone: preset.get('phone') || '',
    email: preset.get('email') || '',
    gender: preset.get('gender') || 'MALE',
    address: '',
    moveInDate: toInputDate(new Date()),
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelationship: '',
  })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  useEffect(() => {
    if (existing.data) {
      const t = existing.data
      setForm({
        propertyId: t.property?._id || t.property || '',
        name: t.name || '',
        phone: t.phone || '',
        email: t.email || '',
        gender: t.gender || 'MALE',
        address: t.address || '',
        moveInDate: toInputDate(t.moveInDate),
        emergencyName: t.emergencyContact?.name || '',
        emergencyPhone: t.emergencyContact?.phone || '',
        emergencyRelationship: t.emergencyContact?.relationship || '',
      })
    }
  }, [existing.data])

  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name,
        phone: form.phone,
        email: form.email || '',
        gender: form.gender,
        address: form.address || undefined,
        moveInDate: form.moveInDate,
        emergencyContact: {
          name: form.emergencyName || undefined,
          phone: form.emergencyPhone || undefined,
          relationship: form.emergencyRelationship || undefined,
        },
      }
      if (mode === 'create') body.propertyId = form.propertyId
      return mode === 'edit' ? tenantApi.update(tenantId, body) : tenantApi.create(body)
    },
    onSuccess: (tenant) => {
      if (mode === 'create') {
        const enquiryId = preset.get('enquiryId')
        if (enquiryId) enquiryApi.update(enquiryId, { tenantId: tenant._id }).catch(() => toast.warning('The enquiry could not be marked as joined.'))
        toast.success('Tenant created. Now allocate a bed.')
        navigate(`/allocations/new?tenantId=${tenant._id}&propertyId=${form.propertyId}`)
        return
      }
      // Forget the old copy altogether, so neither this resident's page nor the edit form can show it again.
      qc.removeQueries({ queryKey: ['tenant', tenantId] })
      toast.success(tenant.signInNote ? `Saved. ${tenant.signInNote}` : 'Tenant updated successfully.')
      navigate(`/tenants/${tenant._id || tenantId}`)
    },
    onError: (err) => {
      setErrors(fieldErrors(err))
      setError(err.message)
    },
  })

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={mode === 'edit' ? 'Edit tenant' : 'Add existing resident'} description={mode === 'edit' ? undefined : 'Only for people who already live here. For someone new, make a booking.'} />
      <Card className="p-6">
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
                <option value="">Select</option>
                {asArray(properties.data).map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Name" required error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" required error={errors.phone} hint={mode === 'edit' ? 'Residents with the app sign in with this number.' : undefined}>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Email" error={errors.email}>
              <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
          </div>
          <Field label="Gender">
            <Select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              {['MALE', 'FEMALE', 'OTHER'].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </Select>
          </Field>
          <Field label="Address">
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="Move-in date" required>
            <Input type="date" value={form.moveInDate} onChange={(e) => setForm({ ...form, moveInDate: e.target.value })} />
          </Field>
          <p className="text-xs uppercase tracking-[0.14em] text-ink-400">Emergency contact</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Name">
              <Input value={form.emergencyName} onChange={(e) => setForm({ ...form, emergencyName: e.target.value })} />
            </Field>
            <Field label="Phone">
              <Input value={form.emergencyPhone} onChange={(e) => setForm({ ...form, emergencyPhone: e.target.value })} />
            </Field>
            <Field label="Relationship">
              <Input value={form.emergencyRelationship} onChange={(e) => setForm({ ...form, emergencyRelationship: e.target.value })} />
            </Field>
          </div>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending}>
            Save
          </Button>
        </form>
      </Card>
    </div>
  )
}

export function TenantDetailPage() {
  const { tenantId } = useParams()
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState(searchParams.get('tab') || 'overview')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteLink, setInviteLink] = useState('')
  const [noticeOpen, setNoticeOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [shiftOpen, setShiftOpen] = useState(false)
  const [rentOpen, setRentOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [noticeDate, setNoticeDate] = useState('')
  const [moveDate, setMoveDate] = useState(toInputDate(new Date()))
  const tenant = useQuery({ queryKey: ['tenant', tenantId], queryFn: () => tenantApi.get(tenantId) })
  const allocations = useQuery({ queryKey: ['allocations'], queryFn: () => allocationApi.list() })
  const dues = useQuery({ queryKey: ['rent-dues', tenantId], queryFn: () => rentApi.dues({ tenantId }) })
  const payments = useQuery({
    queryKey: ['payments', { tenantId }],
    queryFn: () => paymentApi.list({ tenantId }),
  })
  const complaints = useQuery({
    queryKey: ['complaints', { tenantId }],
    queryFn: () => complaintApi.list({ tenantId }),
  })
  const t = tenant.data
  const hasAccount = t?.accountStatus === 'ACTIVE'
  const stay = asArray(allocations.data).filter((a) => (a.tenant?._id || a.tenant) === tenantId)
  const active = stay.find((a) => a.status === 'ACTIVE')

  const invite = useMutation({
    mutationFn: (body) => tenantApi.invite(tenantId, body),
    onSuccess: (link) => {
      // The server answers with { invitationUrl, expiresAt, ... }. Show only the link, never the raw response.
      const url = typeof link === 'string' ? link : link?.invitationUrl || link?.invitationLink
      if (!url) { toast.error('The invitation was created but no link came back. Try again.'); return }
      setInviteLink(url)
      toast.success('Invitation created.')
      qc.invalidateQueries({ queryKey: ['tenant', tenantId] })
    },
    onError: (e) => toast.error(e.message),
  })
  const notice = useMutation({
    mutationFn: () => tenantApi.notice(tenantId, { expectedMoveOutDate: noticeDate }),
    onSuccess: () => {
      toast.success('Notice period started.')
      setNoticeOpen(false)
      qc.invalidateQueries({ queryKey: ['tenant', tenantId] })
    },
    onError: (e) => toast.error(e.message),
  })
  const cancelNotice = useMutation({
    mutationFn: () => tenantApi.cancelNotice(tenantId),
    onSuccess: () => { toast.success('Notice withdrawn. The tenant is staying on.'); qc.invalidateQueries({ queryKey: ['tenant', tenantId] }) },
    onError: (e) => toast.error(e.message),
  })
  const moveOut = useMutation({
    mutationFn: () => tenantApi.moveOut(tenantId, { actualMoveOutDate: moveDate }),
    onSuccess: () => {
      toast.success('Tenant moved out. The bed is free and monthly rent has stopped.')
      setMoveOpen(false)
      qc.invalidateQueries({ queryKey: ['tenant', tenantId] })
      qc.invalidateQueries({ queryKey: ['allocations'] })
      qc.invalidateQueries({ queryKey: ['rent-plans'] })
    },
    onError: (e) => toast.error(e.message),
  })

  const digits = String(t?.phone || '').replace(/\D/g, '')
  const owes = asArray(dues.data).some((d) => !['PAID', 'CANCELLED'].includes(d.status) && d.amount > d.paidAmount)

  if (tenant.isError) return <p className="text-danger">{tenant.error.message}</p>

  return (
    <div>
      <PageHeader
        title={t?.name || 'Tenant'}
        description={t ? `${nameOf(t.property)} · ${t.phone}` : ''}
        actions={
          <div className="flex items-center gap-2">
            {can(user, PERMISSIONS.EDIT_TENANTS) ? (
              <Link to={`/tenants/${tenantId}/edit`}>
                <Button variant="secondary" size="sm"><Pencil size={14} /> Edit</Button>
              </Link>
            ) : null}
            <Button variant="secondary" size="sm" onClick={() => setActionsOpen(true)}>
              <MoreHorizontal size={16} /> Actions
            </Button>
          </div>
        }
      />
      {actionsOpen ? (
        <Modal open title={`Actions · ${t?.name || 'Resident'}`} onClose={() => setActionsOpen(false)}>
          <div className="grid gap-2">
            {t && t.status !== 'LEFT' ? (
              <Link to={`/tenants/${tenantId}/onboarding`} onClick={() => setActionsOpen(false)} className="flex items-center gap-3 rounded-xl border border-line bg-card p-3.5 transition hover:border-brand/40 active:scale-[0.99]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><ClipboardCheck size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-950">Move-in checklist</span>
                  <span className="block text-xs text-ink-500">Photo, ID proof, and agreement</span>
                </span>
              </Link>
            ) : null}
            {t && t.status !== 'LEFT' && active && mayShift(user) ? (
              <button type="button" onClick={() => { setActionsOpen(false); setShiftOpen(true) }} className="flex w-full items-center gap-3 rounded-xl border border-line bg-card p-3.5 text-left transition hover:border-brand/40 active:scale-[0.99]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-info-bg text-info"><ArrowRightLeft size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-950">Shift room</span>
                  <span className="block text-xs text-ink-500">Move to another free bed in this property</span>
                </span>
              </button>
            ) : null}
            {t && t.status !== 'LEFT' && mayChangeRent(user) ? (
              <button type="button" onClick={() => { setActionsOpen(false); setRentOpen(true) }} className="flex w-full items-center gap-3 rounded-xl border border-line bg-card p-3.5 text-left transition hover:border-brand/40 active:scale-[0.99]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-bg text-success"><IndianRupee size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-950">Change rent</span>
                  <span className="block text-xs text-ink-500">Update monthly rent or billing day</span>
                </span>
              </button>
            ) : null}
            <button type="button" onClick={() => { setActionsOpen(false); setInviteOpen(true); setInviteLink('') }} className="flex w-full items-center gap-3 rounded-xl border border-line bg-card p-3.5 text-left transition hover:border-brand/40 active:scale-[0.99]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><Share2 size={18} /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink-950">{hasAccount ? 'Re-invite / Reset password' : 'Invite to portal'}</span>
                <span className="block text-xs text-ink-500">Create a sign-in link for the resident</span>
              </span>
            </button>
            {t?.status === 'ACTIVE' ? (
              <button type="button" onClick={() => { setActionsOpen(false); setNoticeOpen(true) }} className="flex w-full items-center gap-3 rounded-xl border border-line bg-card p-3.5 text-left transition hover:border-brand/40 active:scale-[0.99]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning-bg text-warning"><CalendarClock size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-950">Start notice</span>
                  <span className="block text-xs text-ink-500">Set expected move-out date</span>
                </span>
              </button>
            ) : null}
            {t?.status === 'NOTICE_PERIOD' ? (
              <button type="button" disabled={cancelNotice.isPending} onClick={() => { setActionsOpen(false); cancelNotice.mutate() }} className="flex w-full items-center gap-3 rounded-xl border border-line bg-card p-3.5 text-left transition hover:border-brand/40 active:scale-[0.99]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning-bg text-warning"><Undo2 size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-950">Cancel notice</span>
                  <span className="block text-xs text-ink-500">Resident is staying on</span>
                </span>
              </button>
            ) : null}
            {t?.status !== 'LEFT' ? (
              <button type="button" onClick={() => { setActionsOpen(false); setMoveOpen(true) }} className="mt-1 flex w-full items-center gap-3 rounded-xl border border-danger/25 bg-danger-bg/60 p-3.5 text-left transition hover:border-danger/50 active:scale-[0.99]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger/15 text-danger"><LogOut size={18} /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-danger">Move out</span>
                  <span className="block text-xs text-danger/80">Free the bed and stop monthly rent</span>
                </span>
              </button>
            ) : null}
          </div>
        </Modal>
      ) : null}
      {rentOpen ? <RentPlanModal tenant={t} onClose={() => setRentOpen(false)} /> : null}
      {shiftOpen ? <ShiftRoomModal tenant={t} propertyId={t.property?._id || t.property} onClose={() => setShiftOpen(false)} /> : null}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {t?.profilePictureAt ? <ResidentAvatar tenantId={t._id} name={t.name} pictureAt={t.profilePictureAt} className="h-16 w-16 rounded-full" /> : null}
        <StatusBadge status={t?.status} />
        {active ? (
          <span className="text-sm text-ink-600">
            Room {active.room?.roomNumber} · Bed {active.bed?.bedNumber}
          </span>
        ) : null}
      </div>
      {/* What is done most with a resident, one tap away. */}
      {t ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {owes && can(user, PERMISSIONS.COLLECT_RENT) ? <Button className="w-full sm:w-auto" onClick={() => setCollecting(true)}><IndianRupee size={16} /> Collect rent</Button> : null}
          {digits.length >= 10 ? <a href={`tel:${t.phone}`} className="flex-1 sm:flex-none"><Button variant="secondary" className="w-full"><Phone size={15} /> Call</Button></a> : null}
          {digits.length >= 10 ? <a href={`https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`} target="_blank" rel="noreferrer" className="flex-1 sm:flex-none"><Button variant="secondary" className="w-full"><MessageCircle size={15} /> WhatsApp</Button></a> : null}
          <Link to={`/tenants/${t._id}/checklist`} className="flex-1 sm:flex-none"><Button variant="secondary" className="w-full"><ClipboardCheck size={15} /> Room list</Button></Link>
        </div>
      ) : null}
      {collecting ? <CollectRent open find={t.phone} property={t.property?._id || t.property} onClose={() => { setCollecting(false); qc.invalidateQueries({ queryKey: ['rent-dues', tenantId] }); qc.invalidateQueries({ queryKey: ['payments', { tenantId }] }) }} /> : null}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'stay', label: 'Stay' },
          { id: 'rent', label: 'Rent' },
          { id: 'payments', label: 'Payments' },
          { id: 'deposit', label: 'Deposit' },
          { id: 'kyc', label: 'KYC & agreement' },
          { id: 'complaints', label: 'Complaints' },
        ]}
      />
      <div className="mt-5">
        {tab === 'overview' && t ? <TenantProfile tenant={t} active={active} dues={asArray(dues.data)} payments={asArray(payments.data)} complaints={asArray(complaints.data)} onTab={setTab} /> : null}
        {tab === 'stay' ? (
          <DataTable
            rows={stay}
            rowTo={(a) => `/allocations/${a._id}`}
            emptyTitle="No allocations"
            columns={[
              { key: 'room', header: 'Room', render: (a) => (a.room?.roomNumber ? `Room ${a.room.roomNumber}` : '—') },
              { key: 'bed', header: 'Bed', render: (a) => a.bed?.bedNumber },
              { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
              { key: 'startDate', header: 'Start', render: (a) => formatDate(a.startDate) },
              { key: 'endDate', header: 'End', render: (a) => formatDate(a.endDate) },
            ]}
          />
        ) : null}
        {tab === 'rent' ? (
          <DataTable
            rows={dues.data || []}
            emptyTitle="No rent dues"
            columns={[
              { key: 'billingMonth', header: 'Month', render: (d) => monthLabel(d.billingMonth) },
              { key: 'amount', header: 'Amount', phone: 'value', render: (d) => formatINR(d.amount) },
              { key: 'paidAmount', header: 'Paid', render: (d) => formatINR(d.paidAmount) },
              { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
              { key: 'dueDate', header: 'Due', phone: 'fact', render: (d) => formatDate(d.dueDate) },
            ]}
          />
        ) : null}
        {tab === 'payments' ? (
          <DataTable
            rows={payments.data || []}
            rowTo={(p) => `/payments/${p._id}`}
            emptyTitle="No payments"
            columns={[
              { key: 'amount', header: 'Amount', render: (p) => formatINR(p.amount) },
              { key: 'method', header: 'Method' },
              { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
              { key: 'paymentDate', header: 'Date', render: (p) => formatDate(p.paymentDate) },
            ]}
          />
        ) : null}
        {tab === 'deposit' && t ? <DepositPanel tenant={t} /> : null}
        {tab === 'kyc' && t ? <KycPanel tenant={t} /> : null}
        {tab === 'complaints' ? (
          <DataTable
            rows={complaints.data || []}
            rowTo={(c) => `/complaints/${c._id}`}
            emptyTitle="No complaints"
            columns={[
              { key: 'title', header: 'Title' },
              { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
              { key: 'createdAt', header: 'Created', render: (c) => formatDate(c.createdAt) },
            ]}
          />
        ) : null}
      </div>

      <Modal
        open={inviteOpen}
        title={hasAccount && !inviteLink ? `Reset password for ${t?.name || 'tenant'}` : `Invite ${t?.name || 'tenant'} to the portal`}
        onClose={() => setInviteOpen(false)}
        footer={
          !inviteLink ? (
            <>
              <Button variant="secondary" onClick={() => setInviteOpen(false)}>Cancel</Button>
              {!hasAccount ? <Button loading={invite.isPending} onClick={() => invite.mutate({})}>Create invitation link</Button> : null}
              {hasAccount && [ROLES.BUSINESS_OWNER, ROLES.PROPERTY_MANAGER].includes(user?.role) ? <Button variant="danger" loading={invite.isPending} onClick={() => invite.mutate({ resetPassword: true })}>Erase password and create link</Button> : null}
            </>
          ) : (
            <Button onClick={() => setInviteOpen(false)}>Done</Button>
          )
        }
      >
        {inviteLink ? (
          <InviteShare link={inviteLink} name={t?.name} phone={t?.phone} role="a resident" property={nameOf(t?.property)} inviter={user?.name} />
        ) : hasAccount ? (
          <div className="grid gap-2 text-sm leading-6 text-ink-600">
            <p>{t?.name} already has an account. This <strong className="text-ink-950">erases the old password</strong>, signs them out, and makes a one-time link to create a new password.</p>
            <p>{[ROLES.BUSINESS_OWNER, ROLES.PROPERTY_MANAGER].includes(user?.role) ? 'They cannot sign in until they open the link and set the new password. Send it on WhatsApp.' : 'Only the owner or a manager can do this. The resident can also use “Forgot password” on the sign-in page.'}</p>
          </div>
        ) : (
          <p className="text-sm text-ink-600">This makes a one-time link for {t?.name} to set a password and open the resident portal. No e-mail is needed: send it on WhatsApp. The link works for 3 days, and you can create a new one any time before it is used.</p>
        )}
      </Modal>
      <Modal
        open={noticeOpen}
        title="Start notice period"
        onClose={() => setNoticeOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setNoticeOpen(false)}>Cancel</Button>
            <Button loading={notice.isPending} onClick={() => notice.mutate()}>Confirm</Button>
          </>
        }
      >
        <Field label="Expected move-out date" required>
          <Input type="date" value={noticeDate} onChange={(e) => setNoticeDate(e.target.value)} />
        </Field>
      </Modal>
      <Modal
        open={moveOpen}
        title="Move this tenant out?"
        onClose={() => setMoveOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMoveOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={moveOut.isPending} onClick={() => moveOut.mutate()}>Move out</Button>
          </>
        }
      >
        <div className="grid gap-4">
          <p className="text-sm text-ink-600">This ends the stay, frees the bed and stops monthly rent. Unpaid dues stay on record; settle the deposit from the Deposit tab.</p>
          <Field label="Move-out date" required>
            <Input type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  )
}

function Info({ label, value }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-[0.14em] text-ink-400">{label}</p>
      <p className="mt-1">{value}</p>
    </div>
  )
}

export function AllocationListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({
    queryKey: ['allocations', propertyId],
    queryFn: () => allocationApi.list(propertyId ? { propertyId } : {}),
  })
  return (
    <div>
      <PageHeader
        title="Allocations"
        description="Who is in which bed. New residents get their bed from Bookings; use this to move someone to another bed."
        actions={
          can(user, PERMISSIONS.ADD_ALLOCATIONS) ? (
            <Link to="/allocations/new">
              <Button>New allocation</Button>
            </Link>
          ) : null
        }
      />
      <DataTable
        loading={query.isLoading}
        error={query.error}
        onRetry={() => query.refetch()}
        rows={query.data || []}
        rowTo={(a) => `/allocations/${a._id}`}
        emptyTitle="No allocations"
        emptyDescription="Allocate a tenant to an available bed to occupy inventory."
        columns={[
          { key: 'tenant', header: 'Tenant', render: (a) => nameOf(a.tenant) },
          { key: 'property', header: 'Property', phone: 'line', render: (a) => nameOf(a.property) },
          { key: 'room', header: 'Room', phone: 'sub', render: (a) => (a.room?.roomNumber ? `Room ${a.room.roomNumber}` : null) },
          { key: 'bed', header: 'Bed', phone: 'sub', render: (a) => (a.bed?.bedNumber ? `Bed ${a.bed.bedNumber}` : null) },
          { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
          { key: 'startDate', header: 'Start', render: (a) => formatDate(a.startDate) },
        ]}
      />
    </div>
  )
}

export function AllocationCreatePage() {
  const navigate = useNavigate()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [params] = useSearchParams()
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const user = useAuthStore((s) => s.user)
  const [propertyId, setPropertyId] = useState(params.get('propertyId') || currentPropertyId || '')
  const [roomId, setRoomId] = useState('')
  const [bedId, setBedId] = useState('')
  const [tenantId, setTenantId] = useState(params.get('tenantId') || '')
  const [startDate, setStartDate] = useState(toInputDate(new Date()))
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  // Only beds that are actually free, grouped by room.
  const freeBeds = useQuery({
    queryKey: ['beds', 'available', propertyId],
    queryFn: () => bedApi.listByProperty({ propertyId, status: 'AVAILABLE' }),
    enabled: Boolean(propertyId),
  })
  const activeAllocations = useQuery({
    queryKey: ['allocations', { propertyId, status: 'ACTIVE' }],
    queryFn: () => allocationApi.list({ propertyId, status: 'ACTIVE' }),
    enabled: Boolean(propertyId),
  })
  const tenants = useQuery({
    queryKey: ['tenants', { propertyId, status: 'ACTIVE' }],
    queryFn: () => tenantApi.list({ propertyId, status: 'ACTIVE' }),
    enabled: Boolean(propertyId),
  })
  const bedsByRoom = new Map()
  for (const b of asArray(freeBeds.data)) {
    const rid = b.room?._id || b.room
    if (!bedsByRoom.has(rid)) bedsByRoom.set(rid, { room: b.room, beds: [] })
    bedsByRoom.get(rid).beds.push(b)
  }
  const roomOptions = [...bedsByRoom.values()].sort((a, b) =>
    String(a.room?.roomNumber).localeCompare(String(b.room?.roomNumber), undefined, { numeric: true })
  )
  const bedOptions = bedsByRoom.get(roomId)?.beds || []
  const allocatedIds = new Set(
    asArray(activeAllocations.data)
      .filter((a) => a.status === 'ACTIVE')
      .map((a) => a.tenant?._id || a.tenant)
  )
  const unallocatedTenants = asArray(tenants.data).filter(
    (t) => !allocatedIds.has(t._id) || t._id === tenantId
  )
  const mutation = useMutation({
    mutationFn: () => allocationApi.create({ tenantId, bedId, startDate, notes: notes || undefined }),
    onSuccess: (a) => {
      if (can(user, PERMISSIONS.ADD_DUES)) {
        toast.success('Bed allocated. Set up the monthly rent next.')
        navigate(`/rent/plans/new?tenantId=${tenantId}&allocationId=${a._id}`)
        return
      }
      toast.success('Bed allocated successfully.')
      navigate(`/allocations/${a._id}`)
    },
    onError: (e) => setError(e.message),
  })

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Allocate a bed" description="Property → room → available bed → tenant." />
      <Card className="p-6">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            mutation.mutate()
          }}
        >
          <Field label="Property" required>
            <Select value={propertyId} onChange={(e) => { setPropertyId(e.target.value); setRoomId(''); setBedId(''); setTenantId('') }}>
              <option value="">Select</option>
              {asArray(properties.data).map((p) => (
                <option key={p._id} value={p._id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={`Room (${roomOptions.length} with free beds)`} required>
            <Select value={roomId} onChange={(e) => { setRoomId(e.target.value); setBedId('') }} disabled={!propertyId}>
              <option value="">Select</option>
              {roomOptions.map(({ room, beds }) => (
                <option key={room?._id || room} value={room?._id || room}>
                  Room {room?.roomNumber} · {beds.length} free {beds.length === 1 ? 'bed' : 'beds'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Available bed" required>
            <Select value={bedId} onChange={(e) => setBedId(e.target.value)} disabled={!roomId}>
              <option value="">Select</option>
              {bedOptions.map((b) => (
                <option key={b._id} value={b._id}>{b.bedNumber}</option>
              ))}
            </Select>
          </Field>
          <Field label="Tenant" required>
            <Select value={tenantId} onChange={(e) => setTenantId(e.target.value)} disabled={!propertyId}>
              <option value="">Select</option>
              {unallocatedTenants.map((t) => (
                <option key={t._id} value={t._id}>{t.name} · {t.phone}</option>
              ))}
            </Select>
          </Field>
          <Field label="Start date" required>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Notes">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending} disabled={!bedId || !tenantId}>
            Confirm allocation
          </Button>
        </form>
      </Card>
    </div>
  )
}

export function AllocationDetailPage() {
  const { allocationId } = useParams()
  const [endOpen, setEndOpen] = useState(false)
  const [endDate, setEndDate] = useState(toInputDate(new Date()))
  const query = useQuery({ queryKey: ['allocation', allocationId], queryFn: () => allocationApi.get(allocationId) })
  const qc = useQueryClient()
  const end = useMutation({
    mutationFn: () => allocationApi.end(allocationId, { endDate }),
    onSuccess: () => {
      toast.success('Allocation ended.')
      setEndOpen(false)
      qc.invalidateQueries({ queryKey: ['allocation', allocationId] })
    },
    onError: (e) => toast.error(e.message),
  })
  const a = query.data
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Allocation"
        actions={
          a?.status === 'ACTIVE' ? (
            <Button variant="danger" onClick={() => setEndOpen(true)}>
              End allocation
            </Button>
          ) : null
        }
      />
      <Card className="grid gap-3 p-6">
        <Info label="Tenant" value={nameOf(a?.tenant)} />
        <Info label="Property" value={nameOf(a?.property)} />
        <Info label="Room" value={a?.room?.roomNumber} />
        <Info label="Bed" value={a?.bed?.bedNumber} />
        <Info label="Status" value={<StatusBadge status={a?.status} />} />
        <Info label="Start" value={formatDate(a?.startDate)} />
        <Info label="End" value={formatDate(a?.endDate)} />
        <Info label="Notes" value={a?.notes || '—'} />
      </Card>
      <Modal
        open={endOpen}
        title="End this allocation?"
        onClose={() => setEndOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEndOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={end.isPending} onClick={() => end.mutate()}>End allocation</Button>
          </>
        }
      >
        <p className="mb-4 text-sm text-ink-600">The bed should become available again after the backend processes this.</p>
        <Field label="End date">
          <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
      </Modal>
    </div>
  )
}
