import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { expenseApi } from '../../services/apis'
import { Button, Card, ErrorState, Field, Input, PageHeader, Select, StatusBadge, TableSkeleton, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { formatDate, formatDateTime, formatINR, nameOf, toInputDate } from '../../utils/format'
import { EXPENSE_CATEGORIES, EXPENSE_METHODS, isOnlineMethod, expenseWords as words } from '../../utils/expenses'
import { PaidByField } from '../../components/money/PaidByField'
import { MonthField } from '../../components/money/MonthField'
import { EmployeeField } from '../../components/money/EmployeeField'
import { monthLabel, todayIndia } from '../../utils/dates'
import { AccountNote } from '../../components/accounts/QuestionThread'
import { PrivateFileLink } from '../../components/docs/PrivateFile'
import { PhotoAttach } from '../../components/money/PaymentPhoto'
import { compressImage } from '../../utils/imageCompress'

const FIELD = { amount: 'Amount', category: 'Category', otherType: 'What type', paymentMethod: 'Payment method', paidByName: 'Paid by', expenseDate: 'Date', paidTo: 'Paid to / where', salaryMonth: 'Salary of', description: 'Description', status: 'Status', receiptUrl: 'Receipt link', reference: 'Transaction number', bill: 'Bill' }
const shown = (field, value) => {
  if (value === null || value === undefined || value === '') return 'empty'
  if (field === 'amount') return formatINR(value)
  if (field === 'salaryMonth') return monthLabel(value)
  if (field === 'expenseDate') return formatDate(value)
  return ['category', 'paymentMethod', 'status'].includes(field) ? words(value) : String(value)
}

// The payer on a saved expense, in the form the list of people uses.
const payerOf = (e) => ({
  name: e.paidByName, online: isOnlineMethod(e.paymentMethod),
  key: e.paidByUser ? `user:${e.paidByUser}` : e.paidByEmployee ? `employee:${e.paidByEmployee}` : e.paidByName ? 'owner' : '',
})

function EditModal({ expense, onClose, onSaved }) {
  const payer = payerOf(expense)
  const [form, setForm] = useState({
    paidBy: payer.online ? '' : payer.key,
    category: expense.category, otherType: expense.otherType || '', amount: String(expense.amount), paymentMethod: expense.paymentMethod,
    expenseDate: toInputDate(expense.expenseDate), paidTo: expense.paidTo || '', employeeId: expense.paidToEmployee || '', salaryMonth: expense.salaryMonth || '', description: expense.description || '', reference: expense.reference || '',
  })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  // A salary from Payroll keeps its own employee.
  const salary = form.category === 'SALARY' && !expense.linked
  const save = useMutation({
    mutationFn: () => {
      // The date is sent only when changed, so saving does not shift it by the time of day.
      const { expenseDate, amount, category, paidBy, employeeId, paidTo, salaryMonth, ...rest } = form
      const online = isOnlineMethod(form.paymentMethod)
      return expenseApi.update(expense._id, {
        ...rest,
        // An old salary without an employee keeps what was typed until one is chosen.
        ...(salary ? { ...(employeeId ? { employeeId } : {}), ...(salaryMonth ? { salaryMonth } : {}) } : { paidTo }),
        // Sent only when it is new, so an old entry without a name can still be edited.
        ...(!online && (payer.online || paidBy !== payer.key) ? { paidBy } : {}),
        ...(expense.linked ? {} : { amount: Number(amount), category }),
        ...(expenseDate !== toInputDate(expense.expenseDate) ? { expenseDate } : {}),
      })
    },
    onSuccess: () => { toast.success('Expense changed.'); onSaved(); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  return (
    <Modal open wide title="Edit expense" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-expense" loading={save.isPending}>Save changes</Button></>}>
      <form id="edit-expense" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        {expense.linked ? <p className="rounded-xl border border-line p-3 text-sm text-ink-700 sm:col-span-2">The amount and category come from {expense.linked === 'PAYROLL' ? 'Payroll' : 'a referral'} and cannot be changed here.</p> : null}
        <Field label="Amount (₹)"><Input type="number" min="1" step="any" value={form.amount} onChange={set('amount')} required disabled={Boolean(expense.linked)} /></Field>
        <Field label="Category"><Select value={form.category} onChange={set('category')} disabled={Boolean(expense.linked)}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{words(c)}</option>)}</Select></Field>
        {form.category === 'OTHER' ? <div className="sm:col-span-2"><Field label="What type" required><Input value={form.otherType} onChange={set('otherType')} maxLength={120} required /></Field></div> : null}
        <Field label="Payment method"><Select value={form.paymentMethod} onChange={set('paymentMethod')}>{EXPENSE_METHODS.map((m) => <option key={m} value={m}>{words(m)}</option>)}</Select></Field>
        <Field label="Date"><Input type="date" value={form.expenseDate} max={todayIndia()} onChange={set('expenseDate')} required /></Field>
        <div className="sm:col-span-2"><PaidByField propertyId={expense.property?._id || expense.property} method={form.paymentMethod} value={form.paidBy} onChange={(paidBy) => setForm((f) => ({ ...f, paidBy }))} current={payer} /></div>
        <div className="sm:col-span-2">{salary ? <EmployeeField propertyId={expense.property?._id || expense.property} value={form.employeeId} onChange={(employeeId) => setForm((f) => ({ ...f, employeeId }))} current={expense.category === 'SALARY' ? { id: expense.paidToEmployee, name: expense.paidTo } : undefined} /> : <Field label="Paid to / where"><Input value={form.paidTo} onChange={set('paidTo')} maxLength={120} /></Field>}</div>
        {salary ? <div className="sm:col-span-2"><MonthField label="Salary of which month" day={form.expenseDate || todayIndia()} back={11} ahead={0} value={form.salaryMonth} onChange={(salaryMonth) => setForm((f) => ({ ...f, salaryMonth }))} required={Boolean(expense.salaryMonth) || expense.category !== 'SALARY'} /></div> : null}
        {isOnlineMethod(form.paymentMethod) ? <div className="sm:col-span-2"><Field label="Transaction number (UTR)" htmlFor="edit-utr"><Input id="edit-utr" value={form.reference} onChange={set('reference')} maxLength={100} autoComplete="off" /></Field></div> : null}
        <div className="sm:col-span-2"><Field label="Description"><Textarea value={form.description} onChange={set('description')} maxLength={500} /></Field></div>
      </form>
    </Modal>
  )
}

export function ExpenseDetailPage() {
  const { expenseId } = useParams()
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [open, setOpen] = useState(null)
  const query = useQuery({ queryKey: ['expense', expenseId], queryFn: () => expenseApi.get(expenseId) })
  const e = query.data
  const refresh = () => ['expense', 'expenses', 'expense-summary', 'expense-report', 'expense-payer-names'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
  const voidExp = useMutation({
    mutationFn: () => expenseApi.void(expenseId, { reason }),
    onSuccess: () => { toast.success('Expense voided.'); setOpen(null); refresh() },
    onError: (err) => toast.error(err.errors?.[0]?.message || err.message),
  })

  const addBill = useMutation({
    mutationFn: async (file) => expenseApi.addBill(expenseId, await compressImage(file)),
    onSuccess: () => { toast.success('Bill attached.'); refresh() },
    onError: (err) => toast.error(err.message),
  })

  if (query.isLoading) return <TableSkeleton rows={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const active = e.status === 'ACTIVE'
  const history = [...(e.history || [])].reverse()

  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader title="Expense" actions={active ? (
        <>
          {can(user, PERMISSIONS.EDIT_EXPENSES) ? <Button variant="secondary" onClick={() => setOpen('edit')}>Edit</Button> : null}
          {can(user, PERMISSIONS.REMOVE_EXPENSES) && !e.linked ? <Button variant="danger" onClick={() => setOpen('void')}>Void</Button> : null}
        </>
      ) : null} />
      <Card className="grid gap-2 p-6">
        <p className="font-display text-3xl">{formatINR(e.amount)}</p>
        <p>{words(e.category)} · {words(e.paymentMethod)}</p>
        <p>{nameOf(e.property)} · {formatDate(e.expenseDate)}</p>
        <p>{e.paymentMethod === 'CASH' ? 'Cash spent by' : 'Paid by'}: <strong>{e.paidByName || 'Not written'}</strong></p>
        <p>Paid to / where: <strong>{e.paidTo || '—'}</strong></p>
        {e.category === 'SALARY' ? <p>Salary of: <strong>{e.salaryMonth ? monthLabel(e.salaryMonth) : 'Month not written'}</strong></p> : null}
        {e.reference ? <p>Transaction number: <strong className="break-all">{e.reference}</strong></p> : null}
        <p>{e.description || '—'}</p>
        <div className="flex flex-wrap items-center gap-3">
          {e.hasBill ? <PrivateFileLink href={expenseApi.billUrl(e._id)} className="font-semibold text-brand hover:underline">Open the bill</PrivateFileLink> : <span className="text-sm text-ink-600">No bill attached</span>}
          {active && !(e.hasBill && e.account?.checked) && (can(user, PERMISSIONS.ADD_EXPENSES) || can(user, PERMISSIONS.EDIT_EXPENSES))
            ? addBill.isPending ? <span className="text-sm text-ink-600">Attaching…</span> : <PhotoAttach file={null} onChange={(file) => file && addBill.mutate(file)} label={e.hasBill ? 'Replace the bill' : 'Add the bill'} />
            : null}
        </div>
        <p className="text-sm text-ink-600">Added by {e.recordedBy?.name || '—'} · {formatDateTime(e.createdAt)}</p>
        <div><StatusBadge status={e.status} /></div>
        {!active ? <p className="text-sm text-danger">Voided by {e.voidedBy?.name || '—'}{e.voidedAt ? ` · ${formatDateTime(e.voidedAt)}` : ''}. Reason: {e.voidReason}</p> : null}
      </Card>
      {e.account?.checked || e.account?.changedAfterCheck || e.account?.questions?.length ? <Card className="p-5"><h2 className="mb-2 font-display text-lg text-ink-950">Accountant</h2><AccountNote account={e.account} /></Card> : null}
      {history.length ? (
        <Card className="p-5">
          <h2 className="mb-2 font-display text-lg text-ink-950">Changes</h2>
          <ul className="grid gap-2 text-sm">
            {history.map((h, i) => (
              <li key={`${h.at}-${h.field}-${i}`} className="border-b border-line pb-2 last:border-0">
                <p className="break-words text-ink-950">{FIELD[h.field] || h.field}: {shown(h.field, h.from)} → <strong>{shown(h.field, h.to)}</strong></p>
                <p className="text-xs text-ink-500">{h.byName || '—'} · {formatDateTime(h.at)}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {open === 'edit' ? <EditModal expense={e} onClose={() => setOpen(null)} onSaved={refresh} /> : null}
      <Modal open={open === 'void'} title="Void expense" onClose={() => setOpen(null)} footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(null)}>Cancel</Button>
          <Button variant="danger" loading={voidExp.isPending} disabled={!reason.trim()} onClick={() => voidExp.mutate()}>Void</Button>
        </>
      }>
        <Field label="Reason" required hint="The entry stays on record but is no longer counted."><Textarea value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={500} /></Field>
      </Modal>
    </div>
  )
}
