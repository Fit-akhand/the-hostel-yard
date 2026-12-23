import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QrCode } from 'lucide-react'
import { depositApi, paymentApi, rentApi } from '../../services/apis'
import { Button, Field, Input, Select, Textarea } from '../ui'
import { Modal } from '../modals/Modal'
import { useIsManagement } from '../agreements/ExtensionRequests'
import { UpiQr } from './PaymentSummary'
import { UpiPhoto } from './UpiPhoto'
import { attachPaymentPhoto, PhotoPicker } from './PaymentPhoto'
import { SecurityBox } from './SecurityBox'
import { PaymentRow, useRefreshMoney } from './PaymentRows'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { asArray } from '../../utils/collections'

const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

// Take money for one month: amount, how, QR code, photo, save.
function Take({ due, balance, waiting, others = [] }) {
  const refresh = useRefreshMoney()
  const suggested = balance - waiting > 0 ? balance - waiting : balance
  const [form, setForm] = useState({ amount: String(suggested), method: 'CASH', reference: '', date: todayIndia() })
  // The month this payment is for. It starts as the month that was tapped and can be any other unpaid month.
  const [dueId, setDueId] = useState(due.rentDueId)
  const picked = others.find((b) => b._id === dueId)
  const target = picked ? { rentDueId: picked._id, billingMonth: picked.billingMonth, balance: picked.amount - picked.paidAmount } : { rentDueId: due.rentDueId, billingMonth: due.billingMonth, balance }
  const chooseMonth = (e) => {
    const next = others.find((b) => b._id === e.target.value)
    setDueId(e.target.value)
    setForm((f) => ({ ...f, amount: String(next ? next.amount - next.paidAmount : suggested) }))
  }
  // More than this month: the rest goes against the oldest unpaid months, one payment and receipt for each.
  const owedTotal = others.reduce((t, b) => t + (b.amount - b.paidAmount), 0) || balance
  const amountNumber = Number(form.amount) || 0
  const many = amountNumber > target.balance
  const spread = (() => {
    let left = amountNumber
    return others.map((b) => { const take = Math.min(left, b.amount - b.paidAmount); left -= Math.max(take, 0); return { b, take } }).filter((x) => x.take > 0)
  })()
  const [verify, setVerify] = useState(due.canVerify)
  const [photo, setPhoto] = useState(null)
  const [showQr, setShowQr] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: async () => {
      if (many) {
        const made = await paymentApi.collectMany({ tenantId: due.tenantId, amount: amountNumber, method: form.method, ...(form.method === 'UPI' ? { transactionReference: form.reference.trim() } : {}), paymentDate: form.date, verify })
        for (const p of asArray(made.payments)) await attachPaymentPhoto(p._id, photo)
        return verify
      }
      const payment = await paymentApi.create({ rentDueId: target.rentDueId, amount: Number(form.amount), method: form.method, ...(form.method === 'UPI' ? { transactionReference: form.reference.trim() } : {}), paymentDate: form.date })
      await attachPaymentPhoto(payment._id, photo)
      if (!verify) return false
      // The payment is saved even if verifying it fails; say which happened.
      await paymentApi.verify(payment._id).catch((e) => { throw new Error(`Payment saved but not verified: ${e.message}`) })
      return true
    },
    onSuccess: (verified) => {
      toast.success(verified ? `${formatINR(Number(form.amount))} received from ${due.name}. Receipt is ready.` : 'Payment saved. It still has to be verified.')
      setPhoto(null)
      setShowQr(false)
      refresh()
    },
    onError: (e) => { fail(e); refresh() },
  })
  const qr = showQr || form.method === 'UPI'

  return (
    <form className="grid grid-cols-1 gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <h3 className="font-semibold text-ink-950">Collect rent</h3>
      {waiting ? <p className="rounded-xl border border-warning/50 p-3 text-sm text-warning" role="alert">{formatINR(waiting)} for this month is already recorded and waiting to be verified. Check that before taking money again.</p> : null}
      {others.length > 1 ? (
        <Field label="This payment is for which month's rent?" required>
          <Select value={dueId} onChange={chooseMonth}>
            {others.map((b) => <option key={b._id} value={b._id}>{monthLabel(b.billingMonth)} · {formatINR(b.amount - b.paidAmount)} pending</option>)}
          </Select>
        </Field>
      ) : null}
      <div className="grid grid-cols-2 items-end gap-3">
        <Field label="Amount received (₹)" required><Input type="number" inputMode="numeric" min="1" step="any" max={owedTotal} value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="How" required><Select value={form.method} onChange={set('method')}><option value="CASH">Cash</option><option value="UPI">UPI</option></Select></Field>
        {form.method === 'UPI' ? <div className="col-span-2 sm:col-span-1"><Field label="UPI reference (UTR)" required><Input value={form.reference} onChange={set('reference')} required minLength={6} maxLength={100} autoComplete="off" /></Field></div> : null}
        <div className="col-span-2 sm:col-span-1"><Field label="Received on" required><Input type="date" max={todayIndia()} value={form.date} onChange={set('date')} required /></Field></div>
      </div>
      {many ? (
        <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-800">
          This is more than {monthLabel(target.billingMonth)}, so it is shared over the oldest unpaid months:{' '}
          {spread.map((x) => `${monthLabel(x.b.billingMonth)} ${formatINR(x.take)}`).join(', ')}.
          {form.method === 'UPI' ? ' Every month keeps the same UTR, so the bank statement matches the total.' : ''}
        </p>
      ) : null}
      {form.method !== 'UPI' ? <div><Button type="button" size="sm" variant="secondary" onClick={() => setShowQr((v) => !v)}><QrCode size={15} /> {showQr ? 'Hide QR code' : 'Show QR code'}</Button></div> : null}
      {qr && due.propertyId ? <UpiQr propertyId={due.propertyId} note={`Rent ${target.billingMonth} ${due.name}`} options={[{ label: `${due.name} · ${monthLabel(target.billingMonth)}`, amount: Number(form.amount) || 0 }]} /> : null}
      <PhotoPicker file={photo} onChange={setPhoto} />
      {form.method === 'UPI' ? <UpiPhoto expected={balance} onFile={setPhoto} onRead={(r) => setForm((f) => ({ ...f, amount: r.amount ? String(r.amount) : f.amount, reference: r.utr || f.reference }))} /> : null}
      {due.canVerify ? (
        <label className="flex min-h-10 items-center gap-2.5 text-sm text-ink-800"><input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--color-brand)]" checked={verify} onChange={(e) => setVerify(e.target.checked)} />{form.method === 'UPI' ? 'I have seen this money in the bank. Verify it now.' : 'I have the cash. Verify it now.'}</label>
      ) : <p className="text-sm text-ink-600">The owner or a manager will verify this payment.</p>}
      <div className="flex justify-end"><Button type="submit" size="lg" className="w-full sm:w-auto" loading={save.isPending}>Save payment</Button></div>
    </form>
  )
}

