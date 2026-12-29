import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Modal } from '../modals/Modal'
import { ErrorState, TableSkeleton } from '../ui'
import { cx, formatDate, formatINR, nameOf } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'
import { expenseWords, isOnlineMethod } from '../../utils/expenses'
import { groupExpenses, nameGroups } from '../../utils/expenseGroups'

const add = (rows) => rows.reduce((sum, r) => sum + r.amount, 0)
const entries = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`
// The lists of expenses come from different screens, each with its own field names.
const asRow = (e) => ({
  _id: e._id, category: e.category, type: e.type || e.otherType || '', paidTo: e.paidTo || '', salaryMonth: e.salaryMonth || '', description: e.description || '',
  method: e.method || e.paymentMethod, paidBy: e.paidBy || e.paidByName || '', amount: e.amount,
  day: e.date || e.day || (e.expenseDate ? todayIndia(new Date(e.expenseDate)) : ''),
  property: typeof e.property === 'string' ? e.property : e.property ? nameOf(e.property) : '',
})

// A total that opens what it is made of.
export const OpenTotal = ({ className, children, ...rest }) => (
  <button type="button" aria-haspopup="dialog" className={cx('flex min-h-11 w-full cursor-pointer items-center gap-1 rounded-lg text-left hover:text-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20', className)} {...rest}>
    <span className="min-w-0 flex-1">{children}</span><ChevronRight size={16} className="shrink-0 text-ink-400 print:hidden" aria-hidden="true" />
  </button>
)

function Entry({ row }) {
  const about = [row.salaryMonth && `For ${monthLabel(row.salaryMonth)}`, formatDate(row.day), expenseWords(row.method), row.property, row.paidBy && row.paidBy !== 'Not written' ? `paid by ${row.paidBy}` : ''].filter(Boolean).join(' · ')
  const body = <><span className="min-w-0"><span className="block break-words">{about}</span>{row.description ? <span className="block break-words text-xs text-ink-500">{row.description}</span> : null}</span><span className="tabular shrink-0">{formatINR(row.amount)}</span></>
  const look = 'flex min-h-11 items-center justify-between gap-3 py-2 text-sm text-ink-700'
  return <li>{row._id ? <Link to={`/expenses/${row._id}`} className={cx(look, 'hover:text-brand')}>{body}</Link> : <p className={look}>{body}</p>}</li>
}

function Total({ rows }) {
  const online = add(rows.filter((r) => isOnlineMethod(r.method)))
  const cash = add(rows.filter((r) => r.method === 'CASH'))
  const other = add(rows) - online - cash
  const ways = [['Cash', cash], ['Online', online], ['Other', other]].filter(([, sum]) => sum)
  return (
    <div className="mb-3 rounded-xl bg-ink-50 p-3">
      <p className="tabular text-2xl font-bold text-ink-950">{formatINR(add(rows))}</p>
      <p className="text-sm text-ink-600">{[entries(rows.length), ...ways.map(([label, sum]) => `${label} ${formatINR(sum)}`)].join(' · ')}</p>
    </div>
  )
}

// Types first; one type opens who was paid, with each payment under the name.
function Breakdown({ expenses }) {
  const [picked, setPicked] = useState(null)
  const rows = expenses.map(asRow)
  const types = groupExpenses(rows, (r) => r.category)
  const only = types.length === 1 ? types[0] : null
  const type = only || types.find((t) => t.label === picked)
  if (!rows.length) return <p className="text-sm text-ink-600">No expenses here.</p>
  if (!type) {
    return (
      <>
        <Total rows={rows} />
        <ul className="divide-y divide-line">
          {types.map((t) => (
            <li key={t.label}><OpenTotal onClick={() => setPicked(t.label)}><span className="flex justify-between gap-3 text-sm"><span>{expenseWords(t.label)} <span className="text-xs text-ink-500">({t.rows.length})</span></span><span className="tabular font-semibold">{formatINR(t.total)}</span></span></OpenTotal></li>
          ))}
        </ul>
      </>
    )
  }
  const names = nameGroups(type.rows)
  return (
    <>
      {only ? null : <button type="button" className="-mt-2 mb-1 inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-semibold text-brand" onClick={() => setPicked(null)}><ChevronLeft size={16} aria-hidden="true" /> All types</button>}
      {only ? null : <h3 className="mb-2 font-semibold text-ink-950">{expenseWords(type.label)}</h3>}
      <Total rows={type.rows} />
      <div className="grid gap-3">
        {names.map((n) => (
          <section key={n.label || '-'} className="rounded-xl border border-line px-3 pt-2.5">
            <h4 className="flex justify-between gap-3 border-b border-line pb-2 font-semibold text-ink-950"><span className="min-w-0 break-words">{n.label || 'Name not written'}</span><span className="tabular shrink-0">{formatINR(n.total)}</span></h4>
            <ul className="divide-y divide-line">{n.rows.map((r, i) => <Entry key={r._id || i} row={r} />)}</ul>
          </section>
        ))}
      </div>
      {names.some((n) => !n.label) && type.rows.some((r) => r._id) ? <p className="mt-3 text-xs text-ink-600">{type.label === 'SALARY' ? 'To put a name on a payment, open it, press Edit and choose the employee.' : 'To put a name on a payment, open it, press Edit and fill "Paid to".'}</p> : null}
    </>
  )
}

// Either `rows` that the screen already has, or `load` to fetch them when the total is opened.
export function ExpenseBreakdown({ title, rows, load, queryKey, onClose }) {
  const query = useQuery({ queryKey: ['expense-breakdown', ...(queryKey || [])], queryFn: load || (() => []), enabled: Boolean(load), refetchOnMount: 'always' })
  const list = rows || query.data
  return (
    <Modal open title={title} onClose={onClose}>
      {!list && query.isLoading ? <TableSkeleton rows={4} /> : null}
      {!list && query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {list ? <Breakdown expenses={list} /> : null}
    </Modal>
  )
}
