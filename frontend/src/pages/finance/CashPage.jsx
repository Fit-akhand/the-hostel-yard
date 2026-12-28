import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cashApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, PageHeader } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { isOwnerRole } from '../../config/authz'
import { Counts } from '../accounts/AccountsPages'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { todayIndia } from '../../utils/dates'

const KIND = {
  RENT: 'Rent', SECURITY: 'Security', ADVANCE: 'Advance rent', BOOKING: 'Booking money', EXPENSE: 'Expense',
  SECURITY_BACK: 'Security given back', ADVANCE_BACK: 'Advance given back', BOOKING_BACK: 'Booking money given back', HANDED_OVER: 'Handed over',
}
const STATE = { WAITING: ['Waiting', 'warning'], CONFIRMED: ['Received', 'success'], REFUSED: ['Not received', 'danger'], CANCELLED: ['Taken back', 'neutral'] }

const useSave = (mutationFn, message, done) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => { toast.success(message); done?.() },
    onError: (e) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ['cash'] }),
  })
}

// An amount and a day: used to write a handover, and to set where the counting starts.
function MoneyForm({ title, intro, amountLabel, button, from, max, start = {}, withNote, zero, onSave, onClose }) {
  const [form, setForm] = useState({ amount: '', day: todayIndia(), note: '', ...start })
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const save = useSave(() => onSave({ amount: Number(form.amount), day: form.day, note: form.note.trim() }), 'Saved.', onClose)
  const amount = Number(form.amount)
  const good = form.amount !== '' && Number.isInteger(amount) && amount >= (zero ? 0 : 1) && form.day
  const tooMuch = max !== undefined && amount > max
  return (
    <Modal open title={title} onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        {intro ? <p className="text-sm text-ink-600">{intro}</p> : null}
        <Field label={amountLabel} htmlFor="cash-amount" required hint={max !== undefined ? `Up to ${formatINR(max)}` : undefined} error={tooMuch ? `Only ${formatINR(max)} is in hand.` : undefined}>
          <Input id="cash-amount" type="number" inputMode="numeric" min={zero ? 0 : 1} step="1" value={form.amount} onChange={set('amount')} />
        </Field>
        <Field label="Day" htmlFor="cash-day" required><Input id="cash-day" type="date" min={from} max={todayIndia()} value={form.day} onChange={set('day')} /></Field>
        {withNote ? <Field label="Note (optional)" htmlFor="cash-note"><Input id="cash-note" maxLength={200} value={form.note} onChange={set('note')} /></Field> : null}
        <Button type="submit" loading={save.isPending} disabled={!good || tooMuch}>{button}</Button>
      </form>
    </Modal>
  )
}

const StartForm = ({ book, onClose }) => (
  <MoneyForm
    title={book.start ? `Count again: ${book.user.name}` : `Start counting: ${book.user.name}`}
    intro="Cash from this day on is counted from the payments and expenses in the app. Enter what they already held when that day began."
    amountLabel="Cash with them at the start of the day" button="Start counting" zero start={{ amount: book.start ? '' : '0' }} onClose={onClose}
    onSave={({ amount, day }) => cashApi.start(book.user._id, { from: day, amount })}
  />
)

const HandForm = ({ book, owner, onClose }) => (
  <MoneyForm
    title={owner ? `Cash from ${book.user.name}` : 'Hand over cash'}
    intro={owner ? 'Write the cash you have received.' : 'The owner confirms it. Until then it is still counted with you.'}
    amountLabel="Amount" button={owner ? 'Save as received' : 'Send to the owner'} from={book.start.from} max={Math.max(0, book.inHand - book.waiting)} withNote onClose={onClose}
    onSave={(body) => cashApi.handOver({ ...body, ...(owner ? { userId: book.user._id } : {}) })}
  />
)

// Cash a manager says they gave, for the owner to confirm.
function ToConfirm({ handover: h, name }) {
  const [refusing, setRefusing] = useState(false)
  const [reason, setReason] = useState('')
  const answer = useSave((body) => cashApi.answer(h._id, body), 'Saved.')
  return (
    <Card className="border-warning/40 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-ink-950">{name} says they gave you {formatINR(h.amount)}</p>
          <p className="break-words text-sm text-ink-600">{formatDate(h.day)}{h.note ? ` · ${h.note}` : ''}</p>
        </div>
        {refusing ? null : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={answer.isPending} onClick={() => answer.mutate({ received: true })}>I received it</Button>
            <Button size="sm" variant="secondary" disabled={answer.isPending} onClick={() => setRefusing(true)}>Not received</Button>
          </div>
        )}
      </div>
      {refusing ? (
        <div className="mt-3 grid gap-3">
          <Field label="Why?" htmlFor={`why-${h._id}`}><Input id={`why-${h._id}`} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex gap-2">
            <Button size="sm" loading={answer.isPending} disabled={reason.trim().length < 3} onClick={() => answer.mutate({ received: false, reason: reason.trim() })}>Send</Button>
            <Button size="sm" variant="secondary" onClick={() => setRefusing(false)}>Cancel</Button>
          </div>
        </div>
      ) : null}
    </Card>
  )
}

const Figure = ({ label, value }) => <div><p className="text-xs text-ink-600">{label}</p><p className="font-semibold text-ink-950">{formatINR(value)}</p></div>

const Figures = ({ book }) => (
  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-4">
    <Figure label={`Held on ${formatDate(book.start.from)}`} value={book.start.amount} />
    <Figure label="Taken" value={book.taken} />
    <Figure label="Spent or given back" value={book.spent} />
    <Figure label="Handed over" value={book.handed} />
  </div>
)

