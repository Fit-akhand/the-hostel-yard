import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { advanceApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, Select } from '../ui'
import { Modal } from '../modals/Modal'
import { useAuthStore } from '../../store/authStore'
import { can, isOwnerRole } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { toast } from '../../store/toastStore'
import { monthLabel, todayIndia } from '../../utils/dates'
import { formatDate, formatINR, nameOf } from '../../utils/format'
import { printArea } from '../../utils/print'
import { AdvanceFormModal } from './AdvanceForm'

const METHODS = { CASH: 'Cash', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', OTHER: 'Other' }
const months = (applications) => applications.map((a) => `${monthLabel(a.billingMonth)} ${formatINR(a.amount)}`).join(', ')

// One form for taking money in advance and for giving money back.
function MoneyModal({ title, button, max, withDate, onClose, onSave }) {
  const [form, setForm] = useState({ amount: max ? String(max) : '', method: 'CASH', reference: '', note: '', receivedOn: todayIndia() })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => {
      const { receivedOn, ...rest } = form
      return onSave({ ...rest, amount: Number(form.amount), ...(withDate ? { receivedOn } : {}) })
    },
    onSuccess: () => { toast.success('Saved.'); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  return (
    <Modal open wide title={title} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="advance-money" loading={save.isPending}>{button}</Button></>}>
      <form id="advance-money" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Amount (₹)" required><Input type="number" inputMode="numeric" min="1" step="1" max={max || undefined} value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="How" required><Select value={form.method} onChange={set('method')}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {withDate ? <Field label="Received on" required><Input type="date" max={todayIndia()} value={form.receivedOn} onChange={set('receivedOn')} required /></Field> : null}
        <Field label={form.method === 'CASH' ? 'Slip number (optional)' : 'Transaction number'} required={withDate && form.method !== 'CASH'}><Input value={form.reference} onChange={set('reference')} required={withDate && form.method !== 'CASH'} maxLength={60} autoComplete="off" /></Field>
        <div className="sm:col-span-2"><Field label="Note"><Input value={form.note} onChange={set('note')} maxLength={300} /></Field></div>
      </form>
    </Modal>
  )
}

function ReceiptModal({ advance, tenant, onClose }) {
  return (
    <Modal open title="Advance receipt" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button onClick={printArea}><Printer size={16} /> Print</Button></>}>
      <div className="print-area grid gap-1 rounded-xl bg-white p-5 text-sm text-slate-900">
        <p className="text-lg font-bold">The Hostel Yard</p>
        <p>Advance rent receipt <strong>{advance.receiptNumber}</strong></p>
        <p>Received from <strong>{tenant.name}</strong>{tenant.property ? `, ${nameOf(tenant.property)}` : ''}</p>
        <p className="text-2xl font-bold">{formatINR(advance.amount)}</p>
        <p>{formatDate(advance.receivedOn)} · {METHODS[advance.method]}{advance.reference ? ` · ${advance.reference}` : ''}</p>
        <p>Taken by {advance.takenByName}</p>
      </div>
    </Modal>
  )
}

