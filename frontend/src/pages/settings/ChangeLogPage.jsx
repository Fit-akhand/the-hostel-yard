import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { changeLogApi } from '../../services/apis'
import { Badge, EmptyState, ErrorState, PageHeader, TableSkeleton } from '../../components/ui'
import { asArray } from '../../utils/collections'
import { formatDateTime } from '../../utils/format'

const AREAS = { '': 'Everything', TENANT: 'Residents', RENT: 'Rent', PRICE: 'Prices', PAYMENT_DETAILS: 'Payment details', MAINTENANCE: 'Maintenance access', SALARY: 'Employees & salary' }

export function ChangeLogPage() {
  const [area, setArea] = useState('')
  const log = useQuery({ queryKey: ['change-log', area], queryFn: () => changeLogApi.list(area ? { area } : {}) })
  const rows = asArray(log.data?.changes ?? log.data)
  return (
    <div>
      <PageHeader title="Change log" description="Who changed what, newest first. Only you can see this." />
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {Object.entries(AREAS).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setArea(key)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${area === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-line text-ink-600'}`}>{label}</button>
        ))}
      </div>
      {log.isLoading ? <TableSkeleton /> : log.isError ? <ErrorState error={log.error} onRetry={log.refetch} /> : !rows.length ? (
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
