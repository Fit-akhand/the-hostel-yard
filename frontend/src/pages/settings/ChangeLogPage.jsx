import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { changeLogApi } from '../../services/apis'
import { Badge, EmptyState, ErrorState, PageHeader, TableSkeleton } from '../../components/ui'
import { asArray } from '../../utils/collections'
import { formatDateTime } from '../../utils/format'

const AREAS = { '': 'Everything', TENANT: 'Residents', RENT: 'Rent', PRICE: 'Prices', PAYMENT_DETAILS: 'Payment details', MAINTENANCE: 'Maintenance access', SALARY: 'Employees & salary' }
const PROBLEMS = 'PROBLEMS'

// Failures on the server in the last 30 days. A person who meets one is shown the same code.
function Problems() {
  const query = useQuery({ queryKey: ['change-log', 'problems'], queryFn: changeLogApi.problems })
  const rows = asArray(query.data?.problems)
  if (query.isLoading) return <TableSkeleton />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  if (!rows.length) return <EmptyState title="No problems" description="If the app fails for someone, it is listed here for 30 days with the code they were shown." />
  return (
    <ul className="divide-y divide-line">
      {rows.map((p) => (
        <li key={p._id} className="py-3 text-sm">
          <p className="font-semibold text-ink-950">{p.code} <span className="font-normal text-ink-600">· {formatDateTime(p.createdAt)}</span></p>
          <p className="mt-1 break-all text-ink-800">{p.message || 'No details'}</p>
          <p className="mt-1 break-all text-xs text-ink-500">{p.method} {p.path}{p.role ? ` · ${p.role.replaceAll('_', ' ').toLowerCase()}` : ''}</p>
        </li>
      ))}
    </ul>
  )
}

export function ChangeLogPage() {
  const [area, setArea] = useState('')
  const log = useQuery({ queryKey: ['change-log', area], queryFn: () => changeLogApi.list(area ? { area } : {}), enabled: area !== PROBLEMS })
  const rows = asArray(log.data?.changes ?? log.data)
  return (
    <div>
      <PageHeader title="Change log" description="Who changed what, newest first. Only you can see this." />
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {[...Object.entries(AREAS), [PROBLEMS, 'Problems in the app']].map(([key, label]) => (
          <button key={key} type="button" onClick={() => setArea(key)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm max-sm:min-h-10 ${area === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-line text-ink-600'}`}>{label}</button>
        ))}
      </div>
      {area === PROBLEMS ? <Problems /> : log.isLoading ? <TableSkeleton /> : log.isError ? <ErrorState message={log.error.message} onRetry={log.refetch} /> : !rows.length ? (
        <EmptyState title="Nothing changed yet" description="Changes to residents, rent, prices and settlements will be listed here." />
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((c) => (
            <li key={c._id} className="py-3 text-sm">
              <p className="text-ink-900">{c.action}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
                <Badge>{AREAS[c.area] || c.area}</Badge>
                {c.property?.name ? <span>{c.property.name}</span> : null}
                {c.room?.roomNumber ? <span>Room {c.room.roomNumber}</span> : null}
                <span>by {c.byName || 'someone'} · {formatDateTime(c.createdAt)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
