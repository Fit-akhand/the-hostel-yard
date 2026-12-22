import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import {
  EmptyState,
  ErrorState,
  StatusBadge,
  TableSkeleton,
} from '../ui'
import { cx } from '../../utils/format'
import { asArray } from '../../utils/collections'

// Where a column goes on a phone. A column can say so itself with `phone`:
// title | value (right, bold) | badge (right, below) | sub (under the title) | line (its own line) | action (buttons) | fact (label and value).
function placeOf(col, index) {
  if (col.phone) return col.phone
  if (index === 0) return 'title'
  if (!col.header) return 'action'
  if (col.key === 'status') return 'badge'
  return 'fact'
}

function PhoneRow({ row, columns, to, onClick }) {
  const at = { title: [], value: [], badge: [], sub: [], line: [], action: [], fact: [] }
  columns.forEach((col, i) => {
    const shown = col.render ? col.render(row) : row[col.key]
    if (shown === null || shown === undefined || shown === '' || shown === false) return
    at[placeOf(col, i)]?.push({ key: col.key, header: col.header, shown })
  })
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug text-ink-950">{at.title.map((c) => <span key={c.key}>{c.shown}</span>)}</span>
        {at.sub.length ? (
          <span className="mt-0.5 block text-[13px] leading-snug text-ink-600">
            {at.sub.map((c, i) => <span key={c.key}>{i ? ' · ' : ''}{c.shown}</span>)}
          </span>
        ) : null}
        {at.line.map((c) => <span key={c.key} className="mt-1 block text-[13px] text-ink-600">{c.shown}</span>)}
        {at.fact.length ? (
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] leading-snug">
            {at.fact.map((c) => <span key={c.key} className="min-w-0"><span className="text-ink-500">{c.header}</span> <span className="inline-block font-medium text-ink-900 tabular">{c.shown}</span></span>)}
          </span>
        ) : null}
      </span>
      {at.value.length || at.badge.length ? (
        <span className="flex max-w-[45%] shrink-0 flex-col items-end gap-1 text-right">
          {at.value.map((c) => <span key={c.key} className="text-[15px] font-bold text-ink-950 tabular">{c.shown}</span>)}
          {at.badge.map((c) => <span key={c.key} className="text-[13px]">{c.shown}</span>)}
        </span>
      ) : null}
      {to || onClick ? <ChevronRight size={16} className="shrink-0 text-ink-400" aria-hidden="true" /> : null}
    </>
  )
  const shape = 'flex w-full items-center gap-3 px-4 py-3 text-left'
  const press = 'transition-colors active:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-none'
  return (
    <li className="border-b border-line/70 last:border-b-0">
      {to ? <Link to={to} className={cx(shape, press)}>{body}</Link>
        : onClick ? <button type="button" onClick={onClick} className={cx(shape, press)}>{body}</button>
          : <div className={shape}>{body}</div>}
      {/* Buttons sit outside the row, so tapping one never opens the row. */}
      {at.action.length ? <div className="-mt-1 flex flex-wrap gap-2 px-4 pb-3 empty:hidden">{at.action.map((c) => <div key={c.key}>{c.shown}</div>)}</div> : null}
    </li>
  )
}

export function DataTable({
  columns,
  rows,
  loading,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  rowTo,
  onRowClick,
}) {
  const safeRows = asArray(rows)
  const safeColumns = asArray(columns)

  if (loading) return <TableSkeleton />

  if (error) {
    return (
      <ErrorState
        message={error.message || String(error)}
        onRetry={onRetry}
      />
    )
  }

  if (!safeRows.length) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    )
  }

  return (
    <>
      {/* Desktop */}
      <div className="hidden overflow-hidden rounded-xl border border-line/80 bg-card shadow-[0_1px_2px_rgba(18,26,47,.03)] md:block">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-ink-50/70">
              <tr>
                {safeColumns.map((col) => (
                  <th
                    key={col.key}
                    className="whitespace-nowrap border-b border-line px-4 py-3.5 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400"
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {safeRows.map((row) => {
                const id = row._id || row.id

                const cells = safeColumns.map((col) => (
                  <td
                    key={col.key}
                    className="px-4 py-3.5 align-middle text-ink-800"
                  >
                    {col.render
                      ? col.render(row)
                      : row[col.key]}
                  </td>
                ))

                const className = cx(
                  'border-b border-line/70 last:border-b-0',
                  'transition-colors duration-150',
                  'hover:bg-ink-50/60',
                  onRowClick && 'cursor-pointer'
                )

                if (rowTo) {
                  return (
                    <tr key={id} className={className}>
                      <td
                        colSpan={safeColumns.length}
                        className="p-0"
                      >
                        <Link
                          to={rowTo(row)}
                          className="grid focus-visible:bg-ink-50"
                          style={{
                            gridTemplateColumns: `repeat(${safeColumns.length}, minmax(0, 1fr))`,
                          }}
                        >
                          {safeColumns.map((col) => (
                            <span
                              key={col.key}
                              className="px-4 py-3.5"
                            >
                              {col.render
                                ? col.render(row)
                                : row[col.key]}
                            </span>
                          ))}
                        </Link>
                      </td>
                    </tr>
                  )
                }

                return (
                  <tr
                    key={id}
                    className={className}
                    onClick={() => onRowClick?.(row)}
                  >
                    {cells}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Phone: one compact row per record. Every column is shown somewhere, so no button or figure is lost. */}
      <ul className="overflow-hidden rounded-2xl border border-line/80 bg-card shadow-[0_1px_3px_rgba(15,23,42,0.04)] md:hidden">
        {safeRows.map((row) => (
          <PhoneRow key={row._id || row.id} row={row} columns={safeColumns} to={rowTo?.(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} />
        ))}
      </ul>
    </>
  )
}

export { StatusBadge }