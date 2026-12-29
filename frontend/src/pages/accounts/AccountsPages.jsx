import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { Banknote, CalendarCheck, CheckCircle2, Landmark, SearchX, CircleHelp, Copy, FileText, Hash, Receipt } from 'lucide-react'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, TableSkeleton } from '../../components/ui'
import { Greeting, Line, Panel, Stat } from '../../components/dashboard/parts'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { PrivateFileLink } from '../../components/docs/PrivateFile'
import { QuestionThread, useAccountsRefresh, WriteBox } from '../../components/accounts/QuestionThread'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { ROLES } from '../../config/permissions'
import { formatDate, formatDateTime, formatINR, nameOf } from '../../utils/format'
import { expenseWords as words } from '../../utils/expenses'
import { monthLabel, todayIndia } from '../../utils/dates'
import { asArray } from '../../utils/collections'

const FLAG = {
  NO_BILL: ['No bill', 'warning'], NO_REFERENCE: ['No transaction number', 'warning'], NO_PAYER: ['Payer not written', 'warning'], TWICE: ['Maybe entered twice', 'danger'],
}
const SHOW = [
  ['LEFT', 'Left to check'], ['ALL', 'All'], ['CHECKED', 'Checked'], ['QUESTION', 'With a question'], ['NO_BILL', 'No bill'],
  ['NO_REFERENCE', 'No transaction number'], ['NO_PAYER', 'Payer not written'], ['TWICE', 'Maybe entered twice'], ['VOIDED', 'Voided'],
]
const typeOf = (e) => (e.category === 'OTHER' && e.otherType ? e.otherType : words(e.category))
export const useIsAccountant = () => useAuthStore((s) => s.user?.role === ROLES.ACCOUNTANT)

