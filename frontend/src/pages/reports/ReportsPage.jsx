import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, BadgeCheck, BedDouble, CheckCircle2, Clock, DoorOpen, Download, FileSignature, FileText, IdCard, IndianRupee, ShieldCheck, Wallet } from 'lucide-react'
import { expenseApi, propertyApi, reportApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Select, TableSkeleton, Tabs } from '../../components/ui'
import { Empty, Panel, Stat } from '../../components/dashboard/parts'
import { shortINR } from '../../components/dashboard/charts'
import { ExpenseBreakdown, OpenTotal } from '../../components/money/ExpenseBreakdown'
import { usePropertyStore } from '../../store/propertyStore'
import { useThemeStore } from '../../store/themeStore'
import { useChartColors } from '../../utils/chartColors'
import { downloadCsv } from '../../utils/csv'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { asArray } from '../../utils/collections'

const RENT = { PAID: ['Paid', 'success'], PARTIAL: ['Part paid', 'warning'], UNPAID: ['Not paid', 'warning'], OVERDUE: ['Overdue', 'danger'], NOT_BILLED: ['No rent raised', 'neutral'] }
const KYC = { VERIFIED: ['Verified', 'success'], SUBMITTED: ['Waiting for check', 'warning'], REJECTED: ['Sent back', 'danger'], NOT_STARTED: ['Not filled', 'neutral'] }
const SIGN = { SIGNED: ['Signed', 'success'], AWAITING_COUNTERSIGN: ['Needs your signature', 'warning'], AWAITING_RESIDENT: ['Resident to sign', 'warning'], NOT_MADE: ['Not made', 'danger'] }
const ENDING = { ENDED: ['Already ended', 'danger'], IN_30: ['Ends in 30 days', 'warning'], IN_60: ['Ends in 31–60 days', 'warning'], LATER: ['Later', 'success'], NO_DATE: ['No end date', 'neutral'] }
const LATE = { D1_7: ['1–7 days late', 'warning'], D8_30: ['8–30 days late', 'danger'], D30_PLUS: ['More than 30 days', 'danger'] }

// "₹2,000 more than Nov" / "₹500 less than Nov", for comparing with the month before.
// While the month is still running, the figure is only "so far" against the whole month before.
const versus = (now, before, month) => {
  if (before == null) return null
  const diff = now - before
  const name = new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })
  const running = monthsAfter(month) === todayIndia().slice(0, 7) ? ' (so far)' : ''
  return diff === 0 ? `Same as ${name}${running}` : `${formatINR(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${name}${running}`
}
const monthsAfter = (month) => { const [y, m] = month.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }

