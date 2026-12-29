import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  allocationApi,
  expenseApi,
  paymentApi,
  propertyApi,
  rentApi,
  tenantApi,
} from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, StatCard, StatusBadge, TableSkeleton, Tabs, Textarea } from '../../components/ui'
import { monthLabel, todayIndia } from '../../utils/dates'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { UpiPhoto } from '../../components/money/UpiPhoto'
import { DueList, securityRow } from '../../components/money/DueList'
import { RemindModal } from '../../components/money/RemindModal'
import { PaidByField, usePayers } from '../../components/money/PaidByField'
import { MonthField } from '../../components/money/MonthField'
import { EmployeeField, useEmployees } from '../../components/money/EmployeeField'
import { PaymentRow } from '../../components/money/PaymentRows'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR, nameOf, toInputDate } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { usePagedList, useSettled } from '../../hooks/usePagedList'
import { useInProperty, usePropertyStore } from '../../store/propertyStore'
import { attachBill, attachPaymentPhoto, PhotoAttach, PhotoPicker } from '../../components/money/PaymentPhoto'
import { PrivateFileLink } from '../../components/docs/PrivateFile'
import { ExpenseSummary } from './ExpenseSummary'
import { ExpenseBreakdown, OpenTotal } from '../../components/money/ExpenseBreakdown'
import { ChevronDown, MoreHorizontal, Plus } from 'lucide-react'
import { EXPENSE_CATEGORIES, EXPENSE_METHODS, isOnlineMethod, expenseWords as words } from '../../utils/expenses'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'

