import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { complaintApi, propertyApi, tenantApi } from '../../services/apis'
import { Button, Card, Field, Input, PageHeader, Select, StatusBadge, Textarea } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { ConfirmDialog } from '../../components/modals/Modal'
import { COMPLAINT_CATS, ComplaintThread, DueText, isOpen, wordOf } from '../../components/ops/ComplaintThread'
import { PhotoSource } from '../../components/people/PhotoSource'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'
import { formatDate, nameOf } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'

const PRIORITIES = [['LOW', 'Low: 3 days'], ['MEDIUM', 'Medium: 2 days'], ['HIGH', 'High: 1 day'], ['URGENT', 'Urgent: 4 hours']]
const ROLE_WORD = { BUSINESS_OWNER: 'Owner', PROPERTY_MANAGER: 'Manager', STAFF: 'Staff' }
const STEP_WORD = { IN_PROGRESS: 'Start work', RESOLVED: 'Mark as fixed', CLOSED: 'Close it', CANCELLED: 'Cancel it' }
const place = (c) => (c.room ? `Room ${c.room.roomNumber} · Bed ${c.bed?.bedNumber || '—'}` : '—')

const VIEWS = {
  open: ['Open', isOpen],
  late: ['Late', (c) => isOpen(c) && c.late],
  answer: ['Waiting for the resident', (c) => c.status === 'RESOLVED'],
  all: ['All', () => true],
}

export function ComplaintListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [show, setShow] = useState('open')
  const query = useQuery({ queryKey: ['complaints', { propertyId }], queryFn: () => complaintApi.list(propertyId ? { propertyId } : {}) })
  const rows = asArray(query.data)
  return (
    <div>
      <PageHeader title="Complaints" actions={can(user, PERMISSIONS.MANAGE_COMPLAINTS) ? <Link to="/complaints/new"><Button>New complaint</Button></Link> : null} />
      <div className="mb-4 flex flex-wrap gap-2">
        {Object.entries(VIEWS).map(([key, [label, match]]) => (
          <Button key={key} size="sm" variant={show === key ? 'primary' : 'secondary'} aria-pressed={show === key} onClick={() => setShow(key)}>{label} ({rows.filter(match).length})</Button>
        ))}
      </div>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={rows.filter(VIEWS[show][1])}
        rowTo={(c) => `/complaints/${c._id}`}
        emptyTitle="No complaints here"
        columns={[
          { key: 'title', header: 'Title' },
          { key: 'tenant', header: 'Resident', phone: 'line', render: (c) => <span>{nameOf(c.tenant)}<span className="block text-xs text-ink-600">{place(c)}</span></span> },
          { key: 'priority', header: 'Priority', phone: 'badge', render: (c) => <StatusBadge status={c.priority} /> },
          { key: 'status', header: 'Status', phone: 'line', render: (c) => <span className="flex flex-wrap gap-1"><StatusBadge status={c.status} /><DueText complaint={c} /></span> },
          { key: 'assignedTo', header: 'Given to', render: (c) => nameOf(c.assignedTo, 'Nobody') },
          { key: 'createdAt', header: 'Raised', render: (c) => formatDate(c.createdAt) },
        ]}
      />
    </div>
  )
}

