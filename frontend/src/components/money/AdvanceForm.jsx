import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { advanceApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { monthLabel, todayIndia } from '../../utils/dates'
import { toInputDate } from '../../utils/format'

export const ADVANCE_METHODS = { CASH: 'Cash', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', OTHER: 'Other' }

// Three months back to a year ahead, so an advance can be given for any coming month.
const monthChoices = () => {
  const [year, month] = todayIndia().slice(0, 7).split('-').map(Number)
  return Array.from({ length: 16 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - 3 + i, 1))
    return d.toISOString().slice(0, 7)
  })
}

export const useRefreshAfterAdvance = (tenantId) => {
  const qc = useQueryClient()
  return (data) => {
    if (data) qc.setQueryData(['advance', tenantId], data)
    ;['advance', 'rent-dues', 'collectable', 'payments', 'tenant', 'dashboard', 'report'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
  }
}

// Take money in advance, or put an entry right. It says which month the money is for.
export function AdvanceFormModal({ tenant, advance = null, onClose }) {
  const refresh = useRefreshAfterAdvance(tenant._id)
  const used = Boolean(advance && (advance.used > 0 || advance.applications?.length))
  const [form, setForm] = useState({
    amount: advance ? String(advance.amount) : '',
    method: advance?.method || 'CASH',
    receivedOn: advance ? toInputDate(advance.receivedOn) : todayIndia(),
    reference: advance?.reference || '',
    note: advance?.note || '',
    forMonth: advance?.forMonth || todayIndia().slice(0, 7),
  })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => {
      const body = { amount: Number(form.amount), method: form.method, receivedOn: form.receivedOn, reference: form.reference.trim() || undefined, note: form.note.trim() || undefined, forMonth: form.forMonth }
      return advance ? advanceApi.update(advance._id, { ...body, reference: form.reference.trim() || null, note: form.note.trim(), ...(used ? { forMonth: undefined } : {}) }) : advanceApi.record(tenant._id, body)
    },
    onSuccess: (data) => { toast.success(advance ? 'Advance saved.' : `Advance of ₹${Number(form.amount).toLocaleString('en-IN')} saved for ${monthLabel(form.forMonth)}.`); refresh(data); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const cash = form.method === 'CASH'
  return (
    <Modal open wide title={advance ? `Edit advance of ${tenant.name}` : `Advance rent from ${tenant.name}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="advance-form" loading={save.isPending}>{advance ? 'Save change' : 'Save advance'}</Button></>}>
      <form id="advance-form" className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Advance for which month?" required hint={used ? 'Some of it is already used, so the month cannot change.' : 'It pays this month’s rent first, then the months after it.'}>
          <Select value={form.forMonth} onChange={set('forMonth')} disabled={used}>
            {monthChoices().map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </Select>
        </Field>
        <Field label="Amount (₹)" required hint={advance && (advance.used || advance.refunded) ? `At least ₹${(advance.used + advance.refunded).toLocaleString('en-IN')} is already used or given back.` : undefined}><Input type="number" inputMode="numeric" min="1" step="1" value={form.amount} onChange={set('amount')} required autoFocus /></Field>
        <Field label="How" required><Select value={form.method} onChange={set('method')}>{Object.entries(ADVANCE_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Received on" required><Input type="date" max={todayIndia()} value={form.receivedOn} onChange={set('receivedOn')} required /></Field>
        <Field label={cash ? 'Slip number (optional)' : 'Transaction number'} required={!cash}><Input value={form.reference} onChange={set('reference')} required={!cash} maxLength={60} autoComplete="off" /></Field>
        <Field label="Note"><Input value={form.note} onChange={set('note')} maxLength={300} /></Field>
      </form>
    </Modal>
  )
}
