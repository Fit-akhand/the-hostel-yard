import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2, Download } from 'lucide-react'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, PageHeader, TableSkeleton, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { useAccountsRefresh } from '../../components/accounts/QuestionThread'
import { isApp } from '../../native/platform'
import { toast } from '../../store/toastStore'
import { usePropertyStore } from '../../store/propertyStore'
import { cx, formatDate, formatDateTime, formatINR } from '../../utils/format'
import { ExpenseBreakdown, OpenTotal } from '../../components/money/ExpenseBreakdown'
import { expenseWords as words } from '../../utils/expenses'
import { monthLabel } from '../../utils/dates'
import { MonthSelect, useIsAccountant } from './AccountsPages'
import { STATUS, WAY, saveMonth } from './monthExcel'

const money = (n) => (n < 0 ? `− ${formatINR(-n, { decimals: !Number.isInteger(n) })}` : formatINR(n, { decimals: !Number.isInteger(n) }))
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const CHANGED = { RENT: 'Rent received', KEPT: 'Money kept', SPENT: 'Expenses', SECURITY: 'Security held', ADVANCE: 'Advance held', BOOKING: 'Booking money held' }
const DONE = { SENT: 'Sent for approval', TAKEN_BACK: 'Taken back', APPROVED: 'Approved and closed', SENT_BACK: 'Sent back', REOPENED: 'Opened again' }

// What is left, in words, with the page where it is done. The owner and the accountant open different pages.
const leftText = (m, month, accountant) => ({
  EXPENSES: [`${many(m.count, 'expense')} not checked`, `/accounts/expenses?month=${month}&show=LEFT`],
  PAYMENTS: [`${many(m.count, 'payment')} waiting to be verified`, accountant ? null : '/payments'],
  CASH: [`Cash of ${many(m.count, 'manager')} not counted since the month ended`, '/accounts/cash'],
  NO_STATEMENT: ['No bank statement for this month', `/accounts/bank?month=${month}`],
  BANK: [`${many(m.count, 'bank line')} not matched (all properties)`, `/accounts/bank?month=${month}&show=LEFT`],
  NOT_IN_BANK: [`${many(m.count, 'entry', 'entries')} in the app but not in the bank`, `/accounts/bank?month=${month}&show=NOT_IN_BANK`],
  SALARY: [`${many(m.count, 'salary', 'salaries')} not paid yet`, null],
  SALARY_NOT_MADE: [`Salary not made for ${many(m.count, 'employee')}`, null],
  NO_RENT: ['No rent was raised for this month', null],
  QUESTIONS: [`${many(m.count, 'question')} not settled`, '/account-questions'],
}[m.kind])
const Left = ({ items, month }) => {
  const accountant = useIsAccountant()
  return (
    <ul className="divide-y divide-line">
      {items.map((m) => {
        const [text, to] = leftText(m, month, accountant)
        const body = <><span className="min-w-0">{text}</span>{m.amount ? <span className="shrink-0 font-medium">{money(m.amount)}</span> : null}</>
        const look = 'flex min-h-11 items-center justify-between gap-3 py-2 text-sm text-ink-950'
        return <li key={m.kind}>{to ? <Link to={to} className={cx(look, 'font-semibold text-brand hover:underline')}>{body}</Link> : <p className={look}>{body}</p>}</li>
      })}
    </ul>
  )
}

const Row = ({ label, value, strong, sub }) => (
  <div className={cx('flex justify-between gap-4 py-2 text-sm', strong ? 'border-t border-line font-semibold text-ink-950' : 'text-ink-700', sub && 'pl-4 text-ink-600')}>
    <span className="min-w-0">{label}</span><span className="tabular shrink-0">{money(value || 0)}</span>
  </div>
)
const Part = ({ title, note, children }) => <Card className="p-4 sm:p-5"><h2 className="mb-1 font-semibold text-ink-950">{title}</h2>{children}{note ? <p className="mt-2 text-xs text-ink-600">{note}</p> : null}</Card>
const Held = ({ title, pot, kept = true }) => (
  <Part title={title}>
    <Row label="When the month began" value={pot.opening} />
    <Row label="Received" value={pot.received} />
    <Row label={title === 'Booking money' ? 'Moved to rent or security' : 'Used for rent'} value={-pot.used} />
    <Row label="Given back" value={-pot.back} />
    {kept ? <Row label="Kept by the hostel" value={-pot.kept} /> : null}
    <Row strong label="When the month ended" value={pot.closing} />
  </Part>
)