export function RentPage() {
  const user = useAuthStore((s) => s.user)
  const [status, setStatus] = useState('')
  const plans = useQuery({ queryKey: ['rent-plans'], queryFn: () => rentApi.plans() })
  const qc = useQueryClient()
  const currentPropertyId = usePropertyStore((s) => s.currentPropertyId)
  const inProperty = (row) =>
    !currentPropertyId || (row.property?._id || row.property) === currentPropertyId
  const [search, setSearch] = useState('')
  // From the dashboard: "?upto=2026-11" shows the dues till that month, "?month=2026-11" that month only.
  const [urlParams, setUrlParams] = useSearchParams()
  const upto = /^\d{4}-\d{2}$/.test(urlParams.get('upto') || '') ? urlParams.get('upto') : ''
  const [ofMonth, setOfMonth] = useState(/^\d{4}-\d{2}$/.test(urlParams.get('month') || '') ? urlParams.get('month') : '')
  const words = useSettled(search.trim())
  const dues = usePagedList({
    queryKey: ['rent-dues'], rowsKey: 'dues', fetchPage: rentApi.duesPage,
    params: { propertyId: currentPropertyId, search: words, month: ofMonth, status, upto },
  })
  // Unpaid rent month by month, newest first. With ?upto= only the months up to that one count.
  const byMonth = useQuery({
    queryKey: ['rent-dues', 'months', { propertyId: currentPropertyId, upto }],
    queryFn: () => rentApi.dueMonths({ ...(currentPropertyId ? { propertyId: currentPropertyId } : {}), ...(upto ? { upto } : {}) }),
  })
  const months = byMonth.data?.months || []
  const owedMonths = byMonth.data?.owed || []
  const securityOwed = byMonth.data?.security || []
  const securityTotal = securityOwed.reduce((s, r) => s + r.security, 0)
  const [showSecurity, setShowSecurity] = useState(false)
  // The opened bill is read on its own too, so it stays on the screen when a payment moves it out of the chosen filter.
  const [openDue, setOpenDue] = useState(null)
  const opened = useQuery({ queryKey: ['rent-dues', 'one', openDue], queryFn: () => rentApi.due(openDue), enabled: Boolean(openDue) })
  const openedAt = useRef(0)
  const loaded = dues.rows
  const at = loaded.findIndex((d) => d._id === openDue)
  useEffect(() => { if (at >= 0) openedAt.current = at }, [at])
  const kept = openDue && at < 0 && opened.data?._id === openDue && inProperty(opened.data) ? [...loaded.slice(0, openedAt.current), opened.data, ...loaded.slice(openedAt.current)] : loaded
  const rentRows = kept
    .map((d) => ({
      rentDueId: d._id,
      tenantId: d.tenant?._id,
      profilePictureAt: d.tenant?.profilePictureAt,
      name: d.tenant?.name || 'Resident',
      phone: d.tenant?.phone,
      place: d.place,
      property: d.property?.name,
      propertyId: d.property?._id || d.property,
      billingMonth: d.billingMonth,
      amount: d.amount,
      paidAmount: d.paidAmount,
      dueDate: d.dueDate,
      status: d.status,
      security: d.security,
      canCollect: d.status !== 'CANCELLED' && can(user, PERMISSIONS.COLLECT_RENT),
      canVerify: can(user, PERMISSIONS.VERIFY_PAYMENTS),
    }))
  const visiblePlans = asArray(plans.data).filter(inProperty)
  const [genOpen, setGenOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [remindOpen, setRemindOpen] = useState(false)
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [scope, setScope] = useState('property')
  const generate = useMutation({
    mutationFn: () =>
      rentApi.generateMonthly({
        billingMonth: month,
        propertyId: scope === 'property' && currentPropertyId ? currentPropertyId : undefined,
      }),
    onSuccess: (r) => {
      toast.success(
        r.created
          ? `Created ${r.created} rent due(s) for ${r.billingMonth}.` + (r.skipped ? ` ${r.skipped} already existed.` : '')
          : `All dues for ${r.billingMonth} already exist.`
      )
      setGenOpen(false)
      qc.invalidateQueries({ queryKey: ['rent-dues'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div>
      <PageHeader
        title="Rent"
        actions={
          <div className="flex flex-wrap gap-2">
            {can(user, PERMISSIONS.COLLECT_RENT) ? <Button variant="secondary" onClick={() => setRemindOpen(true)}>Send reminders</Button> : null}
            {can(user, PERMISSIONS.ADD_DUES) ? (
              <>
                {/* The monthly jobs wait behind one button on a phone. */}
                <Button variant="secondary" className="sm:hidden" onClick={() => setMoreOpen(true)} aria-label="More rent actions"><MoreHorizontal size={18} /></Button>
                <Button variant="secondary" className="max-sm:hidden" onClick={() => setGenOpen(true)}>Generate monthly dues</Button>
                <Link to="/rent/plans/new" className="max-sm:hidden"><Button>New rent plan</Button></Link>
              </>
            ) : null}
          </div>
        }
      />
      <Modal open={moreOpen} title="Rent" onClose={() => setMoreOpen(false)}>
        <div className="grid gap-2.5">
          <Button size="lg" variant="secondary" onClick={() => { setMoreOpen(false); setGenOpen(true) }}>Generate monthly dues</Button>
          <Link to="/rent/plans/new" onClick={() => setMoreOpen(false)}><Button size="lg" variant="secondary" className="w-full">New rent plan</Button></Link>
        </div>
      </Modal>
      {remindOpen ? <RemindModal propertyId={currentPropertyId} onClose={() => setRemindOpen(false)} /> : null}
      <Modal open={genOpen} onClose={() => setGenOpen(false)} title="Generate monthly dues">
        <div className="grid gap-4">
          <p className="text-sm text-ink-600">
            Creates one rent due from every active rent plan for the chosen month. Plans that already have a due for that month are skipped.
          </p>
          <Field label="Billing month" required>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </Field>
          {currentPropertyId ? (
            <Field label="For">
              <Select value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="property">Selected property only</option>
                <option value="all">All properties</option>
              </Select>
            </Field>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setGenOpen(false)}>Cancel</Button>
            <Button loading={generate.isPending} disabled={!month} onClick={() => generate.mutate()}>Generate dues</Button>
          </div>
        </div>
      </Modal>
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-[1fr_12rem_12rem] sm:gap-3">
        <Input type="search" className="col-span-2 sm:col-span-1" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone or room…" aria-label="Search rent by name, phone or room" />
        <Select value={ofMonth} aria-label="Month" onChange={(e) => setOfMonth(e.target.value)}>
          <option value="">All months</option>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </Select>
        <Select value={status} aria-label="Status" onChange={(e) => setStatus(e.target.value)}>
          <option value="">All dues</option>
          {['PENDING', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED'].map((s) => <option key={s}>{s}</option>)}
        </Select>
      </div>
      {owedMonths.length || securityOwed.length ? (
        <Card className="mb-4 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-ink-950">{upto ? `Dues till ${monthLabel(upto)}` : 'Dues month by month'}</h2>
            <p className="font-display text-xl font-semibold text-danger">{formatINR(owedMonths.reduce((s, m) => s + m.amount, 0) + securityTotal)}</p>
          </div>
          <ul className="mt-2 divide-y divide-line text-sm">
            {owedMonths.map((m) => (
              <li key={m.billingMonth}>
                <button type="button" onClick={() => setOfMonth(ofMonth === m.billingMonth ? '' : m.billingMonth)} aria-pressed={ofMonth === m.billingMonth} className={`flex w-full items-center justify-between gap-3 py-2 text-left hover:text-brand ${ofMonth === m.billingMonth ? 'font-semibold text-brand' : ''}`}>
                  <span>{monthLabel(m.billingMonth)} <span className="text-xs text-ink-500">· {m.residents} resident{m.residents === 1 ? '' : 's'}</span></span>
                  <span className="font-semibold">{formatINR(m.amount)}</span>
                </button>
              </li>
            ))}
            {securityOwed.length ? (
              <li>
                <button type="button" onClick={() => setShowSecurity((v) => !v)} aria-expanded={showSecurity} className="flex w-full items-center justify-between gap-3 py-2 text-left hover:text-brand">
                  <span>Security still to come <span className="text-xs text-ink-500">· {securityOwed.length} resident{securityOwed.length === 1 ? '' : 's'}</span></span>
                  <span className="flex items-center gap-1 font-semibold">{formatINR(securityTotal)}<ChevronDown size={16} aria-hidden="true" className={`text-ink-500 transition-transform ${showSecurity ? 'rotate-180' : ''}`} /></span>
                </button>
                {showSecurity ? <div className="pb-3"><DueList dues={securityOwed.map((s) => securityRow(s, can(user, PERMISSIONS.COLLECT_RENT)))} /></div> : null}
              </li>
            ) : null}
          </ul>
          {upto ? <button type="button" onClick={() => { setUrlParams({}); setOfMonth('') }} className="mt-2 text-sm text-brand hover:underline">Show all months</button> : null}
        </Card>
      ) : null}
      {dues.isLoading ? <TableSkeleton rows={5} /> : null}
      {dues.isError ? <ErrorState message={dues.error.message} onRetry={dues.refetch} /> : null}
      {dues.data && !rentRows.length ? <EmptyState title="No rent dues" description={search || ofMonth || status ? 'Nothing matches. Clear the search or the filters.' : 'Create rent plans for your tenants, then use Generate monthly dues.'} /> : null}
      <DueList dues={rentRows} onOpen={setOpenDue} more={{ left: dues.left, loading: dues.isFetchingNextPage, onMore: dues.fetchNextPage }} />
      {/* Every resident has a plan, so the list opens only when asked for. */}
      <details className="group mt-8">
        <summary className="mb-3 flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-display text-xl text-ink-950 sm:text-2xl [&::-webkit-details-marker]:hidden">Rent plans ({visiblePlans.length})<ChevronDown size={20} aria-hidden="true" className="text-ink-500 transition-transform group-open:rotate-180" /></summary>
      <DataTable
        rows={visiblePlans}
        emptyTitle="No rent plans"
        columns={[
          { key: 'tenant', header: 'Tenant', render: (p) => nameOf(p.tenant) },
          { key: 'monthlyRent', header: 'Monthly rent', phone: 'value', render: (p) => formatINR(p.monthlyRent) },
          { key: 'dueDay', header: 'Due day' },
          { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
        ]}
      />
      </details>
    </div>
  )
}

export function RentPlanCreatePage() {
  const navigate = useNavigate()
  const { propertyId } = useInProperty()
  const tenants = useQuery({ queryKey: ['tenants', { status: 'ACTIVE', propertyId }], queryFn: () => tenantApi.list({ status: 'ACTIVE', ...(propertyId ? { propertyId } : {}) }) })
  const allocations = useQuery({ queryKey: ['allocations'], queryFn: () => allocationApi.list() })
  const [params] = useSearchParams()
  const [form, setForm] = useState({
    tenantId: params.get('tenantId') || '',
    allocationId: params.get('allocationId') || '',
    monthlyRent: '',
    dueDay: 5,
    startDate: toInputDate(new Date()),
    notes: '',
  })
  const [error, setError] = useState('')
  const tenantAllocations = asArray(allocations.data).filter(
    (a) => a.status === 'ACTIVE' && (a.tenant?._id || a.tenant) === form.tenantId
  )
  const mutation = useMutation({
    mutationFn: () =>
      rentApi.createPlan({
        ...form,
        monthlyRent: Number(form.monthlyRent),
        dueDay: Number(form.dueDay),
      }),
    onSuccess: () => {
      toast.success('Rent plan created successfully.')
      navigate('/rent')
    },
    onError: (e) => setError(e.message),
  })
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Create rent plan" />
      <Card className="p-6">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); mutation.mutate() }}>
          <Field label="Tenant" required>
            <Select value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value, allocationId: '' })}>
              <option value="">Select</option>
              {asArray(tenants.data).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Active allocation" required>
            <Select value={form.allocationId} onChange={(e) => setForm({ ...form, allocationId: e.target.value })}>
              <option value="">Select</option>
              {tenantAllocations.map((a) => (
                <option key={a._id} value={a._id}>{a.room?.roomNumber} / {a.bed?.bedNumber}</option>
              ))}
            </Select>
          </Field>
          <Field label="Monthly rent (INR)" required>
            <Input type="number" value={form.monthlyRent} onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })} />
          </Field>
          <Field label="Due day (1–28)">
            <Input type="number" min={1} max={28} value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: e.target.value })} />
          </Field>
          <Field label="Start date">
            <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <Button type="submit" loading={mutation.isPending}>Create plan</Button>
        </form>
      </Card>
    </div>
  )
}