// This month and the eleven before it.
const months = () => {
  const [y, m] = todayIndia().split('-').map(Number)
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7))
}
export const MonthSelect = ({ value, onChange }) => (
  <Select aria-label="Month" className="sm:!w-auto" value={value} onChange={(e) => onChange(e.target.value)}>
    {months().map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
  </Select>
)
export const useMonth = () => {
  const [params, setParams] = useSearchParams()
  const month = params.get('month') || todayIndia().slice(0, 7)
  const put = (changes) => setParams((old) => { const next = new URLSearchParams(old); Object.entries(changes).forEach(([k, v]) => next.set(k, v)); return next }, { replace: true })
  return { params, month, put }
}

const ddmmyyyy = (day) => day.split('-').reverse().join('/')
export const OnlyLooking = ({ startsOn, what = 'Checks' }) => <p className="rounded-xl border border-line bg-card p-4 text-sm text-ink-600">{what} start{what === 'Checks' ? '' : 's'} on {ddmmyyyy(startsOn)}. {what === 'Checks' ? 'Older expenses are only for looking.' : 'Older months stay as they are.'}</p>

export function AccountsHomePage() {
  const user = useAuthStore((s) => s.user)
  const accountant = useIsAccountant()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const { month, put } = useMonth()
  const query = useQuery({ queryKey: ['accounts', 'home', month, propertyId], queryFn: () => accountsApi.home({ month, ...(propertyId ? { propertyId } : {}) }), placeholderData: keepPreviousData })
  const d = query.data
  const list = (show) => `/accounts/expenses?month=${month}&show=${show}`
  const pick = <MonthSelect value={month} onChange={(m) => put({ month: m })} />
  return (
    <div className="grid gap-4 sm:gap-5">
      {accountant
        ? <Greeting name={String(user?.name || '').split(' ')[0]} subtitle="What is checked and what is left.">{pick}</Greeting>
        : <PageHeader title="Accounts check" description="What the accountant has checked, and what is still open." actions={pick} />}
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {d ? (
        <>
          {d.month < d.startsOn.slice(0, 7) ? <OnlyLooking startsOn={d.startsOn} /> : null}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {d.month < d.startsOn.slice(0, 7)
              ? <Stat icon={Receipt} tone="orange" label="Expenses" value={d.expenses.all.count} hint={formatINR(d.expenses.all.amount)} to={list('ALL')} />
              : <Stat icon={Receipt} tone="orange" label="Expenses left" value={d.expenses.left.count} hint={formatINR(d.expenses.left.amount)} to={list('LEFT')} />}
            <Stat icon={CheckCircle2} tone="green" label="Checked" value={d.expenses.checked.count} hint={`of ${d.expenses.all.count} · ${formatINR(d.expenses.checked.amount)}`} to={list('CHECKED')} />
            <Stat icon={CircleHelp} tone="blue" label="Questions waiting" value={d.questions.open} hint={`${d.questions.answered} answered`} to="/account-questions" />
            <Stat icon={Banknote} tone="teal" label="Cash with managers" value={formatINR(d.cash.inHand)} hint={d.cash.due ? `${d.cash.due} to count` : 'Counted this week'} to="/accounts/cash" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title={`To look at · ${monthLabel(d.month)}`}>
              <ul>
                <Line to={list('TWICE')} icon={Copy} tone="red" title="Maybe entered twice" sub="Same day, type and amount" value={d.expenses.twice} />
                <Line to={list('NO_BILL')} icon={FileText} tone="orange" title="No bill" sub="₹500 or more" value={d.expenses.noBill} />
                <Line to={list('NO_REFERENCE')} icon={Hash} tone="orange" title="No transaction number" sub="Paid online" value={d.expenses.noReference} />
                <Line to={list('NO_PAYER')} icon={CircleHelp} tone="orange" title="Payer not written" sub="Who paid is missing" value={d.expenses.noPayer} />
              </ul>
            </Panel>
            <Panel title="Bank" to={`/accounts/bank?month=${month}`}>
              {d.bank?.uploaded ? (
                <ul>
                  <Line to={`/accounts/bank?month=${month}&show=LEFT`} icon={Landmark} tone="orange" title="Bank lines left to match" sub={formatINR(d.bank.left.amount)} value={d.bank.left.count} />
                  <Line to={`/accounts/bank?month=${month}&show=NOT_IN_BANK`} icon={SearchX} tone="blue" title="In the app, not in the bank" sub={formatINR(d.bank.notInBank.amount)} value={d.bank.notInBank.count} />
                </ul>
              ) : <p className="text-sm text-ink-600">{d.bank ? `No bank statement for ${monthLabel(d.month)} yet.` : accountant ? 'The owner has not added a bank account yet.' : 'Add your bank accounts to match the statement.'}</p>}
            </Panel>
            {d.closing ? (
              <Panel title="Month end" to="/accounts/month">
                <ul>
                  {!accountant && d.closing.waiting ? <Line to={`/accounts/month?month=${d.closing.waitingMonth}`} icon={CalendarCheck} tone="orange" title="Waiting for your approval" sub={monthLabel(d.closing.waitingMonth)} value={d.closing.waiting} /> : null}
                  <Line to={`/accounts/month?month=${d.closing.month}`} icon={CalendarCheck} tone="green" title={`${monthLabel(d.closing.month)} closed`} sub={d.closing.sent ? `${d.closing.sent} waiting for approval` : 'Properties'} value={`${d.closing.closed} of ${d.closing.properties}`} />
                </ul>
              </Panel>
            ) : null}
            <Panel title="Cash" to="/accounts/cash">
              <ul>
                <Line icon={Banknote} tone="teal" title="Managers whose cash is counted" value={d.cash.people} />
                <Line icon={Banknote} tone="red" title="Did not match last time" value={d.cash.different} />
              </ul>
              {d.cash.notStarted ? <p className="mt-2 text-sm text-ink-600">{accountant ? `The owner has not started counting for ${d.cash.notStarted} manager${d.cash.notStarted > 1 ? 's' : ''}.` : <>Not started for {d.cash.notStarted} manager{d.cash.notStarted > 1 ? 's' : ''}. <Link to="/cash" className="font-semibold text-brand hover:underline">Start in Cash</Link></>}</p> : null}
            </Panel>
          </div>
          {accountant && !d.properties.length ? <EmptyState title="No property yet" description="Ask the owner to choose the properties you should check." /> : null}
        </>
      ) : null}
    </div>
  )
}

export function AccountExpensesPage() {
  const accountant = useIsAccountant()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const { params, month, put } = useMonth()
  const show = params.get('show') || 'LEFT'
  const [picked, setPicked] = useState([])
  const refresh = useAccountsRefresh()
  const query = useQuery({ queryKey: ['accounts', 'expenses', month, propertyId, show], queryFn: () => accountsApi.expenses({ month, show, ...(propertyId ? { propertyId } : {}) }) })
  const rows = asArray(query.data?.expenses)
  const open = rows.filter((e) => e.status === 'ACTIVE' && !e.checked && !e.viewOnly)
  const chosen = open.filter((e) => picked.includes(e._id))
  const change = (changes) => { setPicked([]); put(changes) }
  const check = useMutation({
    mutationFn: () => accountsApi.check(chosen.map((e) => ({ id: e._id, version: e.version }))),
    onSuccess: (r) => { toast.success(r.changed ? `${r.checked} marked as right. ${r.changed} changed just now, look again.` : `${r.checked} marked as right.`); setPicked([]) },
    onError: (e) => toast.error(e.message),
    onSettled: refresh,
  })
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Expenses to check" description={query.data ? `${query.data.totals.checked.count} of ${query.data.totals.all.count} checked in ${monthLabel(query.data.month)}` : undefined} />
      <div className="mb-4 flex flex-wrap gap-2">
        <MonthSelect value={month} onChange={(m) => change({ month: m })} />
        <Select aria-label="Show" className="!w-auto" value={show} onChange={(e) => change({ show: e.target.value })}>{SHOW.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select>
        {accountant && open.length > 1 ? <Button variant="ghost" onClick={() => setPicked(chosen.length === open.length ? [] : open.map((e) => e._id))}>{chosen.length === open.length ? 'Choose none' : 'Choose all'}</Button> : null}
      </div>
      {rows.some((e) => e.viewOnly) ? <div className="mb-4"><OnlyLooking startsOn={query.data.startsOn} /></div> : null}
      {query.isLoading ? <TableSkeleton rows={5} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !rows.length ? <EmptyState title="Nothing here" description={show === 'LEFT' ? 'Everything in this month is checked.' : 'No expense matches this choice.'} /> : null}
      <ul className="grid gap-2.5">
        {rows.map((e) => (
          <li key={e._id}>
            <Card className="flex items-stretch">
              {accountant && e.status === 'ACTIVE' && !e.checked && !e.viewOnly ? (
                <label className="flex w-12 shrink-0 cursor-pointer items-center justify-center border-r border-line">
                  <input type="checkbox" className="h-5 w-5 accent-[var(--color-brand)]" aria-label={`Choose ${typeOf(e)} ${formatINR(e.amount)}`} checked={picked.includes(e._id)} onChange={(ev) => setPicked(ev.target.checked ? [...picked, e._id] : picked.filter((x) => x !== e._id))} />
                </label>
              ) : null}
              <Link to={`/accounts/expenses/${e._id}`} className="grid min-w-0 flex-1 gap-1 p-3.5 hover:bg-ink-50">
                <span className="flex items-baseline justify-between gap-3"><span className="truncate font-semibold text-ink-950">{typeOf(e)}</span><span className="shrink-0 font-semibold text-ink-950">{formatINR(e.amount)}</span></span>
                <span className="truncate text-sm text-ink-600">{formatDate(e.expenseDate)} · {words(e.paymentMethod)} · {e.paidByName || 'Payer not written'}</span>
                <span className="truncate text-xs text-ink-600">{[nameOf(e.property), e.paidTo].filter(Boolean).join(' · ')}</span>
                {e.checked || e.changedAfterCheck || e.question || e.flags.length || e.status === 'VOIDED' ? (
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {e.status === 'VOIDED' ? <Badge tone="danger">Voided</Badge> : null}
                    {e.checked ? <Badge tone="success">Checked</Badge> : null}
                    {e.changedAfterCheck ? <Badge tone="danger">Changed after check</Badge> : null}
                    {e.question ? <Badge tone="info">{e.question === 'OPEN' ? 'Question sent' : 'Answered'}</Badge> : null}
                    {e.flags.map((f) => <Badge key={f} tone={FLAG[f][1]}>{FLAG[f][0]}</Badge>)}
                  </span>
                ) : null}
              </Link>
            </Card>
          </li>
        ))}
      </ul>
      {chosen.length ? (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 mt-4 bg-paper/95 py-3 backdrop-blur lg:bottom-0">
          <Button size="lg" className="w-full" loading={check.isPending} onClick={() => check.mutate()}>Mark {chosen.length} as right · {formatINR(chosen.reduce((t, e) => t + e.amount, 0))}</Button>
        </div>
      ) : null}
    </div>
  )
}

const Fact = ({ label, children }) => <div className="flex justify-between gap-6 border-b border-line py-2.5 text-sm last:border-0"><span className="shrink-0 text-ink-600">{label}</span><span className="min-w-0 break-words text-right font-medium text-ink-950">{children || '—'}</span></div>

export function AccountExpensePage() {
  const { expenseId } = useParams()
  const accountant = useIsAccountant()
  const [asking, setAsking] = useState(false)
  const refresh = useAccountsRefresh()
  const query = useQuery({ queryKey: ['accounts', 'expense', expenseId], queryFn: () => accountsApi.expense(expenseId) })
  const e = query.data
  const act = useMutation({
    mutationFn: (undo) => (undo ? accountsApi.uncheck(expenseId) : accountsApi.check([{ id: expenseId, version: e.version }])),
    onSuccess: (_d, undo) => toast.success(undo ? 'Taken back.' : 'Marked as right.'),
    onError: (err) => toast.error(err.message),
    onSettled: refresh,
  })
  if (query.isLoading) return <TableSkeleton rows={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const active = e.status === 'ACTIVE'
  const going = e.questions.some((q) => q.status !== 'CLOSED')
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <PageHeader title={typeOf(e)} breadcrumb={<Link to="/accounts/expenses" className="hover:text-brand">Expenses to check</Link>} />
      <Card className="p-5 sm:p-6">
        <p className="font-display text-3xl text-ink-950">{formatINR(e.amount)}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {!active ? <Badge tone="danger">Voided</Badge> : null}
          {e.flags.map((f) => <Badge key={f} tone={FLAG[f][1]}>{FLAG[f][0]}</Badge>)}
        </div>
        <div className="mt-3">
          <Fact label="Date">{formatDate(e.expenseDate)}</Fact>
          <Fact label="Property">{nameOf(e.property)}</Fact>
          <Fact label="Payment method">{words(e.paymentMethod)}</Fact>
          <Fact label={e.paymentMethod === 'CASH' ? 'Cash spent by' : 'Paid by'}>{e.paidByName}</Fact>
          <Fact label="Transaction number">{e.reference}</Fact>
          <Fact label="Paid to / where">{e.paidTo}</Fact>
          <Fact label="Description">{e.description}</Fact>
          <Fact label="Added by">{e.recordedBy?.name} · {formatDateTime(e.createdAt)}</Fact>
          <Fact label="Bill">{e.hasBill ? <PrivateFileLink href={accountsApi.billUrl(e._id)} className="font-semibold text-brand hover:underline">Open the bill</PrivateFileLink> : 'Not attached'}</Fact>
          {!active ? <Fact label="Why voided">{e.voidReason}</Fact> : null}
        </div>
        {e.history?.length ? <p className="mt-3 text-sm text-ink-600">Changed {e.history.length} time{e.history.length > 1 ? 's' : ''}, last by {e.history.at(-1).byName} on {formatDateTime(e.history.at(-1).at)}.</p> : null}
      </Card>
      {e.checked ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-success/40 p-4">
          <p className="text-sm text-success">✓ Checked by {e.checked.byName} · {formatDateTime(e.checked.at)}</p>
          {accountant ? <Button size="sm" variant="ghost" loading={act.isPending} onClick={() => act.mutate(true)}>Take back</Button> : null}
        </Card>
      ) : null}
      {e.changedAfterCheck ? <p className="rounded-xl border border-warning/40 p-4 text-sm text-warning">This entry was changed after it was checked. Look at it again.</p> : null}
      {accountant && active && !e.checked && e.viewOnly ? <p className="rounded-xl border border-line bg-card p-4 text-sm text-ink-600">This expense is from before the checks started, so it is only for looking.</p> : null}
      {accountant && active && !e.checked && !e.viewOnly ? (
        <Card className="grid gap-3 p-4 sm:p-5">
          {asking ? <WriteBox id="ask" label={`Question for ${e.recordedBy?.name || 'the owner'}`} button="Send question" onSend={(text) => accountsApi.ask({ kind: 'EXPENSE', expenseId, text })} onDone={() => setAsking(false)} /> : (
            <div className="flex flex-wrap gap-2">
              <Button className="flex-1" loading={act.isPending} onClick={() => act.mutate(false)}>This is right</Button>
              {going ? null : <Button className="flex-1" variant="secondary" onClick={() => setAsking(true)}>Ask a question</Button>}
            </div>
          )}
        </Card>
      ) : null}
      {e.questions.map((q) => <Card key={q._id} className="p-4 sm:p-5"><QuestionThread question={q} /></Card>)}
    </div>
  )
}