// One row per property, when more than one is shown.
function ByProperty({ title, rows, columns, name }) {
  if (!rows || rows.length < 2) return null
  const sums = Object.fromEntries(columns.map(([key]) => [key, rows.reduce((s, r) => s + (r[key] || 0), 0)]))
  return (
    <Panel title={title}>
      <div className="mb-2 flex justify-end"><Button variant="secondary" size="sm" onClick={() => downloadCsv(name, [['name', 'Property'], ...columns.map(([key, label]) => [key, label])], rows)}><Download size={15} /> CSV</Button></div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-ink-600"><th className="py-1 pr-3">Property</th>{columns.map(([key, label]) => <th key={key} className="py-1 pl-3 text-right">{label}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.name} className="border-t border-line"><td className="py-1.5 pr-3">{r.name}</td>{columns.map(([key, , money]) => <td key={key} className="tabular py-1.5 pl-3 text-right">{money ? formatINR(r[key] || 0) : r[key] || 0}</td>)}</tr>)}
            <tr className="border-t-2 border-line font-semibold"><td className="py-1.5 pr-3">Total</td>{columns.map(([key, , money]) => <td key={key} className="tabular py-1.5 pl-3 text-right">{money ? formatINR(sums[key]) : sums[key]}</td>)}</tr>
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

const words = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

// Tappable counts that filter the list below.
function Chips({ options, counts, value, onChange, total }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter the list">
      {[['', 'All', total], ...Object.entries(options).map(([key, [label]]) => [key, label, counts[key] || 0])].map(([key, label, n]) => (
        <button key={key || 'all'} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={`min-h-9 rounded-full border px-3.5 py-1.5 text-sm font-medium ${value === key ? 'border-brand bg-brand text-white' : 'border-line bg-card text-ink-800 hover:border-brand'}`}>
          {label} <strong>{n}</strong>
        </button>
      ))}
    </div>
  )
}

// A share of a whole with the figure written beside it.
function Meter({ label, part, whole, tone = 'bg-success' }) {
  const pct = whole ? Math.round((part / whole) * 100) : 0
  return (
    <div>
      <p className="mb-1 flex justify-between gap-2 text-sm"><span className="text-ink-700">{label}</span><span className="tabular font-bold text-ink-950">{part} of {whole} · {pct}%</span></p>
      <div className="h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

// A share of an amount, written in rupees.
function MoneyMeter({ label, part, whole }) {
  const pct = whole ? Math.min(100, Math.round((part / whole) * 100)) : 0
  return (
    <div>
      <p className="mb-1 flex flex-wrap justify-between gap-2 text-sm"><span className="text-ink-700">{label}</span><span className="tabular font-bold text-ink-950">{formatINR(part)} of {formatINR(whole)} · {pct}%</span></p>
      <div className="h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

// A searchable list with a download, shown as a table on wide screens and blocks on phones.
function People({ name, rows, columns, filter }) {
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(25)
  const q = search.trim().toLowerCase()
  const list = rows.filter((r) => filter(r) && (!q || [r.name, r.phone, r.property, r.place].join(' ').toLowerCase().includes(q)))
  const exportRows = list.map((r) => Object.fromEntries(columns.map(([key, , render, plain]) => [key, plain ? plain(r) : r[key]])))
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Input type="search" className="!w-full sm:!w-72" placeholder="Search name, phone or room…" aria-label="Search this list" value={search} onChange={(e) => { setSearch(e.target.value); setShown(25) }} />
        <Button variant="secondary" size="sm" disabled={!list.length} onClick={() => downloadCsv(name, [['name', 'Name'], ['phone', 'Phone'], ['property', 'Property'], ['place', 'Room · bed'], ...columns.map(([key, label]) => [key, label])], list.map((r, i) => ({ ...r, ...exportRows[i] })))}><Download size={15} /> Download Excel (CSV)</Button>
      </div>
      {!list.length ? <Empty>Nobody matches.</Empty> : (
        <>
          <p className="mb-2 text-xs text-ink-600" role="status">{list.length} resident{list.length === 1 ? '' : 's'}</p>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink-600"><th className="py-2 pr-3">Resident</th><th className="py-2 pr-3">Room · bed</th>{columns.map(([key, label]) => <th key={key} className="py-2 pr-3">{label}</th>)}</tr></thead>
              <tbody>
                {list.slice(0, shown).map((r) => (
                  <tr key={r.tenantId} className="border-b border-line last:border-0">
                    <td className="py-2.5 pr-3"><Link to={`/tenants/${r.tenantId}`} className="font-semibold text-ink-950 hover:text-brand">{r.name}</Link><span className="block text-xs text-ink-600">{r.phone}</span></td>
                    <td className="py-2.5 pr-3">{r.place || '—'}<span className="block text-xs text-ink-600">{r.property}</span></td>
                    {columns.map(([key, , render]) => <td key={key} className="tabular py-2.5 pr-3">{render ? render(r) : r[key]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-2 md:hidden">
            {list.slice(0, shown).map((r) => (
              <li key={r.tenantId} className="rounded-xl border border-line p-3">
                <Link to={`/tenants/${r.tenantId}`} className="-my-2.5 inline-block py-2.5 font-semibold text-ink-950">{r.name}</Link>
                <p className="text-xs text-ink-600">{[r.place, r.property, r.phone].filter(Boolean).join(' · ')}</p>
                <dl className="mt-2 grid grid-cols-2 gap-2">{columns.map(([key, label, render]) => <div key={key}><dt className="text-[11px] uppercase text-ink-500">{label}</dt><dd className="text-sm">{render ? render(r) : r[key]}</dd></div>)}</dl>
              </li>
            ))}
          </ul>
          {list.length > shown ? <div className="mt-3 flex justify-center"><Button variant="secondary" size="sm" onClick={() => setShown((n) => n + 50)}>Show more ({list.length - shown} left)</Button></div> : null}
        </>
      )}
    </Card>
  )
}

const state = (map) => (row) => <Badge tone={map[row.state]?.[1]}>{map[row.state]?.[0] || row.state}</Badge>
const yes = (value) => (value ? <span className="text-success">Yes</span> : <span className="font-semibold text-danger">Missing</span>)

function Rent({ data, month, onMonth }) {
  const [filter, setFilter] = useState('')
  const [late, setLate] = useState('')
  const prev = data.previous
  const billed = data.rows.length - (data.counts.NOT_BILLED || 0)
  return (
    <div className="grid grid-cols-1 gap-4">
      {data.hasRent === false ? (
        <Card className="grid gap-2 border-warning/50 p-4" role="status">
          <p className="font-semibold text-ink-950">No rent has been raised for {monthLabel(month)}.</p>
          <p className="text-sm text-ink-600">That is why the figures below are zero. Rent is raised from the Rent page.</p>
          <div className="flex flex-wrap gap-2">
            {data.lastRentMonth ? <Button size="sm" onClick={() => onMonth(data.lastRentMonth)}>Show {monthLabel(data.lastRentMonth)}</Button> : null}
            <Link to="/rent"><Button size="sm" variant="secondary">Open Rent</Button></Link>
          </div>
        </Card>
      ) : null}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={IndianRupee} tone="blue" label="Rent for the month" value={formatINR(data.billed)} hint={<>{billed} residents{prev ? <span className="block">{versus(data.billed, prev.billed, prev.month)}</span> : null}</>} />
        <Stat icon={CheckCircle2} tone="green" label="Collected" value={formatINR(data.collected)} hint={<>{data.counts.PAID || 0} paid in full{prev ? <span className="block">{versus(data.collected, prev.collected, prev.month)}</span> : null}</>} colorValue />
        <Stat icon={Clock} tone="orange" label="Still pending" value={formatINR(data.pending)} hint={`${(data.counts.UNPAID || 0) + (data.counts.PARTIAL || 0) + (data.counts.OVERDUE || 0)} not fully paid`} />
        <Stat icon={AlertTriangle} tone="red" label="Overdue residents" value={data.counts.OVERDUE || 0} hint="Past the due date" colorValue={Boolean(data.counts.OVERDUE)} />
      </div>
      <Card className="grid gap-3 p-4">
        <Meter label="Residents who have paid in full" part={data.counts.PAID || 0} whole={billed} />
        <MoneyMeter label="Rent collected" part={data.collected} whole={data.billed} />
        <p className="text-xs text-ink-500">Counts payments that are verified against this month's rent, whenever they came in. Security is not included.</p>
      </Card>
      {data.counts.OVERDUE ? (
        <Card className="grid gap-2 p-4">
          <p className="text-sm font-semibold text-ink-950">How late are the overdue residents?</p>
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(LATE).map(([key, [label, tone]]) => (
              <button key={key} type="button" aria-pressed={late === key} onClick={() => { setFilter(''); setLate(late === key ? '' : key) }} className={`rounded-xl border p-2.5 text-left ${late === key ? 'border-brand ring-1 ring-brand' : 'border-line'}`}>
                <span className="block text-xs text-ink-600">{label}</span>
                <span className={`block text-lg font-bold ${tone === 'danger' ? 'text-danger' : 'text-warning'}`}>{data.late?.counts?.[key] || 0}</span>
                <span className="block text-xs text-ink-600">{formatINR(data.late?.amounts?.[key] || 0)} pending</span>
              </button>
            ))}
          </div>
        </Card>
      ) : null}
      <ByProperty title="By property" name={`rent-by-property-${month}`} rows={data.byProperty} columns={[['billed', 'Rent', true], ['collected', 'Collected', true], ['pending', 'Pending', true], ['overdue', 'Overdue residents']]} />
      <Chips options={RENT} counts={data.counts} total={data.rows.length} value={filter} onChange={(v) => { setLate(''); setFilter(v) }} />
      <People name={`rent-${month}`} rows={data.rows} filter={(r) => (!filter || r.state === filter) && (!late || r.late === late)} columns={[
        ['amount', 'Rent', (r) => formatINR(r.amount)], ['paid', 'Paid', (r) => formatINR(r.paid)],
        ['balance', 'Pending', (r) => <strong className={r.balance ? 'text-danger' : ''}>{formatINR(r.balance)}</strong>],
        ['state', 'Status', state(RENT), (r) => RENT[r.state]?.[0]],
        ['daysLate', 'Days late', (r) => (r.daysLate ? <span className="text-danger">{r.daysLate}</span> : '—'), (r) => r.daysLate || ''],
      ]} />
    </div>
  )
}

function Documents({ data }) {
  const [filter, setFilter] = useState('')
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={BadgeCheck} tone="green" label="Verified" value={data.counts.VERIFIED || 0} hint={`Of ${data.total} residents`} />
        <Stat icon={Clock} tone="orange" label="Waiting for check" value={data.counts.SUBMITTED || 0} hint="Open and verify" />
        <Stat icon={FileText} tone="red" label="Not filled or sent back" value={(data.counts.NOT_STARTED || 0) + (data.counts.REJECTED || 0)} hint="Needs follow-up" />
        <Stat icon={IdCard} tone="purple" label="No ID photo" value={data.noId} hint={`${data.noPhoto} without their own photo`} />
      </div>
      <Card className="grid gap-3 p-4">
        <Meter label="Documents verified" part={data.counts.VERIFIED || 0} whole={data.total} />
        <Meter label="Police verification done" part={data.police.VERIFIED || 0} whole={data.total} tone="bg-info" />
      </Card>
      <Chips options={KYC} counts={data.counts} total={data.total} value={filter} onChange={setFilter} />
      <People name="documents" rows={data.rows} filter={(r) => !filter || r.state === filter} columns={[
        ['state', 'Documents', state(KYC), (r) => KYC[r.state]?.[0]],
        ['photo', 'Photo', (r) => yes(r.photo), (r) => (r.photo ? 'Yes' : 'Missing')],
        ['idProof', 'ID proof', (r) => yes(r.idProof), (r) => (r.idProof ? 'Yes' : 'Missing')],
        ['police', 'Police', (r) => words(r.police)],
      ]} />
    </div>
  )
}

function Agreements({ data }) {
  const [by, setBy] = useState('state')
  const [filter, setFilter] = useState('')
  const choose = (kind) => (value) => { setBy(kind); setFilter(value) }
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={FileSignature} tone="green" label="Signed" value={data.counts.SIGNED || 0} hint={`Of ${data.total} residents`} />
        <Stat icon={FileText} tone="red" label="Not signed yet" value={data.total - (data.counts.SIGNED || 0)} hint={`${data.counts.NOT_MADE || 0} not made at all`} />
        <Stat icon={Clock} tone="orange" label="Ending in 30 days" value={data.ending.IN_30 || 0} hint={`${data.ending.IN_60 || 0} more within 60 days`} />
        <Stat icon={AlertTriangle} tone="red" label="Already ended" value={data.ending.ENDED || 0} hint="Renew or move out" colorValue={Boolean(data.ending.ENDED)} />
      </div>
      <Card className="p-4"><Meter label="Residents with a signed agreement" part={data.counts.SIGNED || 0} whole={data.total} /></Card>
      <p className="text-sm font-semibold text-ink-950">By signature</p>
      <Chips options={SIGN} counts={data.counts} total={data.total} value={by === 'state' ? filter : 'none'} onChange={choose('state')} />
      <p className="text-sm font-semibold text-ink-950">By end date</p>
      <Chips options={ENDING} counts={data.ending} total={data.total} value={by === 'ending' ? filter : 'none'} onChange={choose('ending')} />
      <People name="agreements" rows={data.rows} filter={(r) => !filter || r[by] === filter} columns={[
        ['state', 'Agreement', state(SIGN), (r) => SIGN[r.state]?.[0]],
        ['endDate', 'Ends on', (r) => (r.endDate ? formatDate(r.endDate) : '—')],
        ['ending', 'Expiry', (r) => <Badge tone={ENDING[r.ending][1]}>{ENDING[r.ending][0]}</Badge>, (r) => ENDING[r.ending][0]],
      ]} />
    </div>
  )
}

const lastDay = (month) => new Date(Date.UTC(...month.split('-').map(Number), 0)).toISOString().slice(0, 10)

// One bar per row with its value written out: easy to read on a phone too.
function Ranking({ rows, money = false, onOpen }) {
  const most = Math.max(...rows.map((r) => r.amount), 1)
  if (!rows.length) return <Empty>Nothing recorded.</Empty>
  return (
    <ul className="grid gap-3">
      {rows.map((r) => {
        const line = <span className="mb-1 flex justify-between gap-2 text-sm"><span className="text-ink-700">{words(r.name)}</span><span className="tabular font-bold text-ink-950">{money ? formatINR(r.amount) : r.amount}</span></span>
        return <li key={r.name}>
          {onOpen ? <OpenTotal onClick={() => onOpen(r.name)}>{line}</OpenTotal> : line}
          <div className="h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className="h-full rounded-full bg-info" style={{ width: `${(r.amount / most) * 100}%` }} /></div>
        </li>
      })}
    </ul>
  )
}

function Money({ data, month, propertyId }) {
  const [open, setOpen] = useState(null)
  const chart = useChartColors()
  const dark = useThemeStore((s) => s.theme) === 'dark'
  const colors = { rent: dark ? '#3b82f6' : '#2563eb', expenses: '#ea580c' }
  // Security is the resident's money, held and given back, so the chart and "Left" use rent only.
  const lines = [['rent', 'Rent'], ['expenses', 'Expenses']].filter(([key]) => data.months[0] && key in data.months[0])
  const columns = [['rent', 'Rent'], ['security', 'Security'], ['expenses', 'Expenses']].filter(([key]) => data.months[0] && key in data.months[0])
  const short = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })
  const now = data.months.at(-1) || {}
  const before = data.months.at(-2)
  const vs = (key) => (before && key in before ? versus(now[key], before[key], before.month) : null)
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {'rent' in now ? <Stat icon={Wallet} tone="blue" label="Rent collected" value={formatINR(now.rent)} hint={<>For {monthLabel(month)} bills{vs('rent') ? <span className="block">{vs('rent')}</span> : null}</>} /> : null}
        {'security' in now ? <Stat icon={BadgeCheck} tone="purple" label="Security received" value={formatINR(now.security)} hint="Held for residents, not income" /> : null}
        {'expenses' in now ? <Stat icon={IndianRupee} tone="orange" label="Spent" value={formatINR(now.expenses)} hint={<>{monthLabel(month)}{vs('expenses') ? <span className="block">{vs('expenses')}</span> : null}</>} /> : null}
        {'rent' in now && 'expenses' in now ? <Stat icon={CheckCircle2} tone="green" label="Left" value={formatINR(now.rent - now.expenses)} hint="Rent collected minus spent" colorValue={now.rent >= now.expenses} /> : null}
      </div>
      {'rent' in now ? <p className="-mt-2 text-xs text-ink-500">Rent collected counts rent paid for this month's bills, whenever it came in. Security received is money held for residents and is given back, so it is shown apart and not counted in "Left".</p> : null}
      {data.advance ? (
        <Panel title="Advance rent">
          <div className="grid grid-cols-2 gap-3 text-sm xl:grid-cols-4">
            {[[`Received in ${monthLabel(month)}`, data.advance.received], [`Used for rent in ${monthLabel(month)}`, data.advance.used], [`Given back in ${monthLabel(month)}`, data.advance.refunded], ['Still held now', data.advance.held]].map(([label, value]) => (
              <div key={label}><p className="text-ink-600">{label}</p><p className="text-lg font-bold text-ink-950">{formatINR(value)}</p></div>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-500">Rent paid from an advance counts in "Rent collected" for the month it pays.</p>
        </Panel>
      ) : null}
      <Panel title="Last six months">
        <div className="mb-2 flex justify-end"><Button variant="secondary" size="sm" onClick={() => downloadCsv(`money-${month}`, [['label', 'Month'], ...columns.map(([key, label]) => [key, label]), ...('rent' in now && 'expenses' in now ? [['left', 'Left']] : [])], data.months.map((m) => ({ ...m, label: monthLabel(m.month), left: 'rent' in m && 'expenses' in m ? m.rent - m.expenses : '' })))}><Download size={15} /> CSV</Button></div>
        <div className="mb-2 flex gap-4">{lines.map(([key, label]) => <span key={key} className="inline-flex items-center gap-1.5 text-xs text-ink-700"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[key] }} aria-hidden="true" />{label}</span>)}</div>
        <div className="h-64">
          <ResponsiveContainer>
            <BarChart data={data.months} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke={chart.line} />
              <XAxis dataKey="month" tickFormatter={short} tick={{ fill: chart.text, fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={shortINR} width={56} tick={{ fill: chart.text, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: chart.cursor }} labelFormatter={monthLabel} formatter={(v, label) => [formatINR(v), label]} contentStyle={{ borderRadius: 12, border: '1px solid var(--color-line)', background: 'var(--color-paper)', color: 'var(--color-ink-950)', fontSize: 12 }} />
              {lines.map(([key, label]) => <Bar key={key} dataKey={key} name={label} fill={colors[key]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-ink-600"><th className="py-1">Month</th>{columns.map(([key, label]) => <th key={key} className="py-1 text-right">{label}</th>)}{'rent' in now && 'expenses' in now ? <th className="py-1 text-right">Left</th> : null}</tr></thead>
            <tbody>{data.months.map((m) => <tr key={m.month} className="border-t border-line"><td className="py-1.5">{monthLabel(m.month)}</td>{columns.map(([key]) => <td key={key} className="tabular py-1.5 text-right">{formatINR(m[key])}</td>)}{'rent' in m && 'expenses' in m ? <td className={`tabular py-1.5 text-right font-semibold ${m.rent - m.expenses < 0 ? 'text-danger' : ''}`}>{formatINR(m.rent - m.expenses)}</td> : null}</tr>)}</tbody>
          </table>
        </div>
      </Panel>
      <ByProperty title={`By property · ${monthLabel(month)}`} name={`money-by-property-${month}`} rows={data.byProperty} columns={[...('rent' in now ? [['rent', 'Rent', true], ['security', 'Security', true]] : []), ...('expenses' in now ? [['expenses', 'Spent', true]] : [])]} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title={`Spent on · ${monthLabel(month)}`}><Ranking rows={data.byCategory} money onOpen={setOpen} /></Panel>
        <Panel title={`Collected by · ${monthLabel(month)}`}><Ranking rows={data.byMethod} money /></Panel>
      </div>
      {open ? <ExpenseBreakdown title={`${words(open)} · ${monthLabel(month)}`} queryKey={['report', month, propertyId, open]} load={() => expenseApi.report({ range: 'CUSTOM', from: `${month}-01`, to: lastDay(month), ...(propertyId ? { propertyId } : {}) }).then((x) => x.rows.filter((e) => e.category === open))} onClose={() => setOpen(null)} /> : null}
    </div>
  )
}

function Beds({ beds, deposits }) {
  const t = beds?.totals
  const lived = t ? t.OCCUPIED + t.VACATING : 0
  return (
    <div className="grid grid-cols-1 gap-4">
      {t ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat icon={BedDouble} tone="green" label="Occupied" value={lived} hint={`${t.VACATING} on notice`} />
            <Stat icon={DoorOpen} tone="blue" label="Vacant" value={t.VACANT} hint="Free to book" colorValue={Boolean(t.VACANT)} />
            <Stat icon={Clock} tone="orange" label="Booked" value={t.BOOKED} hint="Held for someone moving in" />
            <Stat icon={AlertTriangle} tone="red" label="Under maintenance" value={t.MAINTENANCE} hint="Cannot be booked" />
          </div>
          <Card className="p-4"><Meter label="Beds with someone living there" part={lived} whole={t.total} /></Card>
          <ByProperty title="Beds by property" name="beds-by-property" rows={beds.byProperty.map((r) => ({ ...r, lived: r.OCCUPIED + r.VACATING }))} columns={[['total', 'Beds'], ['lived', 'Occupied'], ['VACATING', 'On notice'], ['BOOKED', 'Booked'], ['VACANT', 'Vacant'], ['MAINTENANCE', 'Maintenance']]} />
        </>
      ) : null}
      {deposits ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            <Stat icon={ShieldCheck} tone="purple" label="Security held now" value={formatINR(deposits.held)} hint={`${deposits.residents} residents · to be given back`} />
            <Stat icon={Wallet} tone="blue" label="Used for rent" value={formatINR(deposits.usedForRent)} hint="Taken from security for rent" />
            <Stat icon={Clock} tone="orange" label="Still to receive" value={formatINR(deposits.stillToReceive)} hint="Agreed security not yet paid" colorValue={Boolean(deposits.stillToReceive)} />
          </div>
          <ByProperty title="Security by property" name="security-by-property" rows={deposits.byProperty} columns={[['held', 'Held now', true], ['stillToReceive', 'Still to receive', true]]} />
        </>
      ) : null}
    </div>
  )
}

function Work({ complaints, funnel, month }) {
  const rows = (map) => Object.entries(map || {}).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount)
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {funnel ? (
        <Panel title={`Leads in ${monthLabel(month)}`} to="/enquiries" className="lg:col-span-2">
          <div className="grid gap-3">
            <p className="text-sm text-ink-700"><strong className="text-ink-950">{funnel.leads}</strong> new leads{funnel.lost ? ` · ${funnel.lost} lost` : ''}</p>
            <Meter label="Saw a room" part={funnel.visited} whole={funnel.leads} tone="bg-info" />
            <Meter label="Booked" part={funnel.booked} whole={funnel.leads} tone="bg-info" />
            <Meter label="Moved in" part={funnel.movedIn} whole={funnel.leads} />
            <p className="text-xs text-ink-600">These count only the leads that came in this month.</p>
            {funnel.happened ? (
              <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-700">
                In {monthLabel(month)} in all: <strong className="text-ink-950">{funnel.happened.booked}</strong> {funnel.happened.booked === 1 ? 'booking' : 'bookings'} and <strong className="text-ink-950">{funnel.happened.movedIn}</strong> {funnel.happened.movedIn === 1 ? 'move-in' : 'move-ins'}, including leads from earlier months.
              </p>
            ) : null}
            {funnel.rows?.length ? (
              <div className="flex justify-end"><Button variant="secondary" size="sm" onClick={() => downloadCsv(`leads-${month}`, [['name', 'Name'], ['phone', 'Mobile'], ['property', 'Property'], ['source', 'Came from'], ['status', 'Status'], ['createdOn', 'Came in on']], funnel.rows.map((r) => ({ ...r, createdOn: r.createdOn.split('-').reverse().join('/') })))}><Download size={15} /> Download leads (CSV)</Button></div>
            ) : null}
          </div>
        </Panel>
      ) : null}
      {complaints ? (
        <>
          <Panel title="All complaints by status" to="/complaints"><Ranking rows={rows(complaints.byStatus)} /></Panel>
          <Panel title="Open complaints by type"><Ranking rows={rows(complaints.byCategory)} /></Panel>
        </>
      ) : null}
    </div>
  )
}

export function ReportsPage() {
  const current = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const [params, setParams] = useSearchParams()
  const [propertyId, setPropertyId] = useState(current || '')
  useEffect(() => setPropertyId(current || ''), [current])
  const [month, setMonth] = useState(todayIndia().slice(0, 7))
  const query = useQuery({ queryKey: ['report', 'summary', propertyId, month], queryFn: () => reportApi.summary({ month, ...(propertyId ? { propertyId } : {}) }), placeholderData: (previous) => previous, refetchOnMount: 'always' })
  const data = query.data
  const tabs = [
    data?.rent && { id: 'rent', label: 'Rent' },
    data?.documents && { id: 'documents', label: 'Documents' },
    data?.agreements && { id: 'agreements', label: 'Agreements' },
    data?.money && { id: 'money', label: 'Money' },
    (data?.beds || data?.deposits) && { id: 'beds', label: 'Beds & security' },
    (data?.complaints || data?.funnel) && { id: 'work', label: 'Leads & complaints' },
  ].filter(Boolean)
  const tab = tabs.some((t) => t.id === params.get('tab')) ? params.get('tab') : tabs[0]?.id

  return (
    <div>
      <PageHeader title="Reports" description="Who has paid, whose papers are in order, and where the money went." />
      <div className="mb-4 grid gap-3 sm:grid-cols-[260px_200px]">
        <Select value={propertyId} aria-label="Property" onChange={(e) => setPropertyId(e.target.value)}>
          <option value="">All properties</option>
          {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </Select>
        <Input type="month" aria-label="Month" value={month} max={todayIndia().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      {query.isLoading ? <TableSkeleton rows={6} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {data && !tabs.length ? <EmptyState title="No reports for your access" /> : null}
      {tabs.length ? (
        <>
          <div className="mb-4 overflow-x-auto"><Tabs value={tab} onChange={(next) => setParams({ tab: next }, { replace: true })} tabs={tabs} /></div>
          <div className={query.isPlaceholderData ? 'opacity-60' : ''}>
            {tab === 'rent' ? <Rent data={data.rent} month={data.month} onMonth={setMonth} /> : null}
            {tab === 'documents' ? <Documents data={data.documents} /> : null}
            {tab === 'agreements' ? <Agreements data={data.agreements} /> : null}
            {tab === 'money' ? <Money data={data.money} month={data.month} propertyId={propertyId} /> : null}
            {tab === 'beds' ? <Beds beds={data.beds} deposits={data.deposits} /> : null}
            {tab === 'work' ? <Work complaints={data.complaints} funnel={data.funnel} month={data.month} /> : null}
          </div>
        </>
      ) : null}
    </div>
  )
}