// Discount or adjustment on this month (with a note), and security used for rent (owner or manager).
function DueTools({ due, balance }) {
  const refresh = useRefreshMoney()
  const qc = useQueryClient()
  const management = useIsManagement()
  const [mode, setMode] = useState(null)
  const [form, setForm] = useState({ kind: 'DISCOUNT', amount: '', note: '' })
  // Only a resident who has security in hand can pay rent from it.
  const deposit = useQuery({ queryKey: ['deposit', due.tenantId], queryFn: () => depositApi.forTenant(due.tenantId).catch(() => null), enabled: management && Boolean(due.tenantId), staleTime: 30000 })
  const held = deposit.data?.status === 'HELD' ? Math.max(0, (deposit.data.amount || 0) - (deposit.data.adjusted || 0)) : 0
  const save = useMutation({
    mutationFn: () => (mode === 'SECURITY'
      ? paymentApi.fromSecurity(due.rentDueId, { amount: Number(form.amount), note: form.note.trim() })
      : paymentApi.adjustDue(due.rentDueId, { kind: form.kind, amount: form.kind === 'ADJUSTMENT' && form.sign === 'LESS' ? -Number(form.amount) : Number(form.amount), note: form.note.trim() })),
    onSuccess: () => { toast.success('Saved.'); qc.invalidateQueries({ queryKey: ['deposit', due.tenantId] }); setMode(null); setForm({ kind: 'DISCOUNT', amount: '', note: '' }); refresh() },
    onError: fail,
  })
  const ready = Number(form.amount) > 0 && form.note.trim().length >= 3
  const title = mode === 'SECURITY' ? 'Use the security for this rent' : form.kind === 'DISCOUNT' ? 'Give a discount' : 'Adjust this month\'s rent'
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="secondary" onClick={() => { setForm({ kind: 'DISCOUNT', amount: '', note: '' }); setMode('ADJUST') }}>Adjustment / discount</Button>
      {management && held > 0 ? <Button type="button" size="sm" variant="secondary" onClick={() => { setForm({ kind: 'DISCOUNT', amount: String(Math.min(balance, held)), note: '' }); setMode('SECURITY') }}>Adjust from security</Button> : null}
      <Modal open={Boolean(mode)} title={title} onClose={() => setMode(null)} footer={<><Button variant="secondary" onClick={() => setMode(null)}>Cancel</Button><Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>Save</Button></>}>
        <div className="grid gap-4">
          <p className="text-sm text-ink-600">{due.name} · {monthLabel(due.billingMonth)} · {formatINR(balance)} pending{mode === 'SECURITY' ? ` · ${formatINR(held)} security in hand` : ''}</p>
          {mode === 'ADJUST' ? (
            <Field label="What is it?" required>
              <Select value={form.kind === 'DISCOUNT' ? 'DISCOUNT' : form.sign === 'LESS' ? 'LESS' : 'MORE'} onChange={(e) => setForm({ ...form, kind: e.target.value === 'DISCOUNT' ? 'DISCOUNT' : 'ADJUSTMENT', sign: e.target.value === 'LESS' ? 'LESS' : 'MORE' })}>
                <option value="DISCOUNT">Discount (takes money off)</option>
                <option value="LESS">Adjustment: reduce the rent</option>
                <option value="MORE">Adjustment: add to the rent</option>
              </Select>
            </Field>
          ) : null}
          <Field label="Amount (₹)" required><Input type="number" inputMode="numeric" min="1" step="any" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Note: why?" required hint="Everyone with access can see this note."><Textarea rows={3} maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  )
}

