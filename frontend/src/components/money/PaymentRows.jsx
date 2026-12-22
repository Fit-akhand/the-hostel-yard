import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon, Pencil, Trash2, Upload } from 'lucide-react'
import { advanceApi, paymentApi, rentApi } from '../../services/apis'
import { AdvanceFormModal, useRefreshAfterAdvance } from './AdvanceForm'
import { asArray } from '../../utils/collections'
import { can } from '../../config/authz'
import { Badge, Button, Field, Input, Select } from '../ui'
import { PrivateFileLink } from '../docs/PrivateFile'
import { attachPaymentPhoto } from './PaymentPhoto'
import { useAuthStore } from '../../store/authStore'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { toast } from '../../store/toastStore'
import { formatDate, formatDateTime, formatINR, toInputDate } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'

export const useRefreshMoney = () => {
  const qc = useQueryClient()
  return () => ['collectable', 'rent-dues', 'payments', 'payment', 'dashboard', 'tenants', 'report'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
}
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
const TONE = { VERIFIED: 'success', PENDING: 'warning', REJECTED: 'danger' }
const WORD = { VERIFIED: 'Received', PENDING: 'To verify', REJECTED: 'Removed' }
const METHOD = { CASH: 'Cash', UPI: 'UPI', ONLINE: 'Online', BANK_TRANSFER: 'Bank transfer', ADVANCE: 'From advance' }
// These have their own record (online payment, advance, deposit), so they are not edited here.
const fromSecurity = (p) => Boolean(p.notes?.startsWith('Adjusted from security deposit'))
const editable = (p) => !['ONLINE', 'ADVANCE'].includes(p.method) && !fromSecurity(p)

function EditForm({ payment, onClose }) {
  const refresh = useRefreshMoney()
  const [form, setForm] = useState({ amount: String(payment.amount), method: payment.method, reference: payment.transactionReference || '', date: toInputDate(payment.paymentDate), reason: '', dueId: String(payment.rentDue?._id || payment.rentDue || '') })
  const tenantId = payment.tenant?._id || payment.tenant
  const months = useQuery({ queryKey: ['rent-dues', { tenantId, for: 'payment-month' }], queryFn: () => rentApi.dues({ tenantId, limit: 100 }), enabled: Boolean(tenantId) })
  const bills = asArray(months.data).filter((d) => d.status !== 'CANCELLED').sort((a, b) => String(b.billingMonth).localeCompare(String(a.billingMonth)))
  const current = bills.find((d) => String(d._id) === String(payment.rentDue?._id || payment.rentDue))
  const chosen = bills.find((d) => String(d._id) === form.dueId)
  const movedMonth = Boolean(current && chosen && current._id !== chosen._id)
  const dateMonth = form.date.slice(0, 7)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => paymentApi.correct(payment._id, { amount: Number(form.amount), method: form.method, transactionReference: form.method === 'CASH' ? null : form.reference.trim(), paymentDate: form.date, reason: form.reason.trim(), ...(movedMonth ? { rentDueId: form.dueId } : {}) }),
    onSuccess: () => { toast.success(`Payment changed to ${formatINR(Number(form.amount))}.`); refresh(); onClose() },
    onError: fail,
  })
  return (
    <form className="mt-3 grid gap-3 rounded-xl bg-ink-50 p-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Correct amount (₹)" required><Input type="number" inputMode="numeric" min="1" step="any" value={form.amount} onChange={set('amount')} required autoFocus /></Field>
        <Field label="How" required><Select value={form.method} onChange={set('method')}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank transfer</option></Select></Field>
        {form.method !== 'CASH' ? <Field label={form.method === 'UPI' ? 'UPI reference (UTR)' : 'Transaction number'} required><Input value={form.reference} onChange={set('reference')} required minLength={6} maxLength={100} autoComplete="off" /></Field> : null}
        <Field label="Received on" required><Input type="date" max={todayIndia()} value={form.date} onChange={set('date')} required /></Field>
      </div>
      {bills.length > 1 ? (
        <Field label="Which month's rent is this for?" required>
          <Select value={form.dueId} onChange={set('dueId')}>
            {bills.map((d) => <option key={d._id} value={d._id}>{monthLabel(d.billingMonth)} · rent {formatINR(d.amount)}, paid {formatINR(d.paidAmount)}</option>)}
          </Select>
        </Field>
      ) : null}
      {chosen && dateMonth && dateMonth !== chosen.billingMonth ? (
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">The date is in {monthLabel(dateMonth)} but this is {monthLabel(chosen.billingMonth)} rent. If it was added to the wrong month, choose the right month above.</p>
      ) : null}
      <Field label="Why are you changing it?" required><Input value={form.reason} onChange={set('reason')} required minLength={3} maxLength={200} placeholder="For example: only 4000 was received" /></Field>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" size="sm" loading={save.isPending}>Save change</Button>
      </div>
    </form>
  )
}