function PersonCard({ book, onStart, onHand }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium text-ink-950">{book.user.name}{book.user.active ? '' : ' (login closed)'}</p>
          {book.start ? <p className="mt-1 font-display text-3xl text-ink-950">{formatINR(book.inHand)}</p> : <p className="mt-1 text-sm text-ink-600">Their cash is not counted yet.</p>}
          {book.waiting ? <p className="text-sm text-warning">{formatINR(book.waiting)} of it is waiting for you to confirm</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {book.start ? (
            <>
              <Link to={`/cash/${book.user._id}`}><Button size="sm" variant="secondary">See entries</Button></Link>
              <Button size="sm" onClick={onHand}>Received cash</Button>
            </>
          ) : <Button size="sm" onClick={onStart}>Start counting</Button>}
        </div>
      </div>
      {book.start ? <Figures book={book} /> : null}
    </Card>
  )
}

function Everyone() {
  const query = useQuery({ queryKey: ['cash', 'all'], queryFn: cashApi.list })
  const [form, setForm] = useState(null) // { kind, book }
  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (query.error) return <p className="text-sm text-danger">{query.error.message}</p>
  const books = asArray(query.data)
  const total = books.reduce((sum, b) => sum + (b.inHand || 0), 0)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Cash with managers" description="Worked out from the cash each manager has taken and spent in the app." />
      {!books.length ? <Card className="p-6 text-sm text-ink-600">You have no managers yet.</Card> : null}
      <div className="grid gap-4">
        {books.flatMap((b) => b.toConfirm.map((h) => <ToConfirm key={h._id} handover={h} name={b.user.name} />))}
        {books.filter((b) => b.start).length > 1 ? <p className="text-sm text-ink-600">In hand with everyone: <span className="font-semibold text-ink-950">{formatINR(total)}</span></p> : null}
        {books.map((b) => <PersonCard key={b.user._id} book={b} onStart={() => setForm({ kind: 'start', book: b })} onHand={() => setForm({ kind: 'hand', book: b })} />)}
      </div>
      {form?.kind === 'start' ? <StartForm book={form.book} onClose={() => setForm(null)} /> : null}
      {form?.kind === 'hand' ? <HandForm owner book={form.book} onClose={() => setForm(null)} /> : null}
    </div>
  )
}

function Book({ userId, owner }) {
  const query = useQuery({ queryKey: ['cash', userId], queryFn: () => cashApi.book(userId) })
  const [form, setForm] = useState(null)
  const back = useSave((id) => cashApi.cancel(id), 'Taken back.')
  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (query.error) return <p className="text-sm text-danger">{query.error.message}</p>
  const book = query.data
  const waiting = asArray(book.handovers).filter((h) => h.status === 'WAITING')
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={owner ? `Cash: ${book.user.name}` : 'My cash'}
        breadcrumb={owner ? <Link to="/cash" className="hover:text-brand">Cash with managers</Link> : undefined}
        actions={book.start ? <Button onClick={() => setForm('hand')}>{owner ? 'Received cash' : 'Hand over cash'}</Button> : null}
      />
      {!book.start ? (
        <Card className="p-6 text-sm text-ink-600">
          {owner ? <div className="grid justify-items-start gap-3"><p>Their cash is not counted yet.</p><Button onClick={() => setForm('start')}>Start counting</Button></div> : 'The owner has not started counting your cash yet.'}
        </Card>
      ) : (
        <div className="grid gap-4">
          {owner ? waiting.map((h) => <ToConfirm key={h._id} handover={h} name={book.user.name} />) : null}
          <Card className="p-5 sm:p-6">
            <p className="text-sm text-ink-600">In hand now</p>
            <p className="font-display text-3xl text-ink-950">{formatINR(book.inHand)}</p>
            {book.waiting ? <p className="text-sm text-warning">{formatINR(book.waiting)} of it is waiting to be confirmed</p> : null}
            <Figures book={book} />
            {owner ? <Button className="mt-4" size="sm" variant="ghost" onClick={() => setForm('start')}>Count again from another day</Button> : null}
          </Card>
          <Counts counts={book.counts} />
          {book.handovers.length ? (
            <Card className="p-5 sm:p-6">
              <h2 className="font-display text-lg text-ink-950">Handed over</h2>
              <ul className="mt-2 divide-y divide-line">
                {book.handovers.map((h) => (
                  <li key={h._id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-ink-950">{formatINR(h.amount)} · {formatDate(h.day)}</p>
                      <p className="break-words text-ink-600">{[h.note, h.reason, h.status === 'CONFIRMED' && `Confirmed by ${h.answeredByName}`].filter(Boolean).join(' · ')}</p>
                    </div>
                    <span className="flex items-center gap-2">
                      <Badge tone={STATE[h.status][1]}>{STATE[h.status][0]}</Badge>
                      {!owner && h.status === 'WAITING' ? <Button size="sm" variant="ghost" disabled={back.isPending} onClick={() => back.mutate(h._id)}>Take back</Button> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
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
      )}
      {form === 'start' ? <StartForm book={book} onClose={() => setForm(null)} /> : null}
      {form === 'hand' ? <HandForm owner={owner} book={book} onClose={() => setForm(null)} /> : null}
    </div>
  )
}

export function CashPage() {
  const { userId } = useParams()
  const user = useAuthStore((s) => s.user)
  const owner = isOwnerRole(user.role)
  if (owner && !userId) return <Everyone />
  return <Book key={userId} userId={owner ? userId : user._id || user.id} owner={owner} />
}