export function RentDueDetailPage() {
  const [photo, setPhoto] = useState(null)
  const { rentDueId } = useParams()
  const user = useAuthStore((s) => s.user)
  const dueQuery = useQuery({ queryKey: ['rent-dues', 'one', rentDueId], queryFn: () => rentApi.due(rentDueId), retry: false })
  const due = dueQuery.data
  const plans = useQuery({ queryKey: ['rent-plans'], queryFn: () => rentApi.plans() })
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [planId, setPlanId] = useState('')
  const generate = useMutation({
    mutationFn: () => rentApi.generateDue(planId, { billingMonth: month }),
    onSuccess: () => toast.success('Rent due generated.'),
    onError: (e) => toast.error(e.message),
  })
  const [payOpen, setPayOpen] = useState(false)
  const [pay, setPay] = useState({ amount: '', method: 'CASH', transactionReference: '', paymentDate: toInputDate(new Date()), notes: '' })
  const collect = useMutation({
    mutationFn: async () => {
      const payment = await paymentApi.create({
        rentDueId,
        amount: Number(pay.amount),
        method: pay.method,
        transactionReference: pay.method === 'UPI' ? pay.transactionReference : undefined,
        paymentDate: pay.paymentDate,
        notes: pay.notes || undefined,
      })
      await attachPaymentPhoto(payment._id, photo)
    },
    onSuccess: () => {
      toast.success('Payment recorded successfully.')
      setPhoto(null)
      setPayOpen(false)
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="max-w-xl">
      <PageHeader
        title={due ? `Rent ${due.billingMonth}` : 'Rent due'}
        actions={
          can(user, PERMISSIONS.COLLECT_RENT) ? (
            <Button onClick={() => setPayOpen(true)}>Collect payment</Button>
          ) : null
        }
      />
      {due ? (
        <Card className="grid gap-2 p-6">
          <p>{nameOf(due.tenant)}</p>
          <p className="tabular text-3xl font-display">{formatINR(due.amount)}</p>
          <p>Paid {formatINR(due.paidAmount)}</p>
          {due.credits?.map((c) => <p key={c._id} className="text-sm text-success">{formatINR(c.amount)} off · {c.reason}</p>)}
          <StatusBadge status={due.status} />
          <p>Due {formatDate(due.dueDate)}</p>
        </Card>
      ) : (
        <p className="text-sm text-ink-600">If this due is not in the list, generate it from a rent plan below.</p>
      )}
      {can(user, PERMISSIONS.ADD_DUES) ? (
        <Card className="mt-6 grid gap-3 p-6">
          <h2 className="font-display text-xl">Generate monthly due</h2>
          <Select value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">Select plan</option>
            {asArray(plans.data).map((p) => (
              <option key={p._id} value={p._id}>{nameOf(p.tenant)} · {formatINR(p.monthlyRent)}</option>
            ))}
          </Select>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          <Button onClick={() => generate.mutate()} disabled={!planId} loading={generate.isPending}>Generate</Button>
        </Card>
      ) : null}
      <Modal open={payOpen} title="Collect rent" onClose={() => setPayOpen(false)} footer={
        <>
          <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
          <Button loading={collect.isPending} onClick={() => collect.mutate()}>Record payment</Button>
        </>
      }>
        <div className="grid gap-3">
          <Field label="Amount"><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Method">
            <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
              <option>CASH</option>
              <option>UPI</option>
            </Select>
          </Field>
          <UpiPhoto expected={due ? due.amount - due.paidAmount : 0} onFile={setPhoto} onRead={(r) => { if (r.amount || r.utr) setPay((p) => ({ ...p, method: 'UPI', amount: r.amount ?? p.amount, transactionReference: r.utr ?? p.transactionReference })) }} />
          {pay.method === 'UPI' ? (
            <Field label="UPI reference"><Input value={pay.transactionReference} onChange={(e) => setPay({ ...pay, transactionReference: e.target.value })} /></Field>
          ) : null}
          <Field label="Payment date"><Input type="date" value={pay.paymentDate} onChange={(e) => setPay({ ...pay, paymentDate: e.target.value })} /></Field>
          <PhotoAttach file={photo} onChange={setPhoto} />
        </div>
      </Modal>
    </div>
  )
}

const PAID_BY = { UPI: 'UPI' }

const lastMonths = (count) => {
  const [year, month] = todayIndia().split('-').map(Number)
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, month - 1 - i, 1)).toISOString().slice(0, 7))
}