const Difference = ({ value }) => (value ? <span className="font-semibold text-danger">{formatINR(Math.abs(value))} {value < 0 ? 'less' : 'more'}</span> : <span className="font-semibold text-success">Matches</span>)

export function AccountCashPage() {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({ queryKey: ['accounts', 'cash', propertyId], queryFn: () => accountsApi.cash(propertyId ? { propertyId } : {}) })
  const people = asArray(query.data)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Cash with managers" description="Count each manager’s cash once a week and write what you found." />
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !people.length ? <EmptyState title="No managers here" /> : null}
      <div className="grid gap-3">
        {people.map((p) => (
          <Card key={p.user._id} className="p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium text-ink-950">{p.user.name}{p.user.active ? '' : ' (login closed)'}</p>
                {p.start ? <p className="mt-1 font-display text-2xl text-ink-950">{formatINR(p.inHand)}</p> : <p className="mt-1 text-sm text-ink-600">The owner has not started counting this cash.</p>}
                {p.last ? <p className="mt-1 text-sm text-ink-600">Counted {formatDate(p.last.day)}: <Difference value={p.last.difference} /></p> : p.start ? <p className="mt-1 text-sm text-ink-600">Not counted yet</p> : null}
              </div>
              {p.start ? <span className="flex items-center gap-2">{p.due ? <Badge tone="warning">Count now</Badge> : null}<Link to={`/accounts/cash/${p.user._id}`}><Button size="sm">Open</Button></Link></span> : null}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}

function CountForm({ book, onClose }) {
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const refresh = useAccountsRefresh()
  const save = useMutation({
    mutationFn: () => accountsApi.count(book.user._id, { counted: Number(counted), note: note.trim() }),
    onSuccess: () => { toast.success('Saved.'); refresh(); onClose() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const good = counted !== '' && Number.isInteger(Number(counted)) && Number(counted) >= 0
  return (
    <Modal open title={`Count cash: ${book.user.name}`} onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <p className="text-sm text-ink-600">The app says {formatINR(book.inHand)}.{book.waiting ? ` ${formatINR(book.waiting)} of it was given to the owner, who has not confirmed it yet.` : ''}</p>
        <Field label="Cash you counted (₹)" htmlFor="counted" required><Input id="counted" type="number" inputMode="numeric" min={0} step="1" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
        {good ? <p className="text-sm">Result: <Difference value={Number(counted) - book.inHand} /></p> : null}
        <Field label="Note (optional)" htmlFor="count-note"><Input id="count-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <p className="text-xs text-ink-600">The count is only written down. The cash book itself does not change. If it does not match, the manager and the owner are told.</p>
        <Button type="submit" loading={save.isPending} disabled={!good}>Save count</Button>
      </form>
    </Modal>
  )
}

const KIND = { RENT: 'Rent', SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money', EXPENSE: 'Expense', SECURITY_BACK: 'Security given back', ADVANCE_BACK: 'Advance given back', BOOKING_BACK: 'Booking money given back', HANDED_OVER: 'Handed over' }
const Figure = ({ label, value }) => <div><p className="text-xs text-ink-600">{label}</p><p className="font-semibold text-ink-950">{formatINR(value)}</p></div>

export function AccountCashPersonPage() {
  const { userId } = useParams()
  const accountant = useIsAccountant()
  const [open, setOpen] = useState(null)
  const query = useQuery({ queryKey: ['accounts', 'cash', 'person', userId], queryFn: () => accountsApi.cashOf(userId) })
  if (query.isLoading) return <TableSkeleton rows={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const book = query.data
  const crumb = <Link to="/accounts/cash" className="hover:text-brand">Cash with managers</Link>
  if (!book.start) return <div className="mx-auto max-w-3xl"><PageHeader title={book.user.name} breadcrumb={crumb} /><EmptyState title="Not started yet" description="The owner has to start counting this manager’s cash first." /></div>
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Cash: ${book.user.name}`} breadcrumb={crumb} actions={accountant ? <Button onClick={() => setOpen('count')}>Count cash</Button> : null} />
      <div className="grid gap-4">
        <Card className="p-5 sm:p-6">
          <p className="text-sm text-ink-600">Should be in hand now</p>
          <p className="font-display text-3xl text-ink-950">{formatINR(book.inHand)}</p>
          {book.waiting ? <p className="text-sm text-warning">{formatINR(book.waiting)} of it was given to the owner and waits to be confirmed</p> : null}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-4">
            <Figure label={`Held on ${formatDate(book.start.from)}`} value={book.start.amount} />
            <Figure label="Taken" value={book.taken} />
            <Figure label="Spent or given back" value={book.spent} />
            <Figure label="Handed over" value={book.handed} />
          </div>
        </Card>
        <Counts counts={book.counts} />
        {accountant && open !== 'ask' && !book.questions.some((q) => q.status !== 'CLOSED') ? <div><Button variant="secondary" onClick={() => setOpen('ask')}>Ask about this cash</Button></div> : null}
        {open === 'ask' ? <Card className="p-4 sm:p-5"><WriteBox id="ask-cash" label={`Question for ${book.user.name}`} button="Send question" onSend={(text) => accountsApi.ask({ kind: 'CASH', userId, text })} onDone={() => setOpen(null)} /></Card> : null}
        {book.questions.map((q) => <Card key={q._id} className="p-4 sm:p-5"><QuestionThread question={q} /></Card>)}
        <DataTable
          rows={book.entries.map((e, i) => ({ ...e, _id: `e${i}` }))}
          emptyTitle="No cash entries yet"
          columns={[
            { key: 'kind', header: 'What', render: (e) => KIND[e.kind] },
            { key: 'about', header: 'About', phone: 'sub', render: (e) => e.about || '—' },
            { key: 'day', header: 'Day', phone: 'sub', render: (e) => formatDate(e.day) },
            { key: 'amount', header: 'Amount', phone: 'value', render: (e) => <span className={e.amount < 0 ? 'font-semibold text-danger' : 'font-semibold text-success'}>{e.amount < 0 ? '−' : '+'} {formatINR(Math.abs(e.amount))}</span> },
          ]}
        />
        {book.more ? <p className="text-sm text-ink-600">{book.more} older entries are counted but not shown.</p> : null}
      </div>
      {open === 'count' ? <CountForm book={book} onClose={() => setOpen(null)} /> : null}
    </div>
  )
}

// What the accountant counted, newest first. Also on the manager's own cash page.
export function Counts({ counts }) {
  if (!counts?.length) return null
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-display text-lg text-ink-950">Counted by the accountant</h2>
      <ul className="mt-2 divide-y divide-line">
        {counts.map((c) => (
          <li key={c._id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium text-ink-950">{formatINR(c.counted)} counted · app said {formatINR(c.expected)}</p>
              <p className="break-words text-ink-600">{[formatDateTime(c.at), c.byName, c.note].filter(Boolean).join(' · ')}</p>
            </div>
            <Difference value={c.difference} />
          </li>
        ))}
      </ul>
    </Card>
  )
}

// Something that is not in the app at all, such as a bank charge nobody entered.
function AskForm({ onClose }) {
  const home = useQuery({ queryKey: ['accounts', 'home', '', ''], queryFn: () => accountsApi.home({}) })
  const properties = asArray(home.data?.properties)
  const [propertyId, setPropertyId] = useState('')
  const [userId, setUserId] = useState('')
  const place = propertyId || (properties.length === 1 ? properties[0]._id : '')
  const people = useQuery({ queryKey: ['accounts', 'people', place], queryFn: () => accountsApi.people({ propertyId: place }), enabled: Boolean(place) })
  return (
    <Modal open title="Ask a question" onClose={onClose}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">For something missing or unclear. About one expense or bank line, open it and ask there.</p>
        <Field label="Property" htmlFor="ask-property" required><Select id="ask-property" value={place} onChange={(e) => { setPropertyId(e.target.value); setUserId('') }}><option value="">Select</option>{properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select></Field>
        <Field label="Who should answer" htmlFor="ask-who"><Select id="ask-who" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">The owner</option>{asArray(people.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select></Field>
        {place ? <WriteBox id="ask-text" label="Question" button="Send question" onSend={(text) => accountsApi.ask({ kind: 'OTHER', propertyId: place, ...(userId ? { userId } : {}), text })} onDone={onClose} /> : null}
      </div>
    </Modal>
  )
}

export function AccountQuestionsPage() {
  const user = useAuthStore((s) => s.user)
  const accountant = useIsAccountant()
  const [status, setStatus] = useState('')
  const [asking, setAsking] = useState(false)
  const query = useQuery({ queryKey: ['accounts', 'questions', status], queryFn: () => accountsApi.questions(status ? { status } : {}) })
  const rows = asArray(query.data?.questions)
  const link = (q) => (q.kind === 'EXPENSE' ? (accountant ? `/accounts/expenses/${q.entry}` : `/expenses/${q.entry}`) : q.kind === 'CASH' ? (accountant ? `/accounts/cash/${q.to}` : user.role === ROLES.PROPERTY_MANAGER ? '/cash' : `/cash/${q.to}`) : q.kind === 'BANK' && user.role !== ROLES.PROPERTY_MANAGER ? `/accounts/bank/${q.entry}` : null)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={accountant ? 'My questions' : 'Accountant’s questions'} description={accountant ? 'What you asked, and what came back.' : 'Answer here. The accountant settles each one.'} actions={accountant ? <Button onClick={() => setAsking(true)}>Ask</Button> : null} />
      <Select aria-label="Show" className="mb-4 !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">Not settled</option><option value="OPEN">Waiting for an answer</option><option value="ANSWERED">Answered</option><option value="CLOSED">Settled</option>
      </Select>
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !rows.length ? <EmptyState title="No questions here" /> : null}
      <div className="grid gap-3">
        {rows.map((q) => (
          <Card key={q._id} className="grid gap-3 p-4 sm:p-5">
            <div>
              <p className="font-semibold text-ink-950 first-letter:uppercase">{q.about}</p>
              <p className="text-sm text-ink-600">{[q.property?.name, `asked ${formatDate(q.createdAt)}`].filter(Boolean).join(' · ')}{link(q) ? <> · <Link to={link(q)} className="font-semibold text-brand hover:underline">Open</Link></> : null}</p>
            </div>
            <QuestionThread question={q} />
          </Card>
        ))}
      </div>
      {asking ? <AskForm onClose={() => setAsking(false)} /> : null}
    </div>
  )
}
