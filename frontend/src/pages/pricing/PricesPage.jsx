import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { pricingApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, TableSkeleton } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { floorName } from '../inventory/RoomMapForms'
import { usePropertyStore } from '../../store/propertyStore'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatDateTime, formatINR } from '../../utils/format'

const TYPE = { SINGLE: 'Single', DOUBLE: 'Double', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
const toForm = (values) => ({ monthlyRent: values.monthlyRent ?? '', deposit: values.deposit ?? '', facilities: (values.facilities || []).join(', ') })
const toBody = (form) => ({ monthlyRent: form.monthlyRent, deposit: form.deposit, facilities: form.facilities.split(',').map((a) => a.trim()).filter(Boolean) })
const money = (value) => (value === null || value === undefined ? 'Ask for price' : formatINR(value))

function PriceFields({ value, onChange, inherited }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Monthly rent (₹)" hint={inherited ? `Empty: the property's, ${money(inherited.monthlyRent)}` : 'Empty shows “Ask for price”'}><Input type="number" min="0" step="1" value={value.monthlyRent} onChange={set('monthlyRent')} /></Field>
        <Field label="Security deposit (₹)" hint={inherited ? `Empty: the property's, ${inherited.deposit == null ? 'not set' : formatINR(inherited.deposit)}` : '0 means no deposit'}><Input type="number" min="0" step="1" value={value.deposit} onChange={set('deposit')} /></Field>
      </div>
      <Field label="Facilities" hint={inherited ? 'Separate with commas. Empty: the property’s facilities.' : 'Separate with commas, for example: Wi-Fi, AC, Food included'}><Input value={value.facilities} onChange={set('facilities')} /></Field>
    </div>
  )
}

