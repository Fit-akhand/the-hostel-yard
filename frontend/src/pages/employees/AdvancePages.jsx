import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { employeeApi, payrollApi } from '../../services/apis'
import { Badge, Button, Field, Input, PageHeader, Select, StatCard } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { PaidByField } from '../../components/money/PaidByField'
import { MonthField } from '../../components/money/MonthField'
import { isOnlineMethod } from '../../utils/expenses'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { monthLabel, todayIndia } from '../../utils/dates'
import { usePropertyStore } from '../../store/propertyStore'

const leftOf = (a) => (a.status === 'OPEN' ? a.amount - a.recoveredAmount : 0)
const placeOf = (e) => String(e?.property?._id || e?.property || '')

// Money given before the salary, a bonus or a deduction. `employee` is fixed on that person's own page;
// otherwise one is chosen. `only` keeps the window to advances.
export function EntryModal({ employee, only, onClose }) {
  const qc = useQueryClient()
  const current = usePropertyStore((s) => s.currentPropertyId)
  const people = useQuery({ queryKey: ['employees', { current, status: 'ACTIVE' }], queryFn: () => employeeApi.list({ status: 'ACTIVE', ...(current ? { propertyId: current } : {}) }), enabled: !employee })
  const [form, setForm] = useState({ type: 'ADVANCE', employeeId: employee?._id || '', amount: '', date: todayIndia(), month: todayIndia().slice(0, 7), paymentMethod: 'CASH', paidBy: '', reason: '' })
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const chosen = employee || asArray(people.data).find((p) => p._id === form.employeeId)
  const advance = form.type === 'ADVANCE'
  const save = useMutation({
    mutationFn: () => payrollApi.addAdjustment({
      employeeId: form.employeeId, type: form.type, amount: Number(form.amount), reason: form.reason.trim() || null, date: form.date, month: form.month,
      ...(advance ? { paymentMethod: form.paymentMethod, ...(isOnlineMethod(form.paymentMethod) ? {} : { paidBy: form.paidBy }) } : {}),
    }),
    onSuccess: () => {
      toast.success(advance ? 'Advance saved and added to expenses.' : 'Entry added.')
      for (const key of ['adjustments', 'expenses', 'expense-summary', 'expense-report']) qc.invalidateQueries({ queryKey: [key] })
      onClose()
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  return (
    <Modal open title={only ? 'Give advance' : 'Add entry'} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="salary-entry" loading={save.isPending}>Save</Button></>}>
      <form id="salary-entry" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate() }}>
        {employee ? null : (
          <Field label="Employee" required>
            <Select aria-label="Employee" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value, paidBy: '' })} required>
              <option value="">{people.isLoading ? 'Loading…' : 'Choose the employee'}</option>
              {asArray(people.data).map((p) => <option key={p._id} value={p._id}>{p.name} · {p.designation}{current ? '' : ` · ${p.property?.name || ''}`}</option>)}
            </Select>
          </Field>
        )}
        {only ? null : (
          <Field label="Type">
            <Select value={form.type} onChange={set('type')}>
              <option value="ADVANCE">Advance (taken back from salary)</option>
              <option value="DEDUCTION">Deduction (fine, damage)</option>
              <option value="BONUS">Bonus / incentive</option>
            </Select>
          </Field>
        )}
        <Field label="Amount (₹)" required><Input type="number" inputMode="numeric" min="1" step="1" value={form.amount} onChange={set('amount')} required /></Field>
        <Field label={advance ? 'Given on' : 'Date'} required><Input type="date" value={form.date} max={todayIndia()} onChange={(e) => e.target.value && setForm({ ...form, date: e.target.value })} required /></Field>
        <MonthField label={advance ? 'Advance of which month' : 'Salary of which month'} day={form.date} back={2} ahead={6} value={form.month} onChange={(month) => setForm((f) => ({ ...f, month }))} hint={advance ? 'It is taken back from this month’s salary. What is left goes to the next month.' : undefined} />
        {advance ? (
          <>
            <Field label="Given by">
              <Select value={form.paymentMethod} onChange={set('paymentMethod')}>
                <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option>
              </Select>
            </Field>
            {chosen ? <PaidByField key={placeOf(chosen)} propertyId={placeOf(chosen)} method={form.paymentMethod} value={form.paidBy} onChange={(paidBy) => setForm((f) => ({ ...f, paidBy }))} /> : null}
          </>
        ) : null}
        <Field label="Reason (optional)"><Input value={form.reason} onChange={set('reason')} maxLength={200} /></Field>
        {advance ? <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">It is saved as a Salary expense on the day it was given. Do not enter it again under Expenses.</p> : null}
      </form>
    </Modal>
  )
}

