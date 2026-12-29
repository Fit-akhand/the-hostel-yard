import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { employeeApi, expenseApi } from '../../services/apis'
import { Modal } from '../modals/Modal'
import { Button, Field, Input, Select } from '../ui'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { DESIGNATIONS } from '../../utils/employees'

export const useEmployees = (propertyId, enabled = true) => useQuery({ queryKey: ['expense-employees', propertyId], queryFn: () => expenseApi.employees(propertyId), enabled: Boolean(propertyId) && enabled })

function AddEmployee({ propertyId, left, onClose, onAdded }) {
  const [form, setForm] = useState({ name: '', phone: '', designation: '', payType: 'MONTHLY', salary: '', joinDate: '', leftDate: '', salaryDue: '' })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({
    // Sunday off, as on the full form. It can be changed under Employees.
    mutationFn: () => employeeApi.create({
      propertyId, name: form.name, phone: form.phone || null, designation: form.designation, payType: form.payType, salary: form.salary === '' ? null : Number(form.salary), weeklyOff: 0, joinDate: form.joinDate,
      ...(left ? { leftDate: form.leftDate, salaryDue: form.salaryDue === '' ? null : Number(form.salaryDue) } : {}),
    }),
    onSuccess: (employee) => { toast.success('Employee added.'); onAdded(employee) },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  return (
    <Modal open title={left ? 'Add someone who left' : 'Add employee'} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="add-employee" loading={save.isPending}>Add employee</Button></>}>
      {/* The window sits inside the expense form, so its own Save must not also send that form. */}
      <form id="add-employee" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!save.isPending) save.mutate() }}>
        <Field label="Full name" required><Input value={form.name} onChange={set('name')} minLength={2} maxLength={100} required autoComplete="off" /></Field>
        <Field label="Work" required>
          <Input list="employee-work" value={form.designation} onChange={set('designation')} minLength={2} maxLength={60} required placeholder="e.g. Cook, Security guard" />
          <datalist id="employee-work">{DESIGNATIONS.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Paid"><Select value={form.payType} onChange={set('payType')}><option value="MONTHLY">Every month</option><option value="DAILY">Per day worked</option></Select></Field>
          <Field label={form.payType === 'DAILY' ? 'Per day (₹)' : 'Per month (₹)'}><Input type="number" inputMode="numeric" min="1" step="any" value={form.salary} onChange={set('salary')} /></Field>
        </div>
        <Field label="Joining date" required hint={left ? 'If you do not know the exact day, choose a day in that month.' : undefined}><Input type="date" value={form.joinDate} max={todayIndia()} onChange={set('joinDate')} required /></Field>
        {left ? (
          <>
            <Field label="Left on" required><Input type="date" value={form.leftDate} min={form.joinDate || undefined} max={todayIndia()} onChange={set('leftDate')} required /></Field>
            <Field label="Salary still to pay (₹)" hint="All that is due to them today. It comes down by itself as you pay."><Input type="number" inputMode="numeric" min="0" step="any" value={form.salaryDue} onChange={set('salaryDue')} /></Field>
          </>
        ) : null}
        <Field label="Phone (optional)"><Input value={form.phone} onChange={set('phone')} inputMode="tel" maxLength={20} /></Field>
        <p className="text-xs text-ink-600">The per month or per day amount is their full salary, not what you are paying now. Leave it empty if it is not confirmed. Weekly off is Sunday. Photo, Aadhaar and other details can be added under Employees.</p>
      </form>
    </Modal>
  )
}

const LEFT = 'LEFT'

// Which employee a salary was paid to. The list has the people working now; those who left are one choice away. `current` is set when an old entry is edited: { id, name }.
export function EmployeeField({ propertyId, value, onChange, current }) {
  const [adding, setAdding] = useState(null)
  const [gone, setGone] = useState(false)
  const qc = useQueryClient()
  const list = useEmployees(propertyId)
  const people = list.data?.employees || []
  const chosen = people.find((p) => p._id === value)
  const working = people.filter((p) => !p.left)
  // The ones with salary waiting come first, then whoever left last.
  const waiting = (p) => p.due || p.toPay.reduce((t, m) => t + m.amount, 0)
  const leftOnes = people.filter((p) => p.left).sort((a, b) => Boolean(waiting(b)) - Boolean(waiting(a)) || String(b.leftDate).localeCompare(String(a.leftDate)))
  const showLeft = gone || Boolean(chosen?.left)
  const missing = current?.id && list.data && !people.some((p) => p._id === current.id)
  const canAdd = list.data?.canAdd
  const hint = list.data && !canAdd ? 'Not in the list? Ask the owner to add the employee.' : undefined
  return (
    <div className="grid gap-2">
      <Field label="Employee" required={!current} error={list.isError ? list.error.message : undefined} hint={hint}>
        <Select aria-label="Employee" disabled={!propertyId} value={showLeft ? LEFT : value} onChange={(e) => { setGone(e.target.value === LEFT); onChange(e.target.value === LEFT ? '' : e.target.value) }} required={!current || Boolean(current.id)}>
          <option value="">{!propertyId ? 'Choose the property first' : list.isLoading ? 'Loading…' : current?.name ? `${current.name} (not chosen from the list)` : 'Choose the employee'}</option>
          {missing ? <option value={current.id}>{current.name}</option> : null}
          {working.map((p) => <option key={p._id} value={p._id}>{p.name} · {p.designation}</option>)}
          {list.data && (leftOnes.length || canAdd) ? <option value={LEFT}>Someone who left the job…</option> : null}
        </Select>
      </Field>
      {showLeft ? (
        <Field label="Who left the job" required>
          <Select aria-label="Who left the job" value={chosen?.left ? value : ''} onChange={(e) => onChange(e.target.value)} required>
            <option value="">{leftOnes.length ? 'Choose the person' : 'No one in the list yet'}</option>
            {leftOnes.map((p) => <option key={p._id} value={p._id}>{p.name} · {p.designation}{waiting(p) ? ` · ${formatINR(waiting(p))} to pay` : p.leftDate ? ` · left ${formatDate(p.leftDate)}` : ''}</option>)}
          </Select>
        </Field>
      ) : null}
      {showLeft && chosen?.due ? <p className="rounded-xl border border-line bg-ink-50 p-3 text-sm text-ink-800">{chosen.name} left on {formatDate(chosen.leftDate)}. Salary still to pay: <strong>{formatINR(chosen.due)}</strong>. It comes down when you save this entry.</p> : null}
      {canAdd ? <button type="button" className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand hover:underline" onClick={() => setAdding(showLeft ? 'LEFT' : 'NEW')}><Plus size={16} aria-hidden="true" /> {showLeft ? 'Add someone who left' : 'Add new employee'}</button> : null}
      {chosen?.toPay.length && !current?.id ? (
        <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-ink-800">
          {chosen.name}’s salary is waiting in Payroll: {chosen.toPay.map((t) => `${monthLabel(t.month)} ${formatINR(t.amount)}`).join(', ')}. If this is that salary, <Link to={`/payroll?month=${chosen.toPay[0].month}`} className="font-semibold text-brand underline">pay it there</Link>, so it is not counted twice.
        </p>
      ) : null}
      {adding ? <AddEmployee propertyId={propertyId} left={adding === 'LEFT'} onClose={() => setAdding(null)} onAdded={async (employee) => {
        await qc.invalidateQueries({ queryKey: ['expense-employees'] })
        for (const key of ['employees', 'expense-payers']) qc.invalidateQueries({ queryKey: [key] })
        onChange(employee._id)
        setAdding(null)
      }} /> : null}
    </div>
  )
}
