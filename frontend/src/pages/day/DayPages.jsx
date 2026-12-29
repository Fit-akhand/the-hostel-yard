import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { dayApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, TableSkeleton, Textarea } from '../../components/ui'
import { isApp } from '../../native/platform'
import { toast } from '../../store/toastStore'
import { usePropertyStore } from '../../store/propertyStore'
import { ExpenseBreakdown, OpenTotal } from '../../components/money/ExpenseBreakdown'
import { cx, formatDate, formatDateTime, formatINR } from '../../utils/format'
import { plusDays, todayIndia } from '../../utils/dates'
import { KIND, OUTCOME, SIDE, SOURCE, WAY, WHAT, kindText, saveDay, words } from './dayExcel'

const money = (n) => (n < 0 ? `− ${formatINR(-n)}` : formatINR(n))
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const gapText = (n) => (n ? `${formatINR(Math.abs(n))} ${n < 0 ? 'short' : 'over'}` : 'Matches')
const add = (rows) => rows.reduce((t, r) => t + r.amount, 0)
const waysText = (f) => Object.keys(WAY).filter((w) => f[w]).map((w) => `${WAY[w]} ${formatINR(f[w])}`).join(' · ')

function DayPicker({ day, onChange }) {
  const today = todayIndia()
  return (
    <div className="flex items-center gap-2">
      <Button variant="secondary" aria-label="Day before" onClick={() => onChange(plusDays(day, -1))}><ChevronLeft size={18} /></Button>
      <div className="flex-1 sm:w-40 sm:flex-none"><Input type="date" aria-label="Day" value={day} max={today} onChange={(e) => e.target.value && onChange(e.target.value)} /></div>
      <Button variant="secondary" aria-label="Day after" disabled={day >= today} onClick={() => onChange(plusDays(day, 1))}><ChevronRight size={18} /></Button>
    </div>
  )
}

const State = ({ close }) => (!close ? <Badge tone="neutral">Not closed</Badge> : close.changed.length ? <Badge tone="warning">Changed after closing</Badge> : <Badge tone="success">Closed</Badge>)

const Part = ({ title, total, note, children }) => (
  <Card className="p-4 sm:p-5">
    <h2 className="flex flex-wrap justify-between gap-2 font-semibold text-ink-950"><span>{title}</span>{total !== undefined ? <span className="tabular">{money(total)}</span> : null}</h2>
    {note ? <p className="text-sm text-ink-600">{note}</p> : null}
    {children}
  </Card>
)
const None = ({ children }) => <p className="mt-2 text-sm text-ink-600">{children}</p>
const Line = ({ title, about, amount, to }) => {
  const body = <><span className="min-w-0"><span className="block break-words font-medium text-ink-950">{title}</span>{about ? <span className="block break-words text-ink-600">{about}</span> : null}</span>{amount !== undefined ? <span className="tabular shrink-0 font-medium text-ink-950">{money(amount)}</span> : null}</>
  const look = 'flex min-h-11 items-start justify-between gap-3 py-2.5 text-sm'
  return <li>{to ? <Link to={to} className={cx(look, 'hover:bg-ink-50')}>{body}</Link> : <div className={look}>{body}</div>}</li>
}
const Lines = ({ children }) => <ul className="mt-2 divide-y divide-line">{children}</ul>
const Row = ({ label, value, strong }) => <div className={cx('flex justify-between gap-4 py-2 text-sm', strong ? 'border-t border-line font-semibold text-ink-950' : 'text-ink-700')}><span>{label}</span><span className="tabular shrink-0">{money(value || 0)}</span></div>
const about = (...parts) => parts.filter(Boolean).join(' · ')