export function ComplaintFormPage() {
  const navigate = useNavigate()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [form, setForm] = useState({ propertyId: current || '', tenantId: '', title: '', description: '', category: 'MAINTENANCE', priority: 'MEDIUM' })
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value, ...(key === 'propertyId' ? { tenantId: '' } : {}) })
  const tenants = useQuery({
    queryKey: ['tenants', { propertyId: form.propertyId, status: 'ALL' }],
    queryFn: () => tenantApi.list({ propertyId: form.propertyId, status: 'ALL' }),
    enabled: Boolean(form.propertyId),
  })
  const mutation = useMutation({
    mutationFn: () => complaintApi.create(form),
    onSuccess: (c) => { toast.success('Complaint saved.'); navigate(`/complaints/${c._id}`, { replace: true }) },
  })
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="New complaint" description="The room and bed are taken from where the resident lives now." />
      <Card className="p-5 sm:p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); mutation.mutate() }}>
          <Field label="Property" htmlFor="c-property" required>
            <Select id="c-property" value={form.propertyId} onChange={set('propertyId')}>
              <option value="">Select</option>
              {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Resident" htmlFor="c-tenant" required>
            <Select id="c-tenant" value={form.tenantId} onChange={set('tenantId')} disabled={!form.propertyId}>
              <option value="">{tenants.isLoading ? 'Loading…' : 'Select'}</option>
              {asArray(tenants.data).filter((t) => t.status !== 'LEFT').map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Title" htmlFor="c-title" required><Input id="c-title" maxLength={150} value={form.title} onChange={set('title')} /></Field>
          <Field label="What is wrong?" htmlFor="c-text" required><Textarea id="c-text" maxLength={2000} value={form.description} onChange={set('description')} /></Field>
          <Field label="Category" htmlFor="c-cat"><Select id="c-cat" value={form.category} onChange={set('category')}>{COMPLAINT_CATS.map((c) => <option key={c} value={c}>{wordOf(c)}</option>)}</Select></Field>
          <Field label="Priority and time to fix" htmlFor="c-prio"><Select id="c-prio" value={form.priority} onChange={set('priority')}>{PRIORITIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          {mutation.error ? <p className="text-sm text-danger" role="alert">{mutation.error.message}</p> : null}
          <Button type="submit" loading={mutation.isPending} disabled={!form.tenantId || form.title.trim().length < 3 || form.description.trim().length < 5}>Save complaint</Button>
        </form>
      </Card>
    </div>
  )
}

function TeamSteps({ complaint: c }) {
  const qc = useQueryClient()
  const [notes, setNotes] = useState('')
  const [assignedTo, setAssignedTo] = useState('')
  const options = {
    onSuccess: (r) => { toast.success('Saved.'); setNotes(''); setAssignedTo(''); qc.setQueryData(['complaint', c._id], r); qc.invalidateQueries({ queryKey: ['complaints'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }) },
    onError: (e) => { toast.error(e.message); qc.invalidateQueries({ queryKey: ['complaint', c._id] }) },
  }
  const people = useQuery({ queryKey: ['complaint', c._id, 'assignees'], queryFn: () => complaintApi.assignees(c._id), enabled: isOpen(c) })
  const step = useMutation({ mutationFn: (status) => complaintApi.changeStatus(c._id, { status, resolutionNotes: notes.trim() || undefined }), ...options })
  const assign = useMutation({ mutationFn: () => complaintApi.assign(c._id, { assignedTo }), ...options })
  if (!c.nextSteps.length) return null
  return (
    <Card className="grid gap-4 p-5 sm:p-6">
      {c.status === 'RESOLVED' ? <p className="text-sm text-ink-600">Waiting for the resident to say it is fixed. If they do not answer, you can close it.</p> : null}
      <Field label="Note for the resident (optional)" htmlFor="step-note"><Input id="step-note" maxLength={1000} placeholder="What was done" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <div className="flex flex-wrap gap-2">
        {c.nextSteps.map((s) => (
          <Button key={s} size="sm" variant={['RESOLVED', 'CLOSED'].includes(s) ? 'primary' : 'secondary'} disabled={step.isPending} onClick={() => step.mutate(s)}>
            {c.status === 'RESOLVED' && s === 'IN_PROGRESS' ? 'Start work again' : STEP_WORD[s]}
          </Button>
        ))}
      </div>
      {isOpen(c) ? (
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <div className="min-w-52 flex-1">
            <Field label="Give it to" htmlFor="give-to">
              <Select id="give-to" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
                <option value="">{people.isLoading ? 'Loading…' : 'Choose a person'}</option>
                {asArray(people.data?.assignees ?? people.data).map((p) => <option key={p._id} value={p._id}>{p.name} · {ROLE_WORD[p.role] || p.role}</option>)}
              </Select>
            </Field>
          </div>
          <Button variant="secondary" loading={assign.isPending} disabled={!assignedTo} onClick={() => assign.mutate()}>Give</Button>
        </div>
      ) : null}
    </Card>
  )
}

export function ComplaintDetailPage() {
  const { complaintId } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const [del, setDel] = useState(false)
  const manage = can(user, PERMISSIONS.MANAGE_COMPLAINTS)
  const query = useQuery({ queryKey: ['complaint', complaintId], queryFn: () => complaintApi.get(complaintId), refetchInterval: 60000 })
  const remove = useMutation({
    mutationFn: () => complaintApi.remove(complaintId),
    onSuccess: () => { toast.success('Complaint deleted.'); qc.invalidateQueries({ queryKey: ['complaints'] }); navigate('/complaints', { replace: true }) },
    onError: (e) => toast.error(e.message),
  })
  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (!query.data) return <p className="text-sm text-danger">{query.error?.message}</p>
  return (
    <div className="max-w-2xl">
      <PageHeader title={query.data.title} actions={manage ? <Button variant="danger" onClick={() => setDel(true)}>Delete</Button> : null} />
      <ComplaintThread complaint={query.data} mayWrite={manage}>{manage ? <TeamSteps complaint={query.data} /> : null}</ComplaintThread>
      <ConfirmDialog open={del} title="Delete complaint?" description="Its messages and photos are deleted too. This cannot be undone." danger onClose={() => setDel(false)} onConfirm={() => remove.mutate()} />
    </div>
  )
}

// ── The resident's own complaints ────────────────────
const EMPTY = { title: '', description: '', category: 'MAINTENANCE' }

export function TenantComplaintsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['complaints'], queryFn: () => complaintApi.list() })
  const [form, setForm] = useState(EMPTY)
  const [photo, setPhoto] = useState(null)
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const create = useMutation({
    mutationFn: async () => {
      const made = await complaintApi.create(form)
      // The complaint stays saved if its photo fails.
      if (photo) await complaintApi.addPhoto(made._id, await compressImage(photo), '').catch((e) => toast.error(`The complaint is sent, but the photo was not added: ${e.message}`))
      return made
    },
    onSuccess: (made) => { toast.success('Complaint sent.'); qc.invalidateQueries({ queryKey: ['complaints'] }); navigate(`/tenant/complaints/${made._id}`) },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div>
      <PageHeader title="Complaints" />
      <Card className="mb-6 p-5 sm:p-6">
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <Field label="Title" htmlFor="t-title"><Input id="t-title" maxLength={150} placeholder="Fan not working" value={form.title} onChange={set('title')} /></Field>
          <Field label="What is wrong?" htmlFor="t-text"><Textarea id="t-text" className="min-h-20" maxLength={2000} value={form.description} onChange={set('description')} /></Field>
          <Field label="Category" htmlFor="t-cat"><Select id="t-cat" value={form.category} onChange={set('category')}>{COMPLAINT_CATS.map((c) => <option key={c} value={c}>{wordOf(c)}</option>)}</Select></Field>
          <div className="flex flex-wrap items-center gap-2">
            <PhotoSource title="Photo of the problem" onPhoto={setPhoto} />
            {photo ? <span className="flex min-w-0 items-center gap-2 text-sm text-ink-800"><span className="max-w-48 truncate">{photo.name}</span><Button size="sm" variant="ghost" onClick={() => setPhoto(null)}>Remove</Button></span> : null}
          </div>
          <Button type="submit" loading={create.isPending} disabled={form.title.trim().length < 3 || form.description.trim().length < 5}>Send complaint</Button>
        </form>
      </Card>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={asArray(query.data)}
        rowTo={(c) => `/tenant/complaints/${c._id}`}
        emptyTitle="No complaints"
        columns={[
          { key: 'title', header: 'Title' },
          { key: 'status', header: 'Status', render: (c) => <span className="flex flex-wrap justify-end gap-1 md:justify-start"><StatusBadge status={c.status} />{c.status === 'RESOLVED' ? <span className="text-sm font-medium text-brand">Is it fixed?</span> : null}</span> },
          { key: 'createdAt', header: 'Sent', phone: 'fact', render: (c) => formatDate(c.createdAt) },
        ]}
      />
    </div>
  )
}

export function TenantComplaintPage() {
  const { complaintId } = useParams()
  const query = useQuery({ queryKey: ['complaint', complaintId], queryFn: () => complaintApi.get(complaintId), refetchInterval: 60000 })
  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (!query.data) return <p className="text-sm text-danger">{query.error?.message}</p>
  return (
    <div className="max-w-2xl">
      <PageHeader title={query.data.title} breadcrumb={<Link to="/tenant/complaints" className="hover:text-brand">All complaints</Link>} />
      <ComplaintThread complaint={query.data} resident />
    </div>
  )
}
