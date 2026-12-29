import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { expenseApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, Field, Input, Select, StatCard, TableSkeleton } from '../../components/ui'
import { ExpenseBreakdown, OpenTotal } from '../../components/money/ExpenseBreakdown'
import { downloadXlsx } from '../../utils/xlsx'
import { printArea } from '../../utils/print'
import { isApp } from '../../native/platform'
import { toast } from '../../store/toastStore'
import { monthLabel, todayIndia } from '../../utils/dates'
import { formatDate, formatINR } from '../../utils/format'

const RANGES = { THIS_MONTH: 'This month', LAST_MONTH: 'Last month', FINANCIAL_YEAR: 'This financial year', CUSTOM: 'Chosen dates' }
const words = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())
const GROUPS = [['byProperty', 'By property'], ['byCategory', 'By category'], ['byPaidTo', 'By paid to'], ['byPaidBy', 'By who paid'], ['byPerson', 'By who added']]
const label = (key, value) => (key === 'byCategory' ? words(value) : value)
// Which entries a line of each list is made of. Names are matched the way the totals are made.
const plain = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase() || 'not written'
const IN_GROUP = {
  byProperty: (r, name) => r.property === name, byCategory: (r, name) => r.category === name, byPaidTo: (r, name) => plain(r.paidTo) === plain(name),
  byPaidBy: (r, name) => r.paidBy === name, byPerson: (r, name) => r.addedBy === name,
}

const save = (data) => {
  if (isApp) { toast.error('Excel download is not in the app yet. Open this on the website.'); return }
  const rows = [['Date', 'Property', 'Category', 'Paid to / where', 'Salary of', 'Description', 'Method', 'Paid by', 'Added by', 'Amount (₹)'],
    ...data.rows.map((r) => [formatDate(r.date), r.property, words(r.category), r.paidTo, r.salaryMonth ? monthLabel(r.salaryMonth) : '', r.description, words(r.method), r.paidBy, r.addedBy, r.amount]),
    ['', '', '', '', '', '', '', '', 'Total', data.total]]
  downloadXlsx(`expenses-${data.from}-to-${data.to}`, [
    { name: 'Expenses', rows },
    ...GROUPS.map(([key, title]) => ({ name: title, rows: [[title.replace('By ', ''), 'Entries', 'Amount (₹)'], ...data[key].map((g) => [label(key, g.label), g.count, g.total])] })),
  ])
}

