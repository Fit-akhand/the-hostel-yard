import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { payrollApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, PageHeader, Select } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { PaidByField } from '../../components/money/PaidByField'
import { isOnlineMethod } from '../../utils/expenses'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { monthLabel, thisMonth, todayText } from '../../utils/dates'
import { usePropertyStore } from '../../store/propertyStore'
import { printPage } from '../../utils/print'
import { Download, MessageCircle } from 'lucide-react'
import { downloadCsv } from '../../utils/csv'

const METHOD = { CASH: 'cash', UPI: 'UPI', BANK_TRANSFER: 'bank transfer', OTHER: 'other' }

// The salary slip as a WhatsApp message, so the employee has their own record of what was paid and why.
const slipMessage = (p) => [
  `Hi ${p.employee?.name || ''}, your salary for ${monthLabel(p.month)}${p.property?.name ? ` at ${p.property.name}` : ''}:`,
  `Earned (${p.payType === 'DAILY' ? `${p.payableDays} days` : `${p.payableDays} of ${p.daysInMonth} days`}): ${formatINR(p.grossPay)}`,
  p.bonus ? `Bonus: ${formatINR(p.bonus)}` : null,
  p.deductions ? `Deductions: − ${formatINR(p.deductions)}` : null,
  p.advanceRecovered ? `Advance taken back: − ${formatINR(p.advanceRecovered)}` : null,
  `Net pay: ${formatINR(p.netPay)}`,
  p.status === 'PAID' ? `Paid on ${formatDate(p.paidOn)} by ${METHOD[p.paymentMethod] || 'other'}${p.reference ? ` (ref ${p.reference})` : ''}.` : 'Not paid yet.',
].filter(Boolean).join('\n')

// The month's salaries for the accountant: days, money and how each was paid.
const downloadSalaries = (month, rows) => downloadCsv(`salaries-${month}`, [
  ['name', 'Employee'], ['designation', 'Role'], ['property', 'Property'], ['days', 'Days paid'], ['daysInMonth', 'Days in month'],
  ['presentDays', 'Present'], ['halfDays', 'Half days'], ['absentDays', 'Absent'], ['paidLeaves', 'Paid leave'],
  ['grossPay', 'Earned (₹)'], ['bonus', 'Bonus (₹)'], ['deductions', 'Deductions (₹)'], ['advanceRecovered', 'Advance taken back (₹)'], ['netPay', 'Net pay (₹)'],
  ['status', 'Status'], ['paidOn', 'Paid on'], ['method', 'Paid by'], ['reference', 'Reference'],
], rows.map((p) => ({
  name: p.employee?.name, designation: p.employee?.designation, property: p.property?.name, days: p.payableDays, daysInMonth: p.daysInMonth,
  presentDays: p.presentDays, halfDays: p.halfDays, absentDays: p.absentDays, paidLeaves: p.paidLeaves,
  grossPay: Math.round(p.grossPay || 0), bonus: Math.round(p.bonus || 0), deductions: Math.round(p.deductions || 0), advanceRecovered: Math.round(p.advanceRecovered || 0), netPay: Math.round(p.netPay || 0),
  status: p.status === 'PAID' ? 'Paid' : 'To pay', paidOn: p.paidOn ? formatDate(p.paidOn) : '', method: p.status === 'PAID' ? METHOD[p.paymentMethod] || 'other' : '', reference: p.reference || '',
})))

const whatsappTo = (phone) => { const d = String(phone || '').replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d.length === 12 && d.startsWith('91') ? d : '' }
const slipLink = (p) => `https://wa.me/${whatsappTo(p.employee?.phone)}?text=${encodeURIComponent(slipMessage(p))}`

// Buttons on a phone, plain links in the wide table.
const TAP = 'inline-flex min-h-10 items-center rounded-xl border border-line px-4 font-medium text-brand md:min-h-0 md:border-0 md:px-0 md:hover:underline'

const Stat = ({ label, value, tone }) => (
  <Card className="p-3 sm:p-5">
    <p className="text-xs text-ink-500 sm:uppercase sm:tracking-[0.14em]">{label}</p>
    <p className={`tabular mt-1 font-display text-base font-semibold sm:text-3xl sm:font-normal ${tone || 'text-ink-950'}`}>{value}</p>
  </Card>
)