// Everything about one month's rent, shown under the name that was tapped.
export function PayPanel({ due }) {
  const payments = useQuery({ queryKey: ['payments', { rentDueId: due.rentDueId }], queryFn: () => paymentApi.list({ rentDueId: due.rentDueId }), refetchOnMount: 'always' })
  const list = asArray(payments.data)
  const waiting = list.filter((p) => p.status === 'PENDING').reduce((sum, p) => sum + p.amount, 0)
  const balance = Math.max(0, due.amount - due.paidAmount)
  // The resident's other unpaid months, so a payment can be put against the right one.
  const bills = useQuery({ queryKey: ['rent-dues', { tenantId: due.tenantId }], queryFn: () => rentApi.dues({ tenantId: due.tenantId }), enabled: Boolean(due.tenantId) && due.canCollect })
  const unpaid = asArray(bills.data).filter((b) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(b.status) && b.amount - b.paidAmount > 0).sort((a, b) => a.billingMonth.localeCompare(b.billingMonth))

  // Taking the money comes first. Payments already entered come above it only when one is waiting to be checked.
  const entered = list.length ? (
    <div>
      <h3 className="font-semibold text-ink-950">Payments entered</h3>
      <ul className="divide-y divide-line">{list.map((p) => <PaymentRow key={p._id} payment={p} canAddPhoto={due.canCollect} />)}</ul>
    </div>
  ) : null

  return (
    <div className="grid grid-cols-1 gap-4">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[['Rent', due.amount, 'text-ink-950'], ['Paid', due.paidAmount, 'text-success'], [due.security ? 'Rent pending' : 'Pending', balance, balance ? 'text-danger' : 'text-success']].map(([label, value, tone]) => (
          <div key={label} className="rounded-xl bg-ink-50 p-2.5"><dt className="text-xs text-ink-500">{label}</dt><dd className={`text-lg font-bold ${tone}`}>{formatINR(value)}</dd></div>
        ))}
      </dl>
      <p className="text-sm text-ink-600">
        {[due.property, due.place].filter(Boolean).join(' · ')}{due.phone ? <> · <a href={`tel:${due.phone}`} className="underline">{due.phone}</a></> : null} · {monthLabel(due.billingMonth)}{due.dueDate ? `, due ${formatDate(due.dueDate)}` : ''}
      </p>
      {payments.isError ? <p className="text-sm text-danger" role="alert">{payments.error.message}</p> : null}
      {waiting ? entered : null}
      {balance && due.canCollect ? (payments.data ? <Take key={`${due.paidAmount}-${waiting}-${unpaid.length}`} due={due} balance={balance} waiting={waiting} others={unpaid} /> : <p className="text-sm text-ink-600">Loading…</p>) : null}
      {!balance ? <p className="rounded-xl bg-success-bg p-3 text-sm font-semibold text-success">This month is fully paid.</p> : null}
      {due.security ? <SecurityBox key={due.security} due={due} /> : null}
      {waiting ? null : entered}
      {balance && due.canCollect ? <DueTools due={due} balance={balance} /> : null}
    </div>
  )
}