export function ExpenseSummary({ propertyId }) {
  const [range, setRange] = useState('THIS_MONTH')
  const [dates, setDates] = useState({ from: `${todayIndia().slice(0, 7)}-01`, to: todayIndia() })
  const [open, setOpen] = useState(null)
  const params = { range, ...(range === 'CUSTOM' ? dates : {}), ...(propertyId ? { propertyId } : {}) }
  const ready = range !== 'CUSTOM' || (dates.from && dates.to && dates.from <= dates.to)
  const query = useQuery({ queryKey: ['expense-report', params], queryFn: () => expenseApi.report(params), enabled: Boolean(ready), placeholderData: (previous) => previous })
  const data = query.data

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Period"><Select value={range} onChange={(e) => setRange(e.target.value)}>{Object.entries(RANGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {range === 'CUSTOM' ? (
          <>
            <Field label="From"><Input type="date" value={dates.from} max={dates.to} onChange={(e) => setDates({ ...dates, from: e.target.value })} /></Field>
            <Field label="To" error={ready ? undefined : 'Choose a date on or after the start.'}><Input type="date" value={dates.to} min={dates.from} onChange={(e) => setDates({ ...dates, to: e.target.value })} /></Field>
          </>
        ) : null}
      </div>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {data ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={!data.count} onClick={() => save(data)}><Download size={15} /> Excel</Button>
            <Button size="sm" variant="secondary" disabled={!data.count} onClick={printArea}><Printer size={15} /> Print</Button>
          </div>
          <div className="print-area grid gap-4">
            <p className="text-sm font-semibold text-ink-950">Expenses from {formatDate(data.from)} to {formatDate(data.to)}</p>
            <div className="grid gap-3 sm:grid-cols-2"><StatCard label="Total spent" value={formatINR(data.total)} hint={data.count ? <OpenTotal className="font-semibold text-brand" onClick={() => setOpen({ title: 'Total spent', rows: data.rows })}>See breakdown</OpenTotal> : null} /><StatCard label="Entries" value={data.count} /></div>
            {!data.count ? <EmptyState title="No expenses in this period" /> : (
              <div className="grid gap-4 md:grid-cols-2">
                {GROUPS.map(([key, title]) => (
                  <Card key={key} className="p-4">
                    <h2 className="mb-1 font-semibold text-ink-950">{title}</h2>
                    <ul className="text-sm">
                      {data[key].map((g) => (
                        <li key={g.label} className="border-t border-line">
                          <OpenTotal onClick={() => setOpen({ title: label(key, g.label), rows: data.rows.filter((r) => IN_GROUP[key](r, g.label)) })}>
                            <span className="flex justify-between gap-2"><span className="min-w-0 break-words text-ink-800">{label(key, g.label)} <span className="text-xs text-ink-500">({g.count})</span></span><span className="shrink-0 font-semibold text-ink-950">{formatINR(g.total)}</span></span>
                          </OpenTotal>
                        </li>
                      ))}
                    </ul>
                  </Card>
                ))}
              </div>
            )}
            {data.count ? (
              <Card className="p-4 md:overflow-x-auto">
                {/* On a phone each entry is a small block, so nothing has to be dragged sideways. Wide screens and print get the table. */}
                <table className="block w-full text-sm md:table md:min-w-[640px] print:table">
                  <thead className="hidden md:table-header-group print:table-header-group"><tr className="text-left text-ink-500">{['Date', 'Property', 'Category', 'Paid to / where', 'Paid by', 'Added by', 'Amount'].map((h) => <th key={h} className="py-1.5 pr-3 font-medium last:text-right">{h}</th>)}</tr></thead>
                  <tbody className="block md:table-row-group print:table-row-group">
                    {data.rows.map((r) => (
                      <tr key={r._id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-t border-line py-2 align-top first:border-t-0 md:table-row md:py-0 md:first:border-t print:table-row">
                        <td className="font-semibold whitespace-nowrap md:table-cell md:py-1.5 md:pr-3 md:font-normal print:table-cell">{formatDate(r.date)}</td>
                        <td className="col-span-2 text-ink-600 md:table-cell md:py-1.5 md:pr-3 md:text-inherit print:table-cell">{r.property}</td>
                        <td className="col-span-2 text-ink-600 md:table-cell md:py-1.5 md:pr-3 md:text-inherit print:table-cell">{words(r.category)}</td>
                        <td className="col-span-2 md:table-cell md:py-1.5 md:pr-3 print:table-cell">{r.paidTo || '—'}{r.description ? <span className="block text-xs text-ink-500">{r.description}</span> : null}</td>
                        <td className="col-span-2 text-ink-600 md:table-cell md:py-1.5 md:pr-3 md:text-inherit print:table-cell"><span className="md:hidden print:hidden">Paid by </span>{r.paidBy}<span className="text-xs text-ink-500"> · {words(r.method)}</span></td>
                        <td className="col-span-2 text-xs text-ink-500 md:table-cell md:py-1.5 md:pr-3 md:text-sm md:text-inherit print:table-cell"><span className="md:hidden print:hidden">Added by </span>{r.addedBy}</td>
                        <td className="col-start-2 row-start-1 text-right font-semibold md:table-cell md:py-1.5 md:font-normal print:table-cell">{formatINR(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            ) : null}
          </div>
          {open ? <ExpenseBreakdown {...open} onClose={() => setOpen(null)} /> : null}
        </>
      ) : null}
    </div>
  )
}