function RoomModal({ room, property, onClose, onSaved }) {
  const [form, setForm] = useState(() => toForm(room.own))
  const save = useMutation({ mutationFn: (body) => pricingApi.saveRoom(room._id, body), onSuccess: (data) => { toast.success('Room price saved.'); onSaved(data); onClose() }, onError: fail })
  return (
    <Modal open wide title={`Room ${room.roomNumber}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ monthlyRent: null, deposit: null, facilities: [] })}>Use the property’s</Button><Button loading={save.isPending} onClick={() => save.mutate(toBody(form))}>Save</Button></>}>
      <PriceFields value={form} onChange={setForm} inherited={property} />
    </Modal>
  )
}

function Residents({ propertyId }) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['pricing-residents', propertyId], queryFn: () => pricingApi.residents(propertyId) })
  const [picked, setPicked] = useState([])
  useEffect(() => setPicked([]), [propertyId, query.data])
  const residents = asArray(query.data?.residents)
  const differing = residents.filter((r) => r.differs)
  const apply = useMutation({
    mutationFn: () => pricingApi.applyToResidents(propertyId, differing.filter((r) => picked.includes(r.tenantId)).map((r) => ({ tenantId: r.tenantId, rent: r.price }))),
    onSuccess: (r) => { toast.success(`Rent changed for ${r.updated} resident${r.updated === 1 ? '' : 's'}.`); qc.invalidateQueries({ queryKey: ['pricing-residents'] }); qc.invalidateQueries({ queryKey: ['pricing-history'] }) },
    onError: (e) => { fail(e); query.refetch() },
  })
  const toggle = (id) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))

  return (
    <Card className="grid gap-3 p-5">
      <div>
        <h2 className="font-display text-lg text-ink-950">Current residents</h2>
        <p className="text-sm text-ink-600">Their rent changes only for the people you tick and confirm. Bills already raised stay as they are.</p>
      </div>
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !differing.length ? <p className="text-sm text-ink-600">Everyone’s rent already matches the price of their room, or no price is set.</p> : null}
      {differing.length ? (
        <>
          <label className="flex items-center gap-2 text-sm font-semibold text-ink-950">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={picked.length === differing.length} onChange={(e) => setPicked(e.target.checked ? differing.map((r) => r.tenantId) : [])} />
            Select all {differing.length}
          </label>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {differing.map((r) => (
              <li key={r.tenantId}>
                <label className="flex items-center gap-3 py-2.5 text-sm">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={picked.includes(r.tenantId)} onChange={() => toggle(r.tenantId)} />
                  <span className="min-w-0 flex-1"><span className="block font-medium text-ink-950">{r.name}</span><span className="block text-xs text-ink-500">Room {r.roomNumber}{r.bedNumber ? ` · Bed ${r.bedNumber}` : ''}</span></span>
                  <span className="text-right">{formatINR(r.currentRent)} → <strong className="text-ink-950">{formatINR(r.price)}</strong></span>
                </label>
              </li>
            ))}
          </ul>
          <div><Button disabled={!picked.length} loading={apply.isPending} onClick={() => { if (window.confirm(`Change the monthly rent of ${picked.length} resident${picked.length === 1 ? '' : 's'}? The new rent is used for bills raised from now on.`)) apply.mutate() }}>Change rent for {picked.length} selected</Button></div>
        </>
      ) : null}
    </Card>
  )
}

const FIELD = { monthlyRent: 'Rent', deposit: 'Deposit', facilities: 'Facilities', residentRent: 'Rent' }
const shown = (key, value) => (key === 'facilities' ? (value?.length ? value.join(', ') : 'none') : value == null ? 'not set' : formatINR(value))

export function PricesPage() {
  const qc = useQueryClient()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [chosen, setChosen] = useState('')
  useEffect(() => setChosen(''), [current])
  const propertyId = chosen || current || asArray(properties.data)[0]?._id || ''
  const query = useQuery({ queryKey: ['pricing', propertyId], queryFn: () => pricingApi.get(propertyId), enabled: Boolean(propertyId) })
  const history = useQuery({ queryKey: ['pricing-history', propertyId], queryFn: () => pricingApi.history(propertyId), enabled: Boolean(propertyId) })
  const [form, setForm] = useState(() => toForm({}))
  const [room, setRoom] = useState(null)
  useEffect(() => { if (query.data) setForm(toForm(query.data.property)) }, [query.data])
  const saved = (data) => {
    qc.setQueryData(['pricing', data.property._id], data)
    qc.invalidateQueries({ queryKey: ['pricing-residents'] })
    qc.invalidateQueries({ queryKey: ['pricing-history'] })
  }
  const save = useMutation({ mutationFn: () => pricingApi.saveProperty(propertyId, toBody(form)), onSuccess: (data) => { toast.success('Property price saved.'); saved(data) }, onError: fail })

  return (
    <div className="grid max-w-3xl gap-4">
      <PageHeader title="Prices" description="Monthly rent, deposit and facilities. Shown on the public page and filled into new bookings." />
      <Field label="Property">
        <Select value={propertyId} onChange={(e) => setChosen(e.target.value)}>
          {asArray(properties.data).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </Select>
      </Field>
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data ? (
        <>
          <Card className="p-5">
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
              <h2 className="font-display text-lg text-ink-950">Whole property</h2>
              <PriceFields value={form} onChange={setForm} />
              <div><Button type="submit" loading={save.isPending}>Save property price</Button></div>
            </form>
          </Card>
          <Card className="p-5">
            <h2 className="font-display text-lg text-ink-950">Rooms</h2>
            <p className="mb-2 text-sm text-ink-600">Change a room only if it differs from the property.</p>
            {!query.data.rooms.length ? <EmptyState title="No rooms yet" /> : null}
            <ul className="max-h-96 divide-y divide-line overflow-y-auto">
              {query.data.rooms.map((r) => (
                <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-ink-950">Room {r.roomNumber} <span className="font-normal text-ink-500">· {TYPE[r.type] || r.type} · {floorName(r.floor)}</span></p>
                    <p className="text-ink-600">{money(r.price.monthlyRent)}{r.price.deposit != null ? ` · deposit ${formatINR(r.price.deposit)}` : ''}{r.price.facilities.length ? ` · ${r.price.facilities.join(', ')}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {r.own.monthlyRent != null || r.own.deposit != null || r.own.facilities.length ? <Badge tone="warning">Own price</Badge> : null}
                    <Button size="sm" variant="secondary" onClick={() => setRoom(r)} aria-label={`Change price of room ${r.roomNumber}`}>Change</Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Residents propertyId={propertyId} />
        </>
      ) : null}
      {history.data?.changes?.length ? (
        <Card className="p-5">
          <h2 className="mb-2 font-display text-lg text-ink-950">Price changes</h2>
          <ul className="grid max-h-80 gap-2 overflow-y-auto text-sm">
            {history.data.changes.map((c) => (
              <li key={c._id} className="border-b border-line pb-2 last:border-0">
                <p className="text-ink-950">{c.action}</p>
                <p className="text-ink-700">{c.fields.map((f) => `${FIELD[f] || f}: ${shown(f, c.details?.before?.[f])} → ${shown(f, c.details?.after?.[f])}`).join(' · ')}</p>
                <p className="text-xs text-ink-500">{c.byName} · {formatDateTime(c.createdAt)}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {room ? <RoomModal room={room} property={query.data.property} onClose={() => setRoom(null)} onSaved={saved} /> : null}
    </div>
  )
}
