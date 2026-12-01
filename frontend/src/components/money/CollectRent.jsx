import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Input } from '../ui'
import { Modal } from '../modals/Modal'
import { Empty } from '../dashboard/parts'
import { DueList } from './DueList'
import { usePropertyStore } from '../../store/propertyStore'
import { asArray } from '../../utils/collections'

// Take rent at the desk: search the name, tap it, and pay without leaving the list.
export function CollectRent({ open, onClose }) {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [search, setSearch] = useState('')
  const query = useQuery({ queryKey: ['collectable', propertyId], queryFn: () => paymentApi.collectable(propertyId ? { propertyId } : {}), enabled: open, refetchOnMount: 'always' })
  if (!open) return null
  const q = search.trim().toLowerCase()
  const dues = asArray(query.data?.dues)
    .map((d) => ({ ...d, status: d.overdue ? 'OVERDUE' : d.paidAmount ? 'PARTIAL' : 'PENDING', canCollect: true }))
    .filter((d) => !q || [d.name, d.phone, d.place, d.property].join(' ').toLowerCase().includes(q))
  const close = () => { setSearch(''); onClose() }

  return (
    <Modal open wide title="Collect rent" onClose={close}>
      <div className="grid grid-cols-1 gap-3">
        <Input type="search" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone or room…" aria-label="Search who is paying" />
        {query.isLoading ? <p className="text-sm text-ink-600">Loading…</p> : null}
        {query.isError ? <p className="text-sm text-danger" role="alert">{query.error.message}</p> : null}
        {query.data && !dues.length ? <Empty>{q ? 'Nobody with pending rent matches.' : 'No rent is pending.'}</Empty> : null}
        <DueList dues={dues} resetKey={q} />
      </div>
    </Modal>
  )
}