// A resident's advance rent: balance, receipts, months paid from it, and money given back.
export function AdvanceCard({ tenant }) {
  const user = useAuthStore((s) => s.user)
  const owner = isOwnerRole(user?.role)
  const allowed = owner || (user?.role === ROLES.PROPERTY_MANAGER && can(user, PERMISSIONS.VERIFY_PAYMENTS))
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['advance', tenant._id], queryFn: () => advanceApi.forTenant(tenant._id), enabled: allowed, retry: false })
  const [open, setOpen] = useState(null)
  const saved = (data) => {
    qc.setQueryData(['advance', tenant._id], data)
    ;['rent-dues', 'payments', 'tenant', 'dashboard', 'report'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
  }
  const cancel = useMutation({
    mutationFn: ({ id, reason }) => advanceApi.cancel(id, reason),
    onSuccess: (data) => { toast.success('Advance deleted.'); saved(data) },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  if (!allowed || query.isError) return null
  const data = query.data

  return (
    <Card className="grid gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-ink-950">Advance rent</h2>
          <p className="text-sm text-ink-600">Balance <strong className="text-ink-950">{formatINR(data?.balance || 0)}</strong>{data?.months.length ? ` · paid ${data.months.map(monthLabel).join(', ')}` : ''}</p>
        </div>
        {tenant.status !== 'LEFT' ? <Button size="sm" onClick={() => setOpen({ type: 'new' })}>Record advance</Button> : null}
      </div>
      {data?.advances.length ? (
        <ul className="divide-y divide-line text-sm">
          {data.advances.map((a) => (
            <li key={a._id} className="grid gap-1 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-ink-950">{formatINR(a.amount)} <span className="font-normal text-ink-600">· {formatDate(a.receivedOn)} · {METHODS[a.method]}{a.reference ? ` · ${a.reference}` : ''}{a.forMonth ? ` · for ${monthLabel(a.forMonth)}` : ''}</span></p>
                {a.status === 'CANCELLED' ? <Badge tone="danger">Cancelled</Badge> : <Badge tone={a.balance ? 'success' : 'neutral'}>{a.balance ? `${formatINR(a.balance)} left` : 'Fully used'}</Badge>}
              </div>
              <p className="text-xs text-ink-500">Receipt {a.receiptNumber} · taken by {a.takenByName}{a.note ? ` · ${a.note}` : ''}</p>
              {a.applications.length ? <p className="text-xs text-ink-700">Used for {months(a.applications)}</p> : null}
              {a.refunds.map((r, i) => <p key={`${r.at}-${i}`} className="text-xs text-ink-700">Gave back {formatINR(r.amount)} on {formatDate(r.at)} ({METHODS[r.method]}) by {r.byName}</p>)}
              {a.status === 'CANCELLED' ? <p className="text-xs text-danger">Cancelled by {a.cancelledByName}: {a.cancelReason}</p> : null}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => setOpen({ type: 'receipt', advance: a })}>Receipt</Button>
                {a.status === 'ACTIVE' ? <Button size="sm" variant="ghost" onClick={() => setOpen({ type: 'edit', advance: a })}>Edit</Button> : null}
                {a.balance ? <Button size="sm" variant="ghost" onClick={() => setOpen({ type: 'refund', advance: a })}>Give money back</Button> : null}
                {a.status === 'ACTIVE' && !a.refunded ? (
                  <Button size="sm" variant="ghost" className="text-danger" onClick={() => { const reason = window.prompt(`Delete this ${formatINR(a.amount)} advance${a.used ? '? The rent it paid becomes unpaid again' : ''}. Why is this entry wrong?`); if (reason?.trim()) cancel.mutate({ id: a._id, reason: reason.trim() }) }}>Delete</Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-ink-600">No advance recorded. Money taken early pays unpaid rent first, then each new month.</p>}
      {open?.type === 'new' ? <AdvanceFormModal tenant={tenant} onClose={() => setOpen(null)} /> : null}
      {open?.type === 'edit' ? <AdvanceFormModal tenant={tenant} advance={open.advance} onClose={() => setOpen(null)} /> : null}
      {open?.type === 'refund' ? <MoneyModal title="Give money back" button="Record it" max={open.advance.balance} onClose={() => setOpen(null)} onSave={async (body) => saved(await advanceApi.refund(open.advance._id, body))} /> : null}
      {open?.type === 'receipt' ? <ReceiptModal advance={open.advance} tenant={tenant} onClose={() => setOpen(null)} /> : null}
    </Card>
  )
}

// What the resident sees.
export function MyAdvance() {
  const query = useQuery({ queryKey: ['my-advance'], queryFn: advanceApi.mine, retry: false })
  const data = query.data
  if (!data?.advances.length) return null
  return (
    <Card className="mb-4 grid gap-2 p-5">
      <h2 className="font-display text-xl text-ink-950">Advance rent</h2>
      <p className="text-sm text-ink-700">Balance <strong className="text-ink-950">{formatINR(data.balance)}</strong>{data.months.length ? ` · months paid: ${data.months.map(monthLabel).join(', ')}` : ''}</p>
      <ul className="divide-y divide-line text-sm">
        {data.advances.map((a) => (
          <li key={a._id} className="py-2">
            <p className="text-ink-950">{formatINR(a.amount)} on {formatDate(a.receivedOn)} · receipt {a.receiptNumber}</p>
            {a.applications.length ? <p className="text-xs text-ink-600">Used for {months(a.applications)}</p> : null}
            {a.refunds.map((r, i) => <p key={`${r.at}-${i}`} className="text-xs text-ink-600">{formatINR(r.amount)} given back on {formatDate(r.at)}</p>)}
          </li>
        ))}
      </ul>
    </Card>
  )
}
