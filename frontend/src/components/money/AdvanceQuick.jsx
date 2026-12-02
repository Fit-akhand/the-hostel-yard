import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { tenantApi } from '../../services/apis'
import { Input } from '../ui'
import { Modal } from '../modals/Modal'
import { ResidentAvatar } from '../people/ResidentAvatar'
import { AdvanceFormModal } from './AdvanceForm'
import { usePropertyStore } from '../../store/propertyStore'
import { asArray } from '../../utils/collections'

// Quick action: find the resident, then take the advance and say which month it is for.
export function AdvanceQuick({ open, onClose }) {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState(null)
  const residents = useQuery({ queryKey: ['tenants', { status: 'ACTIVE', propertyId, for: 'advance' }], queryFn: () => tenantApi.list({ status: 'ACTIVE', ...(propertyId ? { propertyId } : {}) }), enabled: open })
  if (!open) return null
  if (picked) return <AdvanceFormModal tenant={picked} onClose={() => { setPicked(null); setSearch(''); onClose() }} />
  const q = search.trim().toLowerCase()
  const list = asArray(residents.data).filter((t) => !q || [t.name, t.phone].join(' ').toLowerCase().includes(q)).slice(0, 30)
  return (
    <Modal open wide title="Advance payment" onClose={onClose}>
      <div className="grid grid-cols-1 gap-3">
        <Input type="search" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the resident’s name or phone…" aria-label="Search the resident" />
        {residents.isLoading ? <p className="text-sm text-ink-600">Loading…</p> : null}
        {residents.data && !list.length ? <p className="text-sm text-ink-600">Nobody matches.</p> : null}
        <ul className="grid grid-cols-1 gap-2">
          {list.map((t) => (
            <li key={t._id}>
              <button type="button" onClick={() => setPicked(t)} className="flex w-full items-center gap-3 rounded-2xl border border-line p-3 text-left hover:border-brand">
                <ResidentAvatar tenantId={t._id} name={t.name} pictureAt={t.profilePictureAt} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-ink-950">{t.name}</span><span className="block truncate text-xs text-ink-500">{t.phone}</span></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
