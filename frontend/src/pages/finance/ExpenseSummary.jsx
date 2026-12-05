import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { expenseApi } from '../../services/apis'
import { Button, Card, EmptyState, ErrorState, Field, Input, Select, StatCard, TableSkeleton } from '../../components/ui'
import { downloadXlsx } from '../../utils/xlsx'
import { printArea } from '../../utils/print'
import { isApp } from '../../native/platform'
import { toast } from '../../store/toastStore'
import { todayIndia } from '../../utils/dates'
import { formatDate, formatINR } from '../../utils/format'

const RANGES = { THIS_MONTH: 'This month', LAST_MONTH: 'Last month', FINANCIAL_YEAR: 'This financial year', CUSTOM: 'Chosen dates' }
const words = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())
const GROUPS = [['byProperty', 'By property'], ['byCategory', 'By category'], ['byPaidTo', 'By paid to'], ['byPerson', 'By who added']]
const label = (key, value) => (key === 'byCategory' ? words(value) : value)

const save = (data) => {
  if (isApp) { toast.error('Excel download is not in the app yet. Open this on the website.'); return }
  const rows = [['Date', 'Property', 'Category', 'Paid to / where', 'Description', 'Paid by', 'Added by', 'Amount (₹)'],
    ...data.rows.map((r) => [formatDate(r.date), r.property, words(r.category), r.paidTo, r.description, words(r.method), r.addedBy, r.amount]),
    ['', '', '', '', '', '', 'Total', data.total]]
  downloadXlsx(`expenses-${data.from}-to-${data.to}`, [
    { name: 'Expenses', rows },
    ...GROUPS.map(([key, title]) => ({ name: title, rows: [[title.replace('By ', ''), 'Entries', 'Amount (₹)'], ...data[key].map((g) => [label(key, g.label), g.count, g.total])] })),
  ])
}

export function ExpenseSummary({ propertyId }) {
  const [range, setRange] = useState('THIS_MONTH')
  const [dates, setDates] = useState({ from: `${todayIndia().slice(0, 7)}-01`, to: todayIndia() })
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
            <div className="grid gap-3 sm:grid-cols-2"><StatCard label="Total spent" value={formatINR(data.total)} /><StatCard label="Entries" value={data.count} /></div>
            {!data.count ? <EmptyState title="No expenses in this period" /> : (
              <div className="grid gap-4 md:grid-cols-2">
                {GROUPS.map(([key, title]) => (
                  <Card key={key} className="p-4">
                    <h2 className="mb-1 font-semibold text-ink-950">{title}</h2>
                    <table className="w-full text-sm">
                      <tbody>
                        {data[key].map((g) => (
                          <tr key={g.label} className="border-t border-line">
                            <th scope="row" className="py-1.5 pr-2 text-left font-normal text-ink-800">{label(key, g.label)} <span className="text-xs text-ink-500">({g.count})</span></th>
                            <td className="py-1.5 text-right font-semibold text-ink-950">{formatINR(g.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Card>
                ))}
              </div>
            )}
            {data.count ? (
              <Card className="overflow-x-auto p-4">
                <table className="w-full min-w-[640px] text-sm">
                  <thead><tr className="text-left text-ink-500">{['Date', 'Property', 'Category', 'Paid to / where', 'Added by', 'Amount'].map((h) => <th key={h} className="py-1.5 pr-3 font-medium last:text-right">{h}</th>)}</tr></thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r._id} className="border-t border-line align-top">
                        <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(r.date)}</td><td className="py-1.5 pr-3">{r.property}</td><td className="py-1.5 pr-3">{words(r.category)}</td>
                        <td className="py-1.5 pr-3">{r.paidTo || '—'}{r.description ? <span className="block text-xs text-ink-500">{r.description}</span> : null}</td>
                        <td className="py-1.5 pr-3">{r.addedBy}</td><td className="py-1.5 text-right">{formatINR(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  )
}