function CloseForm({ d }) {
  const { close, cash } = d
  const [counted, setCounted] = useState(String((close?.mine ? close.cash?.counted : cash?.counted) ?? ''))
  const [reason, setReason] = useState(close?.mine ? close.cash?.reason || '' : '')
  const [note, setNote] = useState(close?.note || '')
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: () => dayApi.close(d.day, d.property._id, { times: close?.times || 0, note: note.trim(), ...(cash ? { counted: Number(counted), reason: reason.trim() } : {}) }),
    onSuccess: () => toast.success('Day closed. The owner can see it.'),
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ['day'] }),
  })
  const good = !cash || (counted !== '' && Number.isInteger(Number(counted)) && Number(counted) >= 0)
  const gap = cash && good ? Number(counted) - cash.expected : 0
  return (
    <Part title={close ? 'Close the day again' : 'Close the day'} note="The owner is told. If something is entered later, the day shows as changed.">
      <form className="mt-3 grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        {d.waiting.length ? <p className="text-sm text-warning">{many(d.waiting.length, 'payment is', 'payments are')} not verified yet: {formatINR(add(d.waiting))}. <Link to="/payments" className="font-semibold underline">Verify now</Link></p> : null}
        {cash ? (
          <>
            <Field label="Cash you counted" htmlFor="day-cash" required hint={`The app says ${formatINR(cash.expected)}`}><Input id="day-cash" type="number" inputMode="numeric" min={0} step="1" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
            {good ? <p className={cx('text-sm font-medium', gap ? 'text-danger' : 'text-success')}>{gapText(gap)}</p> : null}
            {gap ? <Field label="Why is it different?" htmlFor="day-why" required><Input id="day-why" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field> : null}
          </>
        ) : <p className="text-sm text-ink-600">Your cash is not counted in the app on this day. The owner can start it from Cash.</p>}
        <Field label="Note for the owner (optional)" htmlFor="day-note"><Textarea id="day-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Button type="submit" loading={save.isPending} disabled={!good || (gap !== 0 && reason.trim().length < 3)}>{close ? 'Close again' : 'Close day'}</Button>
      </form>
    </Part>
  )
}

