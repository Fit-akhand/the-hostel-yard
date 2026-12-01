import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon, Pencil, Trash2, Upload } from 'lucide-react'
import { paymentApi } from '../../services/apis'
import { Badge, Button, Field, Input, Select } from '../ui'
import { PrivateFileLink } from '../docs/PrivateFile'
import { attachPaymentPhoto } from './PaymentPhoto'
import { useAuthStore } from '../../store/authStore'
import { ROLES } from '../../config/permissions'
import { toast } from '../../store/toastStore'
import { formatDate, formatDateTime, formatINR, toInputDate } from '../../utils/format'
import { todayIndia } from '../../utils/dates'

export const useRefreshMoney = () => {
  const qc = useQueryClient()
  return () => ['collectable', 'rent-dues', 'payments', 'payment', 'dashboard', 'tenants', 'report'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
}
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
const TONE = { VERIFIED: 'success', PENDING: 'warning', REJECTED: 'danger' }
const WORD = { VERIFIED: 'Received', PENDING: 'To verify', REJECTED: 'Removed' }
const METHOD = { CASH: 'Cash', UPI: 'UPI', ONLINE: 'Online', BANK_TRANSFER: 'Bank transfer', ADVANCE: 'From advance' }
// These have their own record (online payment, advance, deposit), so they are not edited here.
const editable = (p) => !['ONLINE', 'ADVANCE'].includes(p.method) && p.notes !== 'Adjusted from security deposit'

function EditForm({ payment, onClose }) {
  const refresh = useRefreshMoney()
  const [form, setForm] = useState({ amount: String(payment.amount), method: payment.method, reference: payment.transactionReference || '', date: toInputDate(payment.paymentDate), reason: '' })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => paymentApi.correct(payment._id, { amount: Number(form.amount), method: form.method, transactionReference: form.method === 'CASH' ? null : form.reference.trim(), paymentDate: form.date, reason: form.reason.trim() }),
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

// One recorded payment: its photo, and for the owner, putting a wrong entry right.
export function PaymentRow({ payment, canAddPhoto }) {
  const user = useAuthStore((s) => s.user)
  const refresh = useRefreshMoney()
  const owner = [ROLES.BUSINESS_OWNER, ROLES.LANDLORD].includes(user?.role)
  const [open, setOpen] = useState(null)
  const input = useRef(null)
  const live = payment.status !== 'REJECTED'
  const photo = useMutation({ mutationFn: (file) => attachPaymentPhoto(payment._id, file), onSuccess: (done) => { if (done) { toast.success('Photo attached.'); refresh() } } })

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-ink-950">{formatINR(payment.amount)} <span className="text-sm font-normal text-ink-600">· {METHOD[payment.method] || payment.method} · {formatDate(payment.paymentDate)}</span></p>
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