export const entryState = (a) => (a.status === 'APPLIED' ? 'Settled' : a.type === 'ADVANCE' && a.recoveredAmount ? `${formatINR(a.recoveredAmount)} taken back` : a.type === 'ADVANCE' ? 'Not taken back yet' : 'Pending')

export function AdvancesPage() {
  const qc = useQueryClient()
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [month, setMonth] = useState('')
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState(null)
  const params = { type: 'ADVANCE', ...(current ? { propertyId: current } : {}) }
  const query = useQuery({ queryKey: ['adjustments', params], queryFn: () => payrollApi.adjustments(params) })
  const all = asArray(query.data)
  const months = [...new Set(all.map((a) => a.month))].sort().reverse()
  const rows = month ? all.filter((a) => a.month === month) : all
  const remove = useMutation({
    mutationFn: () => payrollApi.removeAdjustment(removing._id),
    onSuccess: () => { toast.success('Advance removed.'); setRemoving(null); for (const key of ['adjustments', 'expenses', 'expense-summary', 'expense-report']) qc.invalidateQueries({ queryKey: [key] }) },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div>
      <PageHeader title="Advances" description="Money given to employees before their salary, and what is still to be taken back." actions={<Button onClick={() => setOpen(true)}><Plus size={16} aria-hidden="true" /> Give advance</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:gap-3">
        <StatCard label="Given" value={formatINR(rows.reduce((t, a) => t + a.amount, 0))} hint={month ? `For ${monthLabel(month)}` : 'All months'} />
        <StatCard label="Still to take back" value={formatINR(rows.reduce((t, a) => t + leftOf(a), 0))} hint="From the next salaries" />
      </div>
      <div className="mb-4 sm:max-w-xs"><Field label="Advance of which month"><Select aria-label="Month shown" value={month} onChange={(e) => setMonth(e.target.value)}><option value="">All months</option>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select></Field></div>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={rows}
        emptyTitle="No advances yet"
        emptyDescription="Press Give advance when someone takes money before their salary."
        columns={[
          { key: 'employee', header: 'Employee', phone: 'title', render: (a) => (a.employee ? <Link to={`/employees/${a.employee._id}`} className="font-medium text-ink-950 hover:text-brand">{a.employee.name}</Link> : '—') },
          { key: 'month', header: 'Advance of', phone: 'fact', render: (a) => monthLabel(a.month) },
          { key: 'date', header: 'Given on', phone: 'fact', render: (a) => formatDate(a.date) },
          { key: 'property', header: 'Property', phone: 'sub', render: (a) => a.property?.name || '—' },
          { key: 'amount', header: 'Amount', phone: 'value', render: (a) => <strong>{formatINR(a.amount)}</strong> },
          { key: 'left', header: 'Still to take back', phone: 'fact', render: (a) => formatINR(leftOf(a)) },
          { key: 'status', header: 'Status', phone: 'badge', render: (a) => <Badge tone={a.status === 'APPLIED' ? 'success' : 'warning'}>{entryState(a)}</Badge> },
          { key: 'reason', header: 'Reason', phone: 'line', render: (a) => a.reason || '—' },
          { key: 'x', header: '', render: (a) => (a.status === 'OPEN' && !a.recoveredAmount ? <button type="button" className="min-h-11 cursor-pointer text-sm font-medium text-danger hover:underline" onClick={() => setRemoving(a)}>Remove</button> : null) },
        ]}
      />
      {open ? <EntryModal only onClose={() => setOpen(false)} /> : null}
      <Modal open={Boolean(removing)} title="Remove this advance?" onClose={() => setRemoving(null)} footer={<><Button variant="secondary" onClick={() => setRemoving(null)}>Keep</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button></>}>
        <p className="text-sm text-ink-700">{removing ? `${formatINR(removing.amount)} given to ${removing.employee?.name} on ${formatDate(removing.date)}` : ''} will be removed, and its Salary expense is cancelled.</p>
      </Modal>
    </div>
  )
}