export function PayrollPage() {
  const qc = useQueryClient()
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [search] = useSearchParams()
  const [month, setMonth] = useState(/^\d{4}-\d{2}$/.test(search.get('month') || '') ? search.get('month') : thisMonth())
  const [payTarget, setPayTarget] = useState(null)
  const [pay, setPay] = useState({ method: 'BANK_TRANSFER', reference: '', paidOn: todayText(), paidBy: '' })
  const params = { month, ...(current ? { propertyId: current } : {}) }
  const query = useQuery({ queryKey: ['payroll', params], queryFn: () => payrollApi.list(params) })
  const rows = asArray(query.data?.payrolls)
  const summary = query.data?.summary || {}

  const generate = useMutation({
    mutationFn: () => payrollApi.generate(params),
    onSuccess: (r) => {
      toast.success(r.locked ? `Calculated. ${r.locked} already paid, left as they are.` : `Salaries for ${monthLabel(month)} calculated.`)
      if (r.noSalary?.length) toast.error(`No salary made for ${r.noSalary.join(', ')}: the salary is not confirmed. Write it under Employees.`)
      qc.invalidateQueries({ queryKey: ['payroll'] })
    },
    onError: (e) => toast.error(e.message),
  })
  const markPaid = useMutation({
    mutationFn: () => payrollApi.pay(payTarget._id, { method: pay.method, reference: pay.reference || null, paidOn: pay.paidOn, ...(isOnlineMethod(pay.method) ? {} : { paidBy: pay.paidBy }) }),
    onSuccess: () => {
      toast.success('Salary marked as paid and added to expenses.')
      setPayTarget(null)
      qc.invalidateQueries({ queryKey: ['payroll'] })
      qc.invalidateQueries({ queryKey: ['expenses'] })
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div>
      <PageHeader
        title="Payroll"
        description="Salaries are worked out from attendance, advances, deductions and bonuses."
        actions={(
          <div className="flex flex-wrap gap-2">
            {rows.length ? <Button variant="secondary" onClick={() => downloadSalaries(month, rows)}><Download size={15} /> Download (CSV)</Button> : null}
            <Button loading={generate.isPending} onClick={() => generate.mutate()}>{rows.length ? 'Recalculate salaries' : 'Calculate salaries'}</Button>
          </div>
        )}
      />
      <div className="mb-4 sm:max-w-xs"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
      <div className="mb-4 grid grid-cols-3 gap-2 sm:mb-5 sm:gap-4">
        <Stat label="Total salaries" value={formatINR(summary.totalNet || 0)} />
        <Stat label="Paid" value={formatINR(summary.paid || 0)} tone="text-success" />
        <Stat label="Still to pay" value={formatINR(summary.pending || 0)} tone={summary.pending ? 'text-warning' : undefined} />
      </div>
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={rows}
        emptyTitle={`No salaries for ${monthLabel(month)}`}
        emptyDescription="Use Calculate salaries to create them from attendance."
        columns={[
          { key: 'employee', header: 'Employee', render: (p) => <div><p className="font-medium">{p.employee?.name}</p><p className="text-xs text-ink-600">{p.employee?.designation}</p></div> },
          { key: 'payableDays', header: 'Days', render: (p) => `${p.payableDays} / ${p.daysInMonth}` },
          { key: 'grossPay', header: 'Earned', render: (p) => formatINR(p.grossPay) },
          { key: 'adj', header: 'Adjustments', render: (p) => <span className="text-xs">{p.bonus ? `+${formatINR(p.bonus)} ` : ''}{p.deductions ? `-${formatINR(p.deductions)} ` : ''}{p.advanceRecovered ? `advance -${formatINR(p.advanceRecovered)}` : ''}{!p.bonus && !p.deductions && !p.advanceRecovered ? '—' : ''}</span> },
          { key: 'netPay', header: 'Net pay', phone: 'value', render: (p) => <strong>{formatINR(p.netPay)}</strong> },
          { key: 'status', header: 'Status', render: (p) => <Badge tone={p.status === 'PAID' ? 'success' : 'warning'}>{p.status === 'PAID' ? 'Paid' : 'To pay'}</Badge> },
          {
            key: 'actions', header: '',
            render: (p) => (
              <div className="flex items-center gap-2 text-sm md:justify-end md:gap-3">
                <Link to={`/payroll/${p._id}`} className={TAP} onClick={(e) => e.stopPropagation()}>Slip</Link>
                {p.status === 'PAID' && whatsappTo(p.employee?.phone) ? <a href={slipLink(p)} target="_blank" rel="noreferrer" className={TAP} onClick={(e) => e.stopPropagation()}>WhatsApp</a> : null}
                {p.status === 'DRAFT' ? <button type="button" className={`${TAP} font-semibold`} onClick={(e) => { e.stopPropagation(); setPay((old) => ({ ...old, paidBy: '' })); setPayTarget(p) }}>Pay</button> : null}
              </div>
            ),
          },
        ]}
      />
      <p className="mt-3 text-xs text-ink-600">Paid salaries are locked. Recalculating only changes the ones still to pay, so add attendance or advances first.</p>

      <Modal open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title={`Pay ${payTarget?.employee?.name || ''}`}>
        <div className="grid gap-4">
          <p className="text-sm text-ink-600">Net salary for {monthLabel(month)}: <strong className="text-ink-950">{formatINR(payTarget?.netPay || 0)}</strong>. It is saved as a Salary expense.</p>
          {payTarget?.direct?.length ? (
            <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">Already written in Expenses as salary: {payTarget.direct.map((e) => `${formatINR(e.amount)} on ${formatDate(e.day)}`).join(', ')}. Paying here adds {formatINR(payTarget.netPay)} more.</p>
          ) : null}
          {month === thisMonth() ? (
            <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">{monthLabel(month)} is not over yet. Days still to come count as worked for a monthly salary, so paying now pays the whole month.</p>
          ) : null}
          <Field label="Payment method">
            <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
              <option value="BANK_TRANSFER">Bank transfer</option><option value="UPI">UPI</option><option value="CASH">Cash</option><option value="OTHER">Other</option>
            </Select>
          </Field>
          {payTarget ? <PaidByField key={payTarget._id} propertyId={payTarget.property?._id || payTarget.property} method={pay.method} value={pay.paidBy} onChange={(paidBy) => setPay((p) => ({ ...p, paidBy }))} /> : null}
          <Field label="Reference (optional)"><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
          <Field label="Paid on"><Input type="date" value={pay.paidOn} max={todayText()} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayTarget(null)}>Cancel</Button>
            <Button loading={markPaid.isPending} disabled={!isOnlineMethod(pay.method) && !pay.paidBy} onClick={() => markPaid.mutate()}>Mark as paid</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

const Line = ({ label, value, strong, minus }) => (
  <div className={`flex justify-between py-2 ${strong ? 'border-t border-ink-300 text-base font-bold' : 'text-sm'}`}>
    <span>{label}</span>
    <span>{minus ? '− ' : ''}{formatINR(value)}</span>
  </div>
)

export function PayslipPage() {
  const { id } = useParams()
  const query = useQuery({ queryKey: ['payroll-slip', id], queryFn: () => payrollApi.get(id) })
  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (query.error) return <p className="text-sm text-danger">{query.error.message}</p>
  const p = query.data
  const earned = p.payType === 'DAILY' ? `${p.payableDays} days × ${formatINR(p.baseSalary)}` : `${p.payableDays} of ${p.daysInMonth} days`

  return (
    <div className="mx-auto max-w-2xl">
      <div className="no-print mb-4 flex justify-between">
        <Link to="/payroll" className="text-sm text-brand hover:underline">← Back to payroll</Link>
        <div className="flex gap-2">
          {p.status === 'PAID' ? (
            <a href={slipLink(p)} target="_blank" rel="noreferrer"><Button variant="secondary"><MessageCircle size={15} /> {whatsappTo(p.employee?.phone) ? 'Send on WhatsApp' : 'Share on WhatsApp'}</Button></a>
          ) : null}
          <Button onClick={printPage}>Print / save as PDF</Button>
        </div>
      </div>
      <Card className="p-8">
        <div className="flex items-start justify-between border-b border-line pb-5">
          <div>
            <h1 className="font-display text-2xl">Salary slip</h1>
            <p className="text-sm text-ink-600">{monthLabel(p.month)}</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-bold">THE HOSTEL YARD</p>
            <p className="text-ink-600">{p.property?.name}{p.property?.city ? `, ${p.property.city}` : ''}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-4 py-5 text-sm">
          <div><dt className="text-ink-400">Employee</dt><dd className="font-medium">{p.employee?.name}</dd></div>
          <div><dt className="text-ink-400">Role</dt><dd className="font-medium">{p.employee?.designation}</dd></div>
          <div><dt className="text-ink-400">Joined</dt><dd className="font-medium">{p.employee?.joinDate ? formatDate(p.employee.joinDate) : '—'}</dd></div>
          <div><dt className="text-ink-400">Attendance</dt><dd className="font-medium">{p.presentDays} present · {p.halfDays} half · {p.absentDays} absent · {p.paidLeaves} leave</dd></div>
        </dl>
        <div className="divide-y divide-line rounded-xl border border-line px-4">
          <Line label={`Earned (${earned})`} value={p.grossPay} />
          {p.bonus ? <Line label="Bonus / incentive" value={p.bonus} /> : null}
          {p.deductions ? <Line label="Deductions" value={p.deductions} minus /> : null}
          {p.advanceRecovered ? <Line label="Advance recovered" value={p.advanceRecovered} minus /> : null}
          <Line label="Net pay" value={p.netPay} strong />
        </div>
        <p className="mt-5 text-sm text-ink-600">
          {p.status === 'PAID' ? `Paid on ${formatDate(p.paidOn)} by ${METHOD[p.paymentMethod] || 'other'}${p.reference ? ` (ref ${p.reference})` : ''}.` : 'Not paid yet. This is a draft calculation.'}
        </p>
      </Card>
    </div>
  )
}
