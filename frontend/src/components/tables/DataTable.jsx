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

      {/* Mobile */}
      <div className="grid gap-2.5 md:hidden">
        {safeRows.map((row) => {
          const id = row._id || row.id
          const [primary, ...rest] = safeColumns
          const secondary = rest.slice(0, 4)
          const clickable = Boolean(rowTo || onRowClick)

          const content = (
            <div
              className={cx(
                'rounded-2xl border border-line/80 bg-card p-4',
                'shadow-[0_1px_3px_rgba(15,23,42,0.04)]',
                'transition-all duration-150',
                clickable && 'active:scale-[0.99] hover:border-ink-200 hover:shadow-md'
              )}
            >
              {primary ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 text-[15px] font-semibold text-ink-950">
                    {primary.render ? primary.render(row) : row[primary.key]}
                  </div>
                  {clickable ? (
                    <ChevronRight size={17} className="shrink-0 text-ink-400" aria-hidden="true" />
                  ) : null}
                </div>
              ) : null}

              {secondary.length ? (
                <div className={cx('grid grid-cols-2 gap-x-4 gap-y-2.5', primary && 'mt-3 border-t border-line/60 pt-3')}>
                  {secondary.map((col) => (
                    <div key={col.key} className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-ink-400">
                        {col.header}
                      </p>
                      <div className="mt-0.5 truncate text-sm font-medium text-ink-900 tabular">
                        {col.render ? col.render(row) : row[col.key]}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )

          if (rowTo) {
            return (
              <Link key={id} to={rowTo(row)}>
                {content}
              </Link>
            )
          }

          return (
            <button
              key={id}
              type="button"
              className="w-full text-left"
              onClick={() => onRowClick?.(row)}
            >
              {content}
            </button>
          )
        })}
      </div>
    </>
  )
}

export { StatusBadge }