function ExcelButton({ month, propertyId }) {
  const make = useMutation({ mutationFn: () => accountsApi.monthExport(month, propertyId ? { propertyId } : {}), onSuccess: saveMonth, onError: (e) => toast.error(e.message) })
  return <Button variant="secondary" loading={make.isPending} onClick={() => (isApp ? toast.error('Excel download is not in the app yet. Open this on the website.') : make.mutate())}><Download size={16} /> Excel for the CA</Button>
}

const STEP = {
  send: { title: 'Send to the owner', button: 'Send', text: 'Nothing dated in this month can be added or changed while the owner looks at it.', label: 'Note for the owner (optional)' },
  approve: { title: 'Approve and close', button: 'Approve and close', text: 'After this nothing dated in this month can be added or changed. Only you can open it again.', label: 'Note (optional)' },
  'send-back': { title: 'Send back', button: 'Send back', text: 'The month opens again so it can be put right.', label: 'What should be put right?', must: true },
  reopen: { title: 'Open this month again', button: 'Open again', text: 'Entries of this month can be changed again. The accountant has to send it once more.', label: 'Why?', must: true },
  'take-back': { title: 'Take back', button: 'Take back', text: 'The month opens again. You can send it later.' },
}
function StepForm({ step, month, properties, onClose }) {
  const [note, setNote] = useState('')
  const refresh = useAccountsRefresh()
  const s = STEP[step]
  const go = useMutation({
    mutationFn: () => accountsApi.monthStep(month, step, { propertyIds: properties.map((p) => p._id), ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: () => { toast.success('Done.'); onClose() }, onError: (e) => toast.error(e.errors?.[0]?.message || e.message), onSettled: refresh,
  })
  return (
    <Modal open title={s.title} onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); go.mutate() }}>
        <p className="font-medium text-ink-950">{monthLabel(month)} · {properties.map((p) => p.name).join(', ')}</p>
        <p className="text-sm text-ink-600">{s.text}</p>
        {s.label ? <Field label={s.label} htmlFor="month-note" required={s.must}><Textarea id="month-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field> : null}
        <Button type="submit" loading={go.isPending} disabled={s.must && note.trim().length < 3}>{s.button}</Button>
      </form>
    </Modal>
  )
}

const Before = ({ d }) => (d.phase === 'BEFORE'
  ? <p className="rounded-xl border border-line bg-card p-4 text-sm text-ink-600">Months are closed from {formatDate(d.startsOn)} on. This one is only for looking.</p>
  : d.phase === 'RUNNING' ? <p className="rounded-xl border border-line bg-card p-4 text-sm text-ink-600">{monthLabel(d.month)} is still running, so these figures will change.</p> : null)