function DayView({ day, propertyId }) {
  const [open, setOpen] = useState(null)
  const query = useQuery({ queryKey: ['day', day, propertyId], queryFn: () => dayApi.one(day, propertyId) })
  if (query.isLoading) return <TableSkeleton rows={6} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const d = query.data
  const { close, cash, bookings: b } = d
  const categories = Object.entries((d.expenses || []).reduce((sum, e) => ({ ...sum, [e.category]: (sum[e.category] || 0) + e.amount }), {})).sort((x, y) => y[1] - x[1])
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <State close={close} />
        <Button variant="secondary" onClick={() => (isApp ? toast.error('Excel download is not in the app yet. Open this on the website.') : saveDay(d))}><Download size={16} /> Excel</Button>
      </div>
      {close ? (
        <Card className="p-4 text-sm sm:p-5">
          <p className="flex items-center gap-2 font-semibold text-ink-950"><CheckCircle2 size={18} className="shrink-0 text-success" aria-hidden="true" /> Closed by {close.byName}, {formatDateTime(close.at)}</p>
          {close.note ? <p className="mt-1 break-words text-ink-700">{close.note}</p> : null}
          {close.waiting?.count ? <p className="mt-1 text-ink-600">{many(close.waiting.count, 'payment was', 'payments were')} not verified then: {formatINR(close.waiting.amount)}</p> : null}
          {close.changed.length ? <div className="mt-3 border-t border-line pt-3"><p className="font-semibold text-warning">Changed after closing</p><ul>{close.changed.map((c) => <li key={c.side + c.way}>{SIDE[c.side]}, {WAY[c.way].toLowerCase()}: {money(c.before)} then, {money(c.now)} now</li>)}</ul></div> : null}
        </Card>
      ) : null}
      {close?.cash ? (
        <Part title={close.mine ? 'Your cash' : `Cash of ${close.byName}`} note="Over all their properties">
          <Row label="Should be in hand" value={close.cash.expected} /><Row label="Counted" value={close.cash.counted} />
          <p className={cx('border-t border-line pt-2 text-sm font-semibold', close.cash.difference ? 'text-danger' : 'text-success')}>{gapText(close.cash.difference)}</p>
          {close.cash.reason ? <p className="break-words text-sm text-ink-700">{close.cash.reason}</p> : null}
        </Part>
      ) : null}

      {d.collection ? (
        <Part title="Collection" total={d.figures.in.total} note={waysText(d.figures.in)}>
          {d.collection.length ? <Lines>{d.collection.map((r, i) => <Line key={i} title={r.name || KIND[r.kind]} about={about(kindText(r), r.room && `Room ${r.room}`, r.method ? words(r.method) : WAY[r.way])} amount={r.amount} />)}</Lines> : <None>Nothing received.</None>}
          {d.waiting.length ? <><p className="mt-3 text-sm font-semibold text-warning">Not verified yet, not in the total</p><Lines>{d.waiting.map((r, i) => <Line key={i} title={r.name} about={about(kindText(r), r.room && `Room ${r.room}`, words(r.method))} amount={r.amount} />)}</Lines></> : null}
          {d.back.length ? <><p className="mt-3 text-sm font-semibold text-ink-950">Given back to residents</p><Lines>{d.back.map((r, i) => <Line key={i} title={r.name} about={about(KIND[r.kind], WAY[r.way])} amount={-r.amount} />)}</Lines></> : null}
        </Part>
      ) : null}
      {d.expenses ? (
        <Part title="Expenses" total={d.figures.spent.total} note={waysText(d.figures.spent)}>
          {d.expenses.length ? <>
            {categories.length > 1 ? <ul className="mt-1 divide-y divide-line border-b border-line text-sm">{categories.map(([c, sum]) => <li key={c}><OpenTotal onClick={() => setOpen({ title: words(c), rows: d.expenses.filter((e) => e.category === c).map((e) => ({ ...e, day: d.day })) })}><span className="flex justify-between gap-3 text-ink-700"><span>{words(c)}</span><span className="tabular font-semibold">{formatINR(sum)}</span></span></OpenTotal></li>)}</ul> : null}
            {open ? <ExpenseBreakdown {...open} onClose={() => setOpen(null)} /> : null}
            <Lines>{d.expenses.map((e) => <Line key={e._id} to={`/expenses/${e._id}`} title={e.type || words(e.category)} about={about(e.paidTo, e.description, words(e.method), e.paidBy && `paid by ${e.paidBy}`)} amount={e.amount} />)}</Lines>
          </> : <None>No expense entered.</None>}
        </Part>
      ) : null}
      {b ? (
        <Part title="Bookings" note={about(`${b.counts.made} new`, b.counts.confirmed && `${b.counts.confirmed} confirmed`, b.counts.cancelled && `${b.counts.cancelled} cancelled`, many(b.counts.enquiries, 'enquiry', 'enquiries'), many(b.counts.visits, 'visit'))}>
          {b.rows.length || b.enquiries.length || b.visits.length ? (
            <Lines>
              {b.rows.map((r) => <Line key={r._id} to={`/bookings/${r._id}`} title={r.name} about={about(`${r.what.map((w) => WHAT[w]).join(', ')} booking`, r.room && `Room ${r.room}`, `moves in ${formatDate(r.moveIn)}`, r.paid ? `${formatINR(r.paid)} paid` : 'nothing paid', r.reason)} />)}
              {b.enquiries.map((e) => <Line key={e._id} title={e.name} about={about('New enquiry', SOURCE[e.source])} />)}
              {b.visits.map((v, i) => <Line key={`v${i}`} title={v.name} about={about('Visit', v.room && `Room ${v.room}`, OUTCOME[v.outcome])} />)}
            </Lines>
          ) : <None>No booking, enquiry or visit.</None>}
        </Part>
      ) : null}

      {cash ? (
        <Part title="Your cash" note="Over all your properties">
          <Row label="When the day began" value={cash.before} /><Row label="Taken" value={cash.taken} /><Row label="Spent or given back" value={-cash.spent} /><Row label="Handed to the owner" value={-cash.handed} />
          <Row strong label="Should be in hand" value={cash.expected} />
          {cash.waiting ? <p className="text-xs text-ink-600">The owner has not confirmed {formatINR(cash.waiting)} yet.</p> : null}
        </Part>
      ) : null}
      {d.canClose ? <CloseForm key={`${day}${propertyId}${close?.times || 0}`} d={d} /> : null}
      {d.history.length ? <Part title="Closed before"><Lines>{d.history.map((h) => <Line key={h.at} title={`${h.byName}, ${formatDateTime(h.at)}`} about={about(`Collection ${formatINR(h.in)}`, `expenses ${formatINR(h.spent)}`, h.counted !== undefined && `cash counted ${formatINR(h.counted)}, app said ${formatINR(h.expected)}`, h.reason, h.note)} />)}</Lines></Part> : null}
    </div>
  )
}