function RemoveForm({ payment, onClose }) {
  const refresh = useRefreshMoney()
  const [reason, setReason] = useState('')
  const remove = useMutation({
    mutationFn: () => paymentApi.remove(payment._id, { reason: reason.trim() }),
    onSuccess: () => { toast.success('Payment removed. The rent is due again.'); refresh(); onClose() },
    onError: fail,
  })
  return (
    <form className="mt-3 grid gap-3 rounded-xl border border-danger/40 p-3" onSubmit={(e) => { e.preventDefault(); remove.mutate() }}>
      <p className="text-sm text-ink-700">Remove this only if the {formatINR(payment.amount)} was not received. It stays in the records as removed.</p>
      <Field label="Why?" required><Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={200} placeholder="For example: entered twice" autoFocus /></Field>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" size="sm" variant="danger" loading={remove.isPending}>Remove payment</Button>
      </div>
    </form>
  )
}

// Rent paid from an advance: change or delete the advance itself, and the rent follows.
function AdvanceActions({ payment }) {
  const tenantId = payment.tenant?._id || payment.tenant
  const refreshAdvance = useRefreshAfterAdvance(tenantId)
  const refresh = useRefreshMoney()
  const [editing, setEditing] = useState(false)
  const advances = useQuery({ queryKey: ['advance', tenantId], queryFn: () => advanceApi.forTenant(tenantId), enabled: Boolean(tenantId), retry: false })
  const advance = asArray(advances.data?.advances).find((a) => a.applications?.some((x) => String(x.payment) === String(payment._id)))
  const remove = useMutation({
    mutationFn: (reason) => advanceApi.cancel(advance._id, reason),
    onSuccess: (data) => { toast.success('Advance deleted. The rent it paid is unpaid again.'); refreshAdvance(data); refresh() },
    onError: fail,
  })
  if (!advance) return null
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(true)}><Pencil size={14} /> Edit advance</Button>
      {!advance.refunded ? <Button type="button" size="sm" variant="ghost" className="text-danger" loading={remove.isPending} onClick={() => { const reason = window.prompt(`Delete the whole ${formatINR(advance.amount)} advance? Every month it paid becomes unpaid again. Why is it wrong?`); if (reason?.trim()) remove.mutate(reason.trim()) }}><Trash2 size={14} /> Delete advance</Button> : null}
      {editing ? <AdvanceFormModal tenant={{ _id: tenantId, name: payment.tenant?.name || 'this resident' }} advance={advance} onClose={() => { setEditing(false); refresh() }} /> : null}
    </>
  )
}

// One recorded payment: its photo, and for the owner, putting a wrong entry right.
export function PaymentRow({ payment, canAddPhoto }) {
  const user = useAuthStore((s) => s.user)
  const refresh = useRefreshMoney()
  // The owner, or a manager who verifies payments, may put a recorded payment right.
  const owner = [ROLES.BUSINESS_OWNER, ROLES.LANDLORD].includes(user?.role) || (user?.role === ROLES.PROPERTY_MANAGER && can(user, PERMISSIONS.VERIFY_PAYMENTS))
  const [open, setOpen] = useState(null)
  const input = useRef(null)
  const live = payment.status !== 'REJECTED'
  const photo = useMutation({ mutationFn: (file) => attachPaymentPhoto(payment._id, file), onSuccess: (done) => { if (done) { toast.success('Photo attached.'); refresh() } } })

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-ink-950">{formatINR(payment.amount)} <span className="text-sm font-normal text-ink-600">· {fromSecurity(payment) ? 'From security' : METHOD[payment.method] || payment.method} · {formatDate(payment.paymentDate)}</span></p>
          {payment.transactionReference ? <p className="break-all text-xs text-ink-500">Reference {payment.transactionReference}</p> : null}
        </div>
        <Badge tone={TONE[payment.status]}>{WORD[payment.status] || payment.status}</Badge>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {payment.hasProof ? <PrivateFileLink href={paymentApi.proofUrl(payment._id)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand"><ImageIcon size={15} /> View photo</PrivateFileLink> : null}
        {live && !payment.hasProof && canAddPhoto ? (
          <>
            <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" aria-label="Add a photo to this payment" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) photo.mutate(file) }} />
            <Button type="button" size="sm" variant="ghost" loading={photo.isPending} onClick={() => input.current?.click()}><Upload size={14} /> Add photo</Button>
          </>
        ) : null}
        {owner && live && payment.method === 'ADVANCE' ? <AdvanceActions payment={payment} /> : null}
        {owner && live && editable(payment) ? (
          <>
            <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(open === 'edit' ? null : 'edit')}><Pencil size={14} /> Edit amount</Button>
            <Button type="button" size="sm" variant="ghost" className="text-danger" onClick={() => setOpen(open === 'remove' ? null : 'remove')}><Trash2 size={14} /> Remove</Button>
          </>
        ) : null}
      </div>
      {open === 'edit' ? <EditForm payment={payment} onClose={() => setOpen(null)} /> : null}
      {open === 'remove' ? <RemoveForm payment={payment} onClose={() => setOpen(null)} /> : null}
      {payment.corrections?.map((c) => (
        <p key={c.at} className="mt-1.5 text-xs text-ink-500">
          {c.removed ? 'Removed' : `Changed ${formatINR(c.from.amount)} → ${formatINR(c.to.amount)}`} by {c.byName} on {formatDateTime(c.at)} · {c.reason}
        </p>
      ))}
    </li>
  )
}