export function AccountMonthPage() {
  const accountant = useIsAccountant()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [params, setParams] = useSearchParams()
  const asked = params.get('month') || ''
  const [step, setStep] = useState(null)
  const query = useQuery({ queryKey: ['accounts', 'month', asked, propertyId], queryFn: () => accountsApi.months({ ...(asked ? { month: asked } : {}), ...(propertyId ? { propertyId } : {}) }) })
  const d = query.data
  const rows = d?.properties || []
  const ready = accountant ? rows.filter((r) => d.phase === 'ENDED' && r.status === 'OPEN' && !r.must.length) : rows.filter((r) => r.status === 'SENT')
  const add = (of) => rows.reduce((t, r) => t + of(r.figures), 0)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Month end" description="What came in, what went out and what is left." />
      <div className="mb-4 grid gap-2.5 sm:flex sm:flex-wrap sm:gap-2">
        {d ? <MonthSelect value={d.month} onChange={(m) => setParams({ month: m }, { replace: true })} /> : null}
        {rows.length ? <ExcelButton month={d.month} propertyId={propertyId} /> : null}
      </div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {d && !rows.length ? <EmptyState title="No property yet" description={accountant ? 'Ask the owner to choose the properties you should check.' : undefined} /> : null}
      {rows.length ? (
        <div className="grid gap-4">
          <Before d={d} />
          {rows.length > 1 ? (
            <Part title={`All ${rows.length} properties`}>
              <Row label="Income" value={add((f) => f.income)} /><Row label="Expenses" value={-add((f) => f.spent.total)} /><Row strong label="Left" value={add((f) => f.left)} />
            </Part>
          ) : null}
          {rows.map((r) => (
            <Card key={r.property._id} className="overflow-hidden">
              <Link to={`/accounts/month/${r.property._id}?month=${d.month}`} className="grid gap-2 p-4 hover:bg-ink-50">
                <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-ink-950">{r.property.name}</span>{d.phase === 'ENDED' ? <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge> : null}</span>
                <span className="grid grid-cols-3 gap-2 text-sm">
                  {[['Income', r.figures.income], ['Expenses', r.figures.spent.total], ['Left', r.figures.left]].map(([label, value]) => <span key={label} className="min-w-0"><span className="block text-xs text-ink-600">{label}</span><span className={cx('block font-semibold', label === 'Left' && value < 0 ? 'text-danger' : 'text-ink-950')}>{money(value)}</span></span>)}
                </span>
                {d.phase === 'ENDED' && r.must.length ? <span className="text-sm text-warning">{r.must.map((m) => leftText(m, d.month, accountant)[0]).join(' · ')}</span> : null}
                {r.changed.length ? <span className="text-sm text-danger">Figures changed after it was sent</span> : null}
              </Link>
            </Card>
          ))}
          {ready.length > 1 ? <Button size="lg" onClick={() => setStep(accountant ? 'send' : 'approve')}>{accountant ? 'Send' : 'Approve'} {ready.length} properties</Button> : null}
        </div>
      ) : null}
      {step ? <StepForm step={step} month={d.month} properties={ready.map((r) => r.property)} onClose={() => setStep(null)} /> : null}
    </div>
  )
}