const useDay = () => {
  const [params, setParams] = useSearchParams()
  const asked = params.get('day') || ''
  return [/^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : todayIndia(), (day) => setParams({ day }, { replace: true })]
}

export function DayListPage() {
  const [day, setDay] = useDay()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({ queryKey: ['day', day, 'all', propertyId], queryFn: () => dayApi.list({ day, ...(propertyId ? { propertyId } : {}) }) })
  const rows = query.data?.properties || []
  const sum = (side) => rows.reduce((t, r) => t + (r.figures[side]?.total || 0), 0)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="End of day" description={rows.length === 1 ? rows[0].property.name : 'Collection, expenses and bookings of one day.'} />
      <div className="mb-4"><DayPicker day={day} onChange={setDay} /></div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !rows.length ? <EmptyState title="No property yet" /> : null}
      {rows.length === 1 ? <DayView day={day} propertyId={rows[0].property._id} /> : null}
      {rows.length > 1 ? (
        <div className="grid gap-4">
          <Part title={`All ${rows.length} properties`} note={`${rows.filter((r) => r.close).length} of ${rows.length} closed`}><Row label="Collection" value={sum('in')} /><Row label="Expenses" value={-sum('spent')} /></Part>
          {rows.map(({ property, figures, counts, waiting, close }) => (
            <Card key={property._id} className="overflow-hidden">
              <Link to={`/end-of-day/${property._id}?day=${day}`} className="grid gap-2 p-4 hover:bg-ink-50">
                <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-ink-950">{property.name}</span><State close={close} /></span>
                <span className="grid grid-cols-3 gap-2 text-sm">
                  {[['Collection', figures.in && money(figures.in.total)], ['Expenses', figures.spent && money(figures.spent.total)], ['New bookings', counts?.made]].map(([label, value]) => <span key={label} className="min-w-0"><span className="block text-xs text-ink-600">{label}</span><span className="block font-semibold text-ink-950">{value ?? '—'}</span></span>)}
                </span>
                {close?.cash?.difference ? <span className="text-sm text-danger">Cash of {close.byName}: {gapText(close.cash.difference)}</span> : null}
                {waiting ? <span className="text-sm text-warning">{many(waiting, 'payment')} not verified</span> : null}
              </Link>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function DayPropertyPage() {
  const { propertyId } = useParams()
  const [day, setDay] = useDay()
  const list = useQuery({ queryKey: ['day', day, 'all', propertyId], queryFn: () => dayApi.list({ day, propertyId }) })
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={list.data?.properties[0]?.property.name || 'End of day'} description={formatDate(day)} breadcrumb={<Link to={`/end-of-day?day=${day}`} className="hover:text-brand">End of day</Link>} />
      <div className="mb-4"><DayPicker day={day} onChange={setDay} /></div>
      <DayView day={day} propertyId={propertyId} />
    </div>
  )
}
