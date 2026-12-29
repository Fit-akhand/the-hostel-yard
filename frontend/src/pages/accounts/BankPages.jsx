import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, CircleHelp, SearchX, Upload, Plus } from 'lucide-react'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, TableSkeleton } from '../../components/ui'
import { Stat } from '../../components/dashboard/parts'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { QuestionThread, useAccountsRefresh, WriteBox } from '../../components/accounts/QuestionThread'
import { toast } from '../../store/toastStore'
import { usePropertyStore } from '../../store/propertyStore'
import { cx, formatDate, formatDateTime, formatINR } from '../../utils/format'
import { expenseWords as words } from '../../utils/expenses'
import { monthLabel } from '../../utils/dates'
import { asArray } from '../../utils/collections'
import { rememberWords, statementLines, statementRows, wordsOn } from '../../utils/bankStatement'
import { MonthSelect, OnlyLooking, useIsAccountant, useMonth } from './AccountsPages'

const money = (n) => formatINR(n, { decimals: !Number.isInteger(n) })
const KIND = { RENT: 'Rent', SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money', EXPENSE: 'Expense', SECURITY_BACK: 'Security given back', ADVANCE_BACK: 'Advance given back', BOOKING_BACK: 'Booking money given back' }
const REASON = {
  CASH_DEPOSITED: 'Cash put in the bank', CASH_TAKEN: 'Cash taken from the bank', OWN_ACCOUNTS: 'Between own accounts', OWNER_MONEY: 'Owner’s own money',
  MONEY_BACK: 'Money that came back', BANK_CHARGE: 'Bank charge', INTEREST: 'Bank interest', NOT_HOSTEL: 'Not of the hostel', OTHER: 'Something else',
}
const STATE = { MATCHED: ['In the app', 'success'], DIFFERENT: ['Amount differs', 'danger'], EXPLAINED: ['Explained', 'info'], MISSING: ['Not in the app', 'warning'] }
const SHOW = [['LEFT', 'Left to match'], ['ALL', 'All'], ['IN', 'Money in'], ['OUT', 'Money out'], ['MATCHED', 'In the app'], ['EXPLAINED', 'Explained'], ['QUESTION', 'With a question'], ['NOT_IN_BANK', 'In the app, not in the bank']]

// "milk · Dairy": what an entry of the app is.
const aboutOf = (e) => (e.kind === 'EXPENSE' && e.type ? [words(e.type), e.about.split(' · ').slice(1).join(' · ')].filter(Boolean).join(' · ') : [KIND[e.kind], e.about].filter(Boolean).join(' · '))
const EntryText = ({ entry: e }) => (
  <span className="min-w-0 flex-1">
    <span className="block break-words text-sm font-medium text-ink-950">{aboutOf(e)}</span>
    <span className="block break-words text-xs text-ink-600">{[formatDate(e.day), e.property, e.reference, e.waiting ? 'waiting to be verified' : ''].filter(Boolean).join(' · ')}</span>
  </span>
)
const Amount = ({ line, className }) => <span className={cx('shrink-0 font-semibold', line.direction === 'IN' ? 'text-success' : 'text-danger', className)}>{line.direction === 'IN' ? '+' : '−'} {money(line.amount)}</span>

function AccountsForm({ accounts, onClose }) {
  const [name, setName] = useState('')
  const refresh = useAccountsRefresh()
  const options = { onError: (e) => toast.error(e.errors?.[0]?.message || e.message) }
  const add = useMutation({ mutationFn: () => accountsApi.addBankAccount({ name: name.trim() }), onSuccess: () => { toast.success('Bank account added.'); setName(''); refresh() }, ...options })
  const change = useMutation({ mutationFn: (a) => accountsApi.updateBankAccount(a._id, { active: !a.active }), onSuccess: refresh, ...options })
  return (
    <Modal open title="Bank accounts" onClose={onClose}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">Add each account the hostel’s money comes into or goes out of. Give it a name only, not the account number.</p>
        {accounts.length ? (
          <ul className="divide-y divide-line">
            {accounts.map((a) => (
              <li key={a._id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0 break-words font-medium text-ink-950">{a.name}{a.active ? '' : ' (switched off)'}</span>
                <Button size="sm" variant="ghost" loading={change.isPending && change.variables?._id === a._id} onClick={() => change.mutate(a)}>{a.active ? 'Switch off' : 'Switch on'}</Button>
              </li>
            ))}
          </ul>
        ) : null}
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
          <Field label="New account" htmlFor="bank-name" hint="Such as “HDFC main” or “SBI security”"><Input id="bank-name" value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} /></Field>
          <Button type="submit" loading={add.isPending} disabled={name.trim().length < 2}>Add account</Button>
        </form>
      </div>
    </Modal>
  )
}

function StatementForm({ accounts, onClose, onSaved }) {
  const [accountId, setAccountId] = useState(accounts.length === 1 ? accounts[0]._id : '')
  const [read, setRead] = useState(null)
  const [error, setError] = useState('')
  const refresh = useAccountsRefresh()
  const save = useMutation({
    mutationFn: () => accountsApi.saveStatement({ accountId, lines: read.lines.map(({ words: _words, ...l }) => l) }),
    onSuccess: (r) => {
      rememberWords(read.lines)
      toast.success(`${r.added} new line${r.added === 1 ? '' : 's'} read.${r.already ? ` ${r.already} were here already.` : ''}`)
      refresh()
      onSaved(r)
    },
    onError: (e) => setError(e.errors?.[0]?.message || e.message),
  })
  const choose = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setRead(null)
    try {
      const lines = statementLines(await statementRows(file))
      if (lines.length > 1000) throw new Error('This file has more than 1,000 lines. Choose a shorter period.')
      const days = lines.map((l) => l.day).sort()
      const total = (direction) => lines.filter((l) => l.direction === direction).reduce((t, l) => t + l.amount, 0)
      setRead({ name: file.name, lines, from: days[0], to: days.at(-1), in: Math.round(total('IN') * 100) / 100, out: Math.round(total('OUT') * 100) / 100 })
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <Modal open title="Read a bank statement" onClose={onClose}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">Download the statement from net banking as Excel or CSV. The file stays on this device: only the day, amount and transaction number of each line are saved. The bank’s own words are shown until you close the app.</p>
        <Field label="Bank account" htmlFor="st-account" required><Select id="st-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Select</option>{accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</Select></Field>
        <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line px-4 py-3 text-center text-sm font-semibold text-brand focus-within:ring-4 focus-within:ring-brand/10 hover:bg-ink-50">
          <Upload className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-all">{read ? read.name : 'Choose the file'}</span>
          <input type="file" className="sr-only" aria-label="Bank statement file" accept=".csv,.txt,.xls,.xlsx,text/csv" onChange={choose} />
        </label>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        {read ? (
          <div className="grid gap-1 rounded-xl bg-ink-50 p-4 text-sm">
            <p className="font-medium text-ink-950">{read.lines.length} lines, {formatDate(read.from)} to {formatDate(read.to)}</p>
            <p>Money in: <strong className="text-success">{money(read.in)}</strong></p>
            <p>Money out: <strong className="text-danger">{money(read.out)}</strong></p>
            <p className="text-ink-600">Compare these with the totals on the statement.</p>
          </div>
        ) : null}
        <Button loading={save.isPending} disabled={!read || !accountId} onClick={() => { setError(''); save.mutate() }}>Save and match</Button>
      </div>
    </Modal>
  )
}

export function AccountBankPage() {
  const accountant = useIsAccountant()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const { params, month, put } = useMonth()
  const show = params.get('show') || 'LEFT'
  const accountId = params.get('account') || ''
  const [open, setOpen] = useState(null)
  const [removing, setRemoving] = useState(null)
  const refresh = useAccountsRefresh()
  const other = show === 'NOT_IN_BANK'
  const query = useQuery({
    queryKey: ['accounts', 'bank', month, propertyId, accountId, other ? 'LEFT' : show],
    queryFn: () => accountsApi.bank({ month, show: other ? 'LEFT' : show, ...(propertyId ? { propertyId } : {}), ...(accountId ? { accountId } : {}) }),
  })
  const same = useMutation({
    mutationFn: (l) => accountsApi.linkBankLine(l._id, [l.maybe[0].key]),
    onSuccess: () => toast.success('Matched.'), onError: (e) => toast.error(e.message), onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: () => accountsApi.removeStatement(removing._id),
    onSuccess: () => { toast.success('Statement removed.'); setRemoving(null) }, onError: (e) => toast.error(e.message), onSettled: refresh,
  })
  const d = query.data
  const accounts = asArray(d?.accounts)
  const active = accounts.filter((a) => a.active)
  const nameOfAccount = (id) => accounts.find((a) => a._id === id)?.name
  const old = d && d.month < d.startsOn.slice(0, 7)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Bank" description="Every line of the bank statement, matched with the app." actions={active.length ? <Button onClick={() => setOpen('statement')}><Plus size={16} aria-hidden="true" /> Add statement</Button> : null} />
      <div className="mb-4 flex flex-wrap gap-2">
        <MonthSelect value={month} onChange={(m) => put({ month: m })} />
        <Select aria-label="Show" className="!w-auto max-w-full" value={show} onChange={(e) => put({ show: e.target.value })}>{SHOW.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select>
        {accounts.length > 1 ? <Select aria-label="Bank account" className="!w-auto max-w-full" value={accountId} onChange={(e) => put({ account: e.target.value })}><option value="">All bank accounts</option>{accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</Select> : null}
        {accountant || !d ? null : <Button variant="ghost" onClick={() => setOpen('accounts')}>Bank accounts</Button>}
      </div>
      {query.isLoading ? <TableSkeleton rows={5} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {d && !active.length ? (
        <EmptyState title="No bank account yet" description={accountant ? 'Ask the owner to add the bank accounts here first.' : 'Add the accounts the hostel’s money comes into, by name only.'} action={accountant ? null : <Button onClick={() => setOpen('accounts')}>Add a bank account</Button>} />
      ) : null}
      {d && active.length ? (
        <div className="grid gap-4">
          {old ? <OnlyLooking startsOn={d.startsOn} what="Matching" /> : null}
          {d.statements.length ? (
            <div className="grid grid-cols-2 gap-3">
              <Stat icon={CircleHelp} tone="orange" label="Left to match" value={d.totals.left.count} hint={money(d.totals.left.amount)} to={`/accounts/bank?month=${d.month}&show=LEFT`} />
              <Stat icon={SearchX} tone="blue" label="Not in the bank" value={d.totals.notInBank.count} hint={money(d.totals.notInBank.amount)} to={`/accounts/bank?month=${d.month}&show=NOT_IN_BANK`} />
              <Stat icon={ArrowDownLeft} tone="green" label="Money in" value={money(d.totals.in.amount)} hint={`${d.totals.in.count} lines`} to={`/accounts/bank?month=${d.month}&show=IN`} />
              <Stat icon={ArrowUpRight} tone="red" label="Money out" value={money(d.totals.out.amount)} hint={`${d.totals.out.count} lines`} to={`/accounts/bank?month=${d.month}&show=OUT`} />
            </div>
          ) : old ? null : <EmptyState title={`No statement for ${monthLabel(d.month)}`} description="Add the bank statement to match it with the app." />}

          {other ? (
            <>
              <p className="text-sm text-ink-600">The app says this went through the bank, but it is on no statement. Only days that every bank account has a statement for are looked at.</p>
              {d.statements.length && !d.notInBank.length ? <EmptyState title="Nothing here" description="Everything in the app for these days is in the bank." /> : null}
              <ul className="grid gap-2.5">
                {d.notInBank.map((e) => (
                  <li key={e.key}><Card className="flex items-start justify-between gap-3 p-3.5"><EntryText entry={e} /><span className="grid shrink-0 justify-items-end gap-1"><Amount line={e} />{e.expense && accountant ? <Link to={`/accounts/expenses/${e.expense}`} className="text-sm font-semibold text-brand hover:underline">Open</Link> : null}</span></Card></li>
                ))}
              </ul>
            </>
          ) : (
            <>
              {d.statements.length && !d.lines.length ? <EmptyState title="Nothing here" description={show === 'LEFT' ? 'Every line of this month is matched or explained.' : 'No line matches this choice.'} /> : null}
              <ul className="grid gap-2.5">
                {d.lines.map((l) => (
                  <li key={l._id}>
                    <Card className="overflow-hidden">
                      <Link to={`/accounts/bank/${l._id}`} className="grid gap-1 p-3.5 hover:bg-ink-50">
                        <span className="flex items-baseline justify-between gap-3"><span className="text-sm text-ink-600">{formatDate(l.day)}{active.length > 1 ? ` · ${nameOfAccount(l.account)}` : ''}</span><Amount line={l} /></span>
                        {wordsOn(l) ? <span className="truncate text-sm text-ink-600">{wordsOn(l)}</span> : null}
                        {l.entries.length ? <span className="truncate text-sm text-ink-950">{l.entries.map(aboutOf).join(' + ')}</span> : null}
                        {l.reason ? <span className="break-words text-sm text-ink-950">{[REASON[l.reason], l.note].filter(Boolean).join(': ')}</span> : null}
                        {l.refs.length ? <span className="truncate text-xs text-ink-600">{l.refs[0]}</span> : null}
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          <Badge tone={STATE[l.state][1]}>{STATE[l.state][0]}</Badge>
                          {l.changed ? <Badge tone="danger">Changed after matching</Badge> : null}
                          {l.question ? <Badge tone="info">{l.question === 'OPEN' ? 'Question sent' : 'Answered'}</Badge> : null}
                          {l.maybe.length > 1 ? <Badge tone="neutral">{l.maybe.length} may be it</Badge> : null}
                        </span>
                      </Link>
                      {l.maybe.length === 1 ? (
                        <div className="flex items-center gap-3 border-t border-line bg-ink-50 p-3.5">
                          <EntryText entry={l.maybe[0]} />
                          <Button size="sm" variant="secondary" className="shrink-0" loading={same.isPending && same.variables?._id === l._id} onClick={() => same.mutate(l)}>It is this</Button>
                        </div>
                      ) : null}
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )}

          {d.statements.length ? (
            <Card className="p-4 sm:p-5">
              <h2 className="font-display text-lg text-ink-950">Statements read</h2>
              <ul className="mt-1 divide-y divide-line">
                {d.statements.map((s) => (
                  <li key={s._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0"><span className="block break-words font-medium text-ink-950">{nameOfAccount(s.account)} · {formatDate(s.from)} to {formatDate(s.to)}</span><span className="block text-ink-600">{s.lines} lines · {s.byName}, {formatDateTime(s.createdAt)}</span></span>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(s)}>Remove</Button>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      ) : null}
      {open === 'accounts' ? <AccountsForm accounts={accounts} onClose={() => setOpen(null)} /> : null}
      {open === 'statement' ? <StatementForm accounts={active} onClose={() => setOpen(null)} onSaved={(r) => { setOpen(null); put({ month: r.to.slice(0, 7), show: 'LEFT' }) }} /> : null}
      <ConfirmDialog open={Boolean(removing)} title="Remove this statement?" danger confirmLabel="Remove" loading={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setRemoving(null)}
        description="Its lines go, with what was matched or written on them. Payments and expenses in the app stay as they are. You can add the file again." />
    </div>
  )
}

function ChooseEntries({ line, onDone }) {
  const [picked, setPicked] = useState([])
  const chosen = line.choices.filter((e) => picked.includes(e.key))
  const total = chosen.reduce((t, e) => t + e.amount, 0)
  const fits = chosen.length > 0 && Math.abs(total - line.amount) < 1
  const link = useMutation({ mutationFn: () => accountsApi.linkBankLine(line._id, picked), onSuccess: () => { toast.success('Matched.'); onDone() }, onError: (e) => toast.error(e.message) })
  if (!line.choices.length) return <p className="text-sm text-ink-600">The app has nothing free of this amount or less within 15 days.</p>
  return (
    <div className="grid gap-3">
      <p className="text-sm text-ink-600">Choose what this money was. More than one is fine, when they add up to {money(line.amount)}.</p>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {line.choices.map((e) => (
          <li key={e.key}>
            <label className="flex cursor-pointer items-center gap-3 p-3 hover:bg-ink-50">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--color-brand)]" checked={picked.includes(e.key)} onChange={(ev) => setPicked(ev.target.checked ? [...picked, e.key] : picked.filter((k) => k !== e.key))} />
              <EntryText entry={e} />
              <span className="shrink-0 text-sm font-semibold text-ink-950">{money(e.amount)}</span>
            </label>
          </li>
        ))}
      </ul>
      {chosen.length && !fits ? <p className="text-sm text-warning">Chosen {money(total)}, the bank says {money(line.amount)}.</p> : null}
      <Button loading={link.isPending} disabled={!fits} onClick={() => link.mutate()}>Match</Button>
    </div>
  )
}

function Explain({ line, onDone }) {
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const save = useMutation({ mutationFn: () => accountsApi.explainBankLine(line._id, { reason, note: note.trim() }), onSuccess: () => { toast.success('Saved.'); onDone() }, onError: (e) => toast.error(e.errors?.[0]?.message || e.message) })
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <p className="text-sm text-ink-600">For money that does not belong in the app. A missing payment or expense should be entered instead.</p>
      <Field label="What was it" htmlFor="why" required><Select id="why" value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Select</option>{line.reasons.map((r) => <option key={r} value={r}>{REASON[r]}</option>)}</Select></Field>
      <Field label={reason === 'OTHER' ? 'Note' : 'Note (optional)'} htmlFor="why-note" required={reason === 'OTHER'}><Input id="why-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Button type="submit" loading={save.isPending} disabled={!reason || (reason === 'OTHER' && note.trim().length < 3)}>Save</Button>
    </form>
  )
}

function AskLine({ line, onDone }) {
  const [userId, setUserId] = useState('')
  const people = useQuery({ queryKey: ['accounts', 'people', ''], queryFn: () => accountsApi.people({}) })
  return (
    <div className="grid gap-3">
      <Field label="Who should answer" htmlFor="line-who"><Select id="line-who" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">The owner</option>{asArray(people.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select></Field>
      <WriteBox id="line-ask" label="Question" button="Send question" onSend={(text) => accountsApi.ask({ kind: 'BANK', lineId: line._id, ...(userId ? { userId } : {}), text })} onDone={onDone} />
    </div>
  )
}

export function AccountBankLinePage() {
  const { lineId } = useParams()
  const [params] = useSearchParams()
  const accountant = useIsAccountant()
  const [open, setOpen] = useState(null)
  const refresh = useAccountsRefresh()
  const query = useQuery({ queryKey: ['accounts', 'bank-line', lineId], queryFn: () => accountsApi.bankLine(lineId) })
  const back = useMutation({ mutationFn: () => accountsApi.resetBankLine(lineId), onSuccess: () => toast.success('Taken back.'), onError: (e) => toast.error(e.message), onSettled: refresh })
  if (query.isLoading) return <TableSkeleton rows={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const l = query.data
  const done = () => { setOpen(null); refresh() }
  const left = l.state === 'MISSING' || l.state === 'DIFFERENT'
  const going = l.questions.some((q) => q.status !== 'CLOSED')
  const choose = (key, label) => <Button key={key} variant={open === key ? 'primary' : 'secondary'} aria-pressed={open === key} onClick={() => setOpen(open === key ? null : key)}>{label}</Button>
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <PageHeader title={l.direction === 'IN' ? 'Money in' : 'Money out'} breadcrumb={<Link to={`/accounts/bank?month=${params.get('month') || l.day.slice(0, 7)}`} className="hover:text-brand">Bank</Link>} />
      <Card className="grid gap-2 p-5 sm:p-6">
        <Amount line={l} className="font-display text-3xl" />
        <p className="text-sm text-ink-600">{formatDate(l.day)} · {l.accountName}</p>
        {wordsOn(l) ? <p className="break-words text-sm text-ink-600">{wordsOn(l)}</p> : null}
        {l.refs.map((r) => <p key={r} className="break-all text-sm text-ink-950">{r}</p>)}
        <div className="flex flex-wrap gap-1.5"><Badge tone={STATE[l.state][1]}>{STATE[l.state][0]}</Badge>{l.changed ? <Badge tone="danger">Changed after matching</Badge> : null}</div>
        {l.changed ? <p className="text-sm text-warning">The entry that was chosen has been changed or removed since. Look again.</p> : null}
      </Card>
      {l.entries.length ? (
        <Card className="grid gap-3 p-4 sm:p-5">
          <h2 className="font-display text-lg text-ink-950">{l.state === 'DIFFERENT' ? 'Same number in the app, other amount' : 'In the app'}</h2>
          {l.entries.map((e) => <div key={e.key} className="flex items-start gap-3"><EntryText entry={e} /><strong className="shrink-0 text-sm text-ink-950">{money(e.amount)}</strong></div>)}
          {l.chosen ? <p className="text-xs text-ink-600">Chosen by {l.byName} · {formatDateTime(l.at)}</p> : null}
          {l.state === 'DIFFERENT' ? <p className="text-sm text-warning">Ask who entered it to put the amount right. This line then matches by itself.</p> : null}
        </Card>
      ) : null}
      {l.state === 'EXPLAINED' ? <Card className="p-4 sm:p-5"><p className="break-words text-sm text-ink-950">{[REASON[l.reason], l.note].filter(Boolean).join(': ')}</p><p className="mt-1 text-xs text-ink-600">{l.byName} · {formatDateTime(l.at)}</p></Card> : null}
      {l.state === 'EXPLAINED' || l.chosen ? <div><Button size="sm" variant="ghost" loading={back.isPending} onClick={() => back.mutate()}>Take back</Button></div> : null}
      {left ? (
        <Card className="grid gap-4 p-4 sm:p-5">
          <div className="flex flex-wrap gap-2">
            {choose('entries', 'It is in the app')}
            {choose('explain', 'Not for the app')}
            {accountant && !going ? choose('ask', 'Ask a question') : null}
            {!accountant && l.direction === 'OUT' && Number.isInteger(l.amount) ? <Link to="/expenses/new" state={{ expense: { amount: String(l.amount), expenseDate: l.day, reference: l.refs[0] || '' } }}><Button variant="secondary">Record the expense</Button></Link> : null}
          </div>
          {open === 'entries' ? <ChooseEntries line={l} onDone={done} /> : null}
          {open === 'explain' ? <Explain line={l} onDone={done} /> : null}
          {open === 'ask' ? <AskLine line={l} onDone={done} /> : null}
          {open ? null : <p className="flex gap-2 text-sm text-ink-600"><CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />When someone enters it in the app with this transaction number, it matches by itself.</p>}
        </Card>
      ) : null}
      {l.questions.map((q) => <Card key={q._id} className="p-4 sm:p-5"><QuestionThread question={q} /></Card>)}
    </div>
  )
}