export function AccountMonthPropertyPage() {
  const { propertyId } = useParams()
  const [params] = useSearchParams()
  const month = params.get('month')
  const accountant = useIsAccountant()
  const [step, setStep] = useState(null)
  const [open, setOpen] = useState(null)
  const query = useQuery({ queryKey: ['accounts', 'month', month, 'one', propertyId], queryFn: () => accountsApi.month(month, propertyId), enabled: Boolean(month) })
  if (!month) return <EmptyState title="Choose a month" action={<Link to="/accounts/month" className="font-semibold text-brand">Month end</Link>} />
  if (query.isLoading) return <TableSkeleton rows={6} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const d = query.data
  const f = d.figures
  const ended = d.phase === 'ENDED'
  const locked = d.status !== 'OPEN'
  const actions = !ended ? [] : accountant ? { OPEN: d.must.length ? [] : ['send'], SENT: ['take-back'], CLOSED: [] }[d.status] : { OPEN: [], SENT: ['approve', 'send-back'], CLOSED: ['reopen'] }[d.status]
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <PageHeader title={d.property.name} description={monthLabel(d.month)} breadcrumb={<Link to={`/accounts/month?month=${d.month}`} className="hover:text-brand">Month end</Link>} />
      <Before d={d} />
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-2"><p className="text-sm text-ink-600">Left after expenses</p>{ended ? <Badge tone={STATUS[d.status][1]}>{STATUS[d.status][0]}</Badge> : null}</div>
        <p className={cx('font-display text-3xl', f.left < 0 ? 'text-danger' : 'text-ink-950')}>{money(f.left)}</p>
        <div className="mt-4"><ExcelButton month={d.month} propertyId={propertyId} /></div>
      </Card>

      {d.changed.length ? (
        <Card className="border-danger/40 p-4 text-sm">
          <p className="font-semibold text-danger">Changed after it was sent</p>
          <ul className="mt-1 grid gap-1">{d.changed.map((c) => <li key={c.kind}>{CHANGED[c.kind]}: {money(c.before)} then, {money(c.now)} now</li>)}</ul>
        </Card>
      ) : null}
      {ended && d.must.length ? <Part title={accountant ? 'Do this first' : 'Not ready yet'}><Left items={d.must} month={d.month} /></Part> : null}
      {ended && d.look.length ? <Part title={locked ? 'Still open when it was sent' : 'Worth a look'} note={locked ? null : 'These do not stop the month from being sent. The owner sees them.'}><Left items={d.look} month={d.month} /></Part> : null}
      {ended && !locked && !d.must.length && !d.look.length ? <p className="flex items-center gap-2 rounded-xl border border-success/40 p-4 text-sm text-success"><CheckCircle2 size={18} aria-hidden="true" /> Everything is checked.</p> : null}
      {actions.length ? <div className="flex flex-wrap gap-2">{actions.map((a, i) => <Button key={a} className="flex-1" variant={i || ['take-back', 'reopen'].includes(a) ? 'secondary' : 'primary'} onClick={() => setStep(a)}>{STEP[a].title}</Button>)}</div> : null}

      <Part title="Income and expenses" note="Money counts in the month it came in or went out. Security and advances are residents’ money, so they are income only when used for rent or kept.">
        <Row label="Rent received" value={f.rent.total} />
        {f.rent.older ? <Row sub label="for older months" value={f.rent.older} /> : null}
        {f.rent.later ? <Row sub label="for later months" value={f.rent.later} /> : null}
        {f.kept.security ? <Row label="Security kept" value={f.kept.security} /> : null}
        {f.kept.booking ? <Row label="Booking money kept" value={f.kept.booking} /> : null}
        <Row strong label="Income" value={f.income} />
        {f.spent.categories.map((c) => <OpenTotal key={c.category} onClick={() => setOpen(c.category)}><Row label={words(c.category)} value={-c.total} /></OpenTotal>)}
        {open ? <ExpenseBreakdown title={words(open)} queryKey={[d.month, propertyId, open]} load={() => accountsApi.monthExport(d.month, { propertyId }).then((x) => x.expenses.filter((e) => e.category === open))} onClose={() => setOpen(null)} /> : null}
        <Row strong label="Expenses" value={-f.spent.total} />
        <Row strong label="Left" value={f.left} />
      </Part>
      <Part title={`Rent bills of ${monthLabel(d.month)}`} note={locked && d.now.bills.received !== f.bills.received ? `By now ${money(d.now.bills.received)} has come in and ${money(d.now.bills.left)} is still to come.` : null}>
        <Row label={`Asked from ${many(f.bills.count, 'resident')}`} value={f.bills.asked} />
        <Row label="Received" value={f.bills.received} />
        <Row strong label={f.bills.unpaid ? `Still to come from ${f.bills.unpaid}` : 'Still to come'} value={f.bills.left} />
      </Part>
      <Part title="How the money moved">
        {Object.entries(f.moved.in).map(([w, v]) => <Row key={`in${w}`} label={`In: ${WAY[w]}`} value={v} />)}
        {Object.entries(f.moved.out).map(([w, v]) => <Row key={`out${w}`} label={`Out: ${WAY[w]}`} value={-v} />)}
        <Row strong label="In minus out" value={[...Object.values(f.moved.in), ...Object.values(f.moved.out).map((v) => -v)].reduce((t, v) => t + v, 0)} />
      </Part>
      <Held title="Security" pot={f.security} />
      {Object.values(f.advance).some(Boolean) ? <Held title="Advance rent" pot={f.advance} kept={false} /> : null}
      {Object.values(f.booking).some(Boolean) ? <Held title="Booking money" pot={f.booking} /> : null}
      <Part title={`Salaries of ${monthLabel(d.month)}`} note={f.salaries.notMade ? `Not made for ${many(f.salaries.notMade, 'employee')}.` : 'A salary paid in the next month is an expense of that month.'}>
        <Row label={many(f.salaries.people, 'employee')} value={f.salaries.total} /><Row label="Paid" value={f.salaries.paid} /><Row strong label="Still to pay" value={f.salaries.toPay} />
      </Part>
      {d.history.length ? (
        <Part title="What happened">
          <ul className="divide-y divide-line">{d.history.map((h) => <li key={h.at} className="py-2.5 text-sm"><p className="font-medium text-ink-950">{DONE[h.what]}</p><p className="break-words text-ink-600">{[h.byName, formatDateTime(h.at), h.note].filter(Boolean).join(' · ')}</p></li>)}</ul>
        </Part>
      ) : null}
      {step ? <StepForm step={step} month={d.month} properties={[d.property]} onClose={() => setStep(null)} /> : null}
    </div>
  )
}