export function PaymentListPage() {
  const [status, setStatus] = useState('')
  const [method, setMethod] = useState('')
  const [month, setMonth] = useState('')
  const [search, setSearch] = useState('')
  const { propertyId } = useInProperty()
  const query = usePagedList({
    queryKey: ['payments'], rowsKey: 'payments', fetchPage: paymentApi.listPage,
    params: { propertyId, search: useSettled(search.trim()), month, status, method },
  })
  const filtered = Boolean(search || month || status || method)
  return (
    <div>
      <PageHeader title="Payments" />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Input type="search" className="col-span-2 sm:col-span-3" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone or room…" aria-label="Search payments by name, phone or room" />
        <Select className="col-span-2 sm:col-span-1" value={month} aria-label="Month paid" onChange={(e) => setMonth(e.target.value)}>
          <option value="">All months</option>
          {lastMonths(24).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </Select>
        <Select value={status} aria-label="Status" onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['PENDING', 'VERIFIED', 'REJECTED'].map((s) => <option key={s}>{s}</option>)}
        </Select>
        <Select value={method} aria-label="Method" onChange={(e) => setMethod(e.target.value)}>
          <option value="">All methods</option>
          <option>CASH</option>
          <option>UPI</option>
          <option>ONLINE</option>
        </Select>
      </div>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        onRetry={query.refetch}
        rows={query.rows}
        rowTo={(p) => `/payments/${p._id}`}
        emptyTitle="No payments"
        emptyDescription={filtered ? 'Nothing matches. Clear the search or the filters.' : undefined}
        columns={[
          { key: 'amount', header: 'Amount', phone: 'value', render: (p) => <span className="tabular font-medium">{formatINR(p.amount)}</span> },
          { key: 'tenant', header: 'Tenant', phone: 'title', render: (p) => nameOf(p.tenant) },
          { key: 'method', header: 'Method', phone: 'sub', render: (p) => PAID_BY[p.method] || words(p.method) },
          { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          { key: 'paymentDate', header: 'Date', phone: 'sub', render: (p) => formatDate(p.paymentDate) },
        ]}
      />
      {query.total ? (
        <div className="mt-4 grid justify-items-center gap-3">
          <p className="text-sm text-ink-600">Showing {query.rows.length} of {query.total}</p>
          {query.left ? <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>Show more</Button> : null}
        </div>
      ) : null}
    </div>
  )
}

export function PaymentDetailPage() {
  const { paymentId } = useParams()
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const [notes, setNotes] = useState('')
  const query = useQuery({ queryKey: ['payment', paymentId], queryFn: () => paymentApi.get(paymentId) })
  const p = query.data
  const verify = useMutation({
    mutationFn: () => paymentApi.verify(paymentId),
    onSuccess: () => { toast.success('Payment verified.'); qc.invalidateQueries({ queryKey: ['payment', paymentId] }) },
    onError: (e) => toast.error(e.message),
  })
  const reject = useMutation({
    mutationFn: () => paymentApi.reject(paymentId, { notes }),
    onSuccess: () => { toast.success('Payment rejected.'); qc.invalidateQueries({ queryKey: ['payment', paymentId] }) },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="max-w-xl">
      <PageHeader title="Payment" />
      <Card className="grid gap-3 p-6">
        <p className="font-display text-3xl tabular">{formatINR(p?.amount)}</p>
        <StatusBadge status={p?.status} />
        <p>{nameOf(p?.tenant)} · {p?.method}</p>
        <p>{formatDate(p?.paymentDate)}</p>
        <p>Reference {p?.transactionReference || '—'}</p>
        <p>{p?.notes || ''}</p>
        {p ? <ul className="border-t border-line"><PaymentRow payment={p} canAddPhoto={can(user, PERMISSIONS.COLLECT_RENT) || can(user, PERMISSIONS.VERIFY_PAYMENTS)} /></ul> : null}
        {p?.status === 'VERIFIED' ? <Link to={`/receipts/${paymentId}`}><Button variant="secondary">View receipt {p.receiptNumber ? `(${p.receiptNumber})` : ''}</Button></Link> : null}
        {p?.status === 'PENDING' && can(user, PERMISSIONS.VERIFY_PAYMENTS) ? (
          <Button onClick={() => verify.mutate()} loading={verify.isPending}>Verify</Button>
        ) : null}
        {p?.status === 'PENDING' && can(user, PERMISSIONS.REJECT_PAYMENTS) ? (
          <div className="grid gap-2">
            <Textarea placeholder="Rejection notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <Button variant="danger" onClick={() => reject.mutate()} loading={reject.isPending}>Reject</Button>
          </div>
        ) : null}
      </Card>
    </div>
  )
}


// A month of expenses, one block per day with that day's total.
function DailyExpenses({ propertyId, category, paidBy }) {
  const [month, setMonth] = useState(todayIndia().slice(0, 7))
  const [open, setOpen] = useState(null)
  const params = { month, ...(propertyId ? { propertyId } : {}), ...(category ? { category } : {}), ...(paidBy ? { paidBy } : {}) }
  const query = useQuery({ queryKey: ['expense-summary', params], queryFn: () => expenseApi.summary(params), placeholderData: (previous) => previous })
  const data = query.data
  const all = (data?.days || []).flatMap((d) => d.items)

  return (
    <div className="grid gap-4">
      <div className="sm:max-w-xs"><Field label="Month"><Input type="month" value={month} max={todayIndia().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field></div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <StatCard label="Spent today" value={formatINR(data.today.total)} hint={`${data.today.count} ${data.today.count === 1 ? 'entry' : 'entries'} · ${formatDate(data.today.date)}`} />
            <StatCard label={`Spent in ${monthLabel(data.month)}`} value={formatINR(data.total)} hint={data.count ? <OpenTotal className="font-semibold text-brand" onClick={() => setOpen({ title: `Spent in ${monthLabel(data.month)}`, rows: all })}>See breakdown</OpenTotal> : 'No entries'} />
          </div>
          {data.byCategory.length ? (
            <Card className="px-4 py-1">
              <ul className="divide-y divide-line text-sm">
                {data.byCategory.map((c) => <li key={c.category}><OpenTotal onClick={() => setOpen({ title: words(c.category), rows: all.filter((e) => e.category === c.category) })}><span className="flex justify-between gap-3"><span>{words(c.category)}</span><span className="tabular font-semibold">{formatINR(c.total)}</span></span></OpenTotal></li>)}
              </ul>
            </Card>
          ) : null}
          {open ? <ExpenseBreakdown {...open} onClose={() => setOpen(null)} /> : null}
          {data.days.map((day) => (
            <Card key={day.date} className="p-4">
              <div className="flex items-center justify-between gap-3 border-b border-line pb-2">
                <h2 className="font-semibold text-ink-950">{formatDate(day.date)}</h2>
                <p className="font-semibold text-ink-950">{formatINR(day.total)}</p>
              </div>
              <ul className="divide-y divide-line">
                {day.items.map((e) => (
                  <li key={e._id}>
                    <Link to={`/expenses/${e._id}`} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm hover:text-brand">
                      <span className="min-w-0 flex-1 basis-48">{words(e.category)}{e.description ? ` · ${e.description}` : ''}<span className="block text-xs text-ink-500">{e.paidTo ? `To ${e.paidTo} · ` : ''}{nameOf(e.property)} · {words(e.paymentMethod)}{e.paidByName ? <> · paid by <strong className="font-semibold text-ink-700">{e.paidByName}</strong></> : null} · added by {e.recordedBy?.name || '—'}</span></span>
                      <span className="ml-auto shrink-0">{formatINR(e.amount)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
          {!data.days.length ? <EmptyState title="No expenses in this month" /> : null}
        </>
      ) : null}
    </div>
  )
}

export function ExpenseListPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [category, setCategory] = useState('')
  const [view, setView] = useState('DAILY')
  const [paidBy, setPaidBy] = useState('')
  const names = useQuery({ queryKey: ['expense-payer-names'], queryFn: expenseApi.payerNames })
  const query = useQuery({
    enabled: view === 'ALL',
    queryKey: ['expenses', { propertyId, category, paidBy }],
    queryFn: () => expenseApi.list({ ...(propertyId ? { propertyId } : {}), ...(category ? { category } : {}), ...(paidBy ? { paidBy } : {}) }),
  })
  return (
    <div>
      <PageHeader
        title="Expenses"
        actions={can(user, PERMISSIONS.ADD_EXPENSES) ? <Link to="/expenses/new"><Button><Plus size={16} aria-hidden="true" /> Record expense</Button></Link> : null}
      />
      <div className="mb-4"><Tabs value={view} onChange={setView} tabs={[{ id: 'DAILY', label: 'Day by day' }, { id: 'SUMMARY', label: 'Summary' }, { id: 'ALL', label: 'All entries' }]} /></div>
      {view !== 'SUMMARY' ? (
        <div className="mb-4 grid max-w-xl grid-cols-2 gap-2.5">
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{words(c)}</option>)}
          </Select>
          <Select aria-label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            <option value="">Paid by anyone</option>
            {(names.data?.names || []).map((name) => <option key={name} value={name}>{name}</option>)}
            <option value="NONE">Not written</option>
          </Select>
        </div>
      ) : null}
      {view === 'SUMMARY' ? <ExpenseSummary propertyId={propertyId} /> : view === 'DAILY' ? <DailyExpenses propertyId={propertyId} category={category} paidBy={paidBy} /> : <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={query.data || []}
        rowTo={(e) => `/expenses/${e._id}`}
        emptyTitle="No expenses"
        columns={[
          { key: 'amount', header: 'Amount', phone: 'value', render: (e) => formatINR(e.amount) },
          { key: 'category', header: 'Category', phone: 'title', render: (e) => words(e.category) },
          { key: 'paidTo', header: 'Paid to', phone: 'fact', render: (e) => e.paidTo || '—' },
          { key: 'paidBy', header: 'Paid by', phone: 'fact', render: (e) => e.paidByName || 'Not written' },
          { key: 'property', header: 'Property', phone: 'sub', render: (e) => nameOf(e.property) },
          { key: 'addedBy', header: 'Added by', render: (e) => e.recordedBy?.name || '—' },
          { key: 'expenseDate', header: 'Date', phone: 'sub', render: (e) => formatDate(e.expenseDate) },
          { key: 'status', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
        ]}
      />}
    </div>
  )
}

export function ExpenseFormPage() {
  const navigate = useNavigate()
  // Opened from a bank line: its amount, day and transaction number are filled in.
  const given = useLocation().state?.expense
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [form, setForm] = useState({
    propertyId: '',
    category: 'MAINTENANCE',
    otherType: '',
    amount: '',
    paymentMethod: 'UPI',
    expenseDate: toInputDate(new Date()),
    paidBy: '',
    paidTo: '',
    employeeId: '',
    salaryMonth: '',
    reference: '',
    description: '',
    ...given,
  })
  const [bill, setBill] = useState(null)
  const payers = usePayers(form.propertyId)
  const salary = form.category === 'SALARY'
  const employees = useEmployees(form.propertyId, salary)
  const qc = useQueryClient()
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: async () => {
      const saved = await expenseApi.create({ ...form, ...(salary ? { paidTo: null } : { employeeId: null, salaryMonth: null }), reference: isOnlineMethod(form.paymentMethod) ? form.reference : '', paidBy: isOnlineMethod(form.paymentMethod) ? null : form.paidBy, amount: Number(form.amount) })
      await attachBill(saved._id, bill)
      return saved
    },
    onSuccess: (e) => { toast.success('Expense recorded successfully.'); qc.invalidateQueries({ queryKey: ['expense-payer-names'] }); navigate(`/expenses/${e._id}`) },
    onError: (e) => setError(e.message),
  })
  const [step, setStep] = useState(1)
  const formRef = useRef(null)
  const onLast = step === 3
  const propertyName = asArray(properties.data).find((p) => p._id === form.propertyId)?.name
  const row = (label, value) => (
    <div className="flex justify-between gap-6 border-b border-line py-2.5 text-sm"><span className="text-ink-600">{label}</span><span className="text-right font-medium text-ink-950">{value || '—'}</span></div>
  )
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Record expense" />
      <form ref={formRef} className="grid gap-5" onSubmit={(e) => {
        e.preventDefault()
        if (!onLast) { if (formRef.current.reportValidity()) setStep(step + 1); return }
        mutation.mutate()
      }}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-ink-950">{step === 1 ? 'Step 1 of 2: What was it' : step === 2 ? 'Step 2 of 2: How and when' : 'Last check'}</p>
          <div className="flex gap-1.5" aria-hidden="true">{[1, 2].map((n) => <span key={n} className={`h-1.5 w-6 rounded-full ${n <= step ? 'bg-brand' : 'bg-ink-200'}`} />)}</div>
        </div>
        {step === 1 ? (
          <div className="grid gap-4">
            <Field label="Property" required>
              <Select value={form.propertyId} onChange={(e) => setForm({ ...form, propertyId: e.target.value, paidBy: '', employeeId: '' })} required>
                <option value="">Select</option>
                {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Category">
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value, otherType: e.target.value === 'OTHER' ? form.otherType : '' })}>
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{words(c)}</option>)}
              </Select>
            </Field>
            {form.category === 'OTHER' ? (
              <Field label="What type" required>
                <Input value={form.otherType} onChange={(e) => setForm({ ...form, otherType: e.target.value })} maxLength={120} required placeholder="e.g. Bonus, Stationery, Repair" />
              </Field>
            ) : null}
            {salary ? <EmployeeField propertyId={form.propertyId} value={form.employeeId} onChange={(employeeId) => setForm((f) => ({ ...f, employeeId }))} /> : null}
            {salary ? <MonthField label="Salary of which month" day={todayIndia()} back={11} ahead={0} value={form.salaryMonth} onChange={(salaryMonth) => setForm((f) => ({ ...f, salaryMonth }))} hint="Money for a month that has not begun is an advance. Add it under Advances." /> : null}
            <Field label="Amount (₹)" required><Input type="number" inputMode="numeric" min="1" step="any" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required /></Field>
          </div>
        ) : null}
        {step === 2 ? (
          <div className="grid gap-4">
            <Field label="Payment method">
              <Select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                {EXPENSE_METHODS.map((m) => <option key={m} value={m}>{words(m)}</option>)}
              </Select>
            </Field>
            <PaidByField propertyId={form.propertyId} method={form.paymentMethod} value={form.paidBy} onChange={(paidBy) => setForm((f) => ({ ...f, paidBy }))} />
            <Field label="Date"><Input type="date" value={form.expenseDate} max={todayIndia()} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} /></Field>
            {salary ? null : <Field label="Paid to / where" hint="Shop, person or place"><Input value={form.paidTo} onChange={(e) => setForm({ ...form, paidTo: e.target.value })} maxLength={120} /></Field>}
            {isOnlineMethod(form.paymentMethod) ? <Field label="Transaction number (UTR)" htmlFor="expense-utr" hint="From the payment screen. The accountant matches it with the bank."><Input id="expense-utr" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} maxLength={100} autoComplete="off" /></Field> : null}
            <Field label="Description"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
            <PhotoPicker file={bill} onChange={setBill} label="Photo of the bill" title="Bill photo" />
          </div>
        ) : null}
        {onLast ? (
          <div>
            {row('Property', propertyName)}
            {row('Category', form.category === 'OTHER' && form.otherType ? form.otherType : words(form.category))}
            {row('Amount', formatINR(Number(form.amount || 0)))}
            {row('Payment method', words(form.paymentMethod))}
            {row(form.paymentMethod === 'CASH' ? 'Cash spent by' : 'Paid by', isOnlineMethod(form.paymentMethod) ? payers.data?.onlineName : payers.data?.people.find((p) => p.key === form.paidBy)?.name)}
            {row('Date', formatDate(form.expenseDate))}
            {salary ? row('Employee', employees.data?.employees.find((p) => p._id === form.employeeId)?.name) : row('Paid to', form.paidTo)}
            {salary ? row('Salary of', form.salaryMonth && monthLabel(form.salaryMonth)) : null}
            {isOnlineMethod(form.paymentMethod) ? row('Transaction number', form.reference) : null}
            {row('Description', form.description)}
            {row('Bill', bill ? 'Photo will be attached' : 'No bill')}
          </div>
        ) : null}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-1 flex gap-3 bg-paper/95 px-1 py-3 backdrop-blur lg:bottom-0">
          <Button type="button" variant="secondary" size="lg" onClick={() => (step === 1 ? navigate('/expenses') : setStep(step - 1))}>{step === 1 ? 'Cancel' : 'Back'}</Button>
          <Button type="submit" size="lg" className="flex-1" loading={mutation.isPending}>{onLast ? 'Save expense' : 'Next'}</Button>
        </div>
      </form>
    </div>
  )
}

