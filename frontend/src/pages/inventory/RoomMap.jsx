import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { roomApi } from '../../services/apis'
import { AddFloorModal, AddRoomModal, floorName, useRefreshRooms } from './RoomMapForms'
import { BED_STATES, BedBadge, bedName, bedNote, countStates, plural, ROOM_STATUS, ROOM_TYPE, RoomBeds, taken, useRoomForms } from './RoomBeds'
import { toast } from '../../store/toastStore'
import { Button, Card, EmptyState, ErrorState, Input, TableSkeleton } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { cx, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'

// The few words under a room's beds, most useful first.
const roomStatus = (room) => {
  if (!room.beds.length) return { text: 'No beds', tone: 'INACTIVE' }
  const n = countStates(room.beds)
  for (const [state, word] of [['VACANT', 'vacant'], ['VACATING', 'vacating'], ['BOOKED', 'booked'], ['MAINTENANCE', 'in repair'], ['INACTIVE', 'not in use']]) {
    if (n[state]) return { text: n[state] === room.beds.length && state !== 'VACANT' ? BED_STATES[state].label : `${n[state]} ${word}`, tone: state }
  }
  return { text: 'Full', tone: 'OCCUPIED' }
}

const TILE = {
  VACANT: 'border-brand/60 bg-brand-soft',
  VACATING: 'border-violet-500/50 bg-violet-500/10',
  BOOKED: 'border-info/50 bg-info/10',
  MAINTENANCE: 'border-amber-500/60 bg-amber-500/10',
  INACTIVE: 'border-dashed border-ink-300 bg-transparent opacity-70',
  OCCUPIED: 'border-line bg-card',
}

function Tooltip({ tip }) {
  if (!tip) return null
  const { room, rect } = tip
  const width = 280
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8)
  const below = rect.bottom + 260 < window.innerHeight || rect.top < 260
  return createPortal(
    <div role="tooltip" id="room-tip" className="pointer-events-none fixed z-40 rounded-2xl border border-line bg-paper p-3 text-sm shadow-[0_18px_50px_rgba(11,16,32,.28)]" style={{ width, left, ...(below ? { top: rect.bottom + 8 } : { bottom: window.innerHeight - rect.top + 8 }) }}>
      <p className="font-semibold text-ink-950">Room {room.roomNumber} <span className="font-normal text-ink-600">· {ROOM_TYPE[room.type] || room.type} · {floorName(room.floor)}</span></p>
      <ul className="mt-2 grid gap-1.5">
        {room.beds.slice(0, 8).map((bed) => (
          <li key={bed._id} className="flex items-start gap-2">
            <span className={cx('mt-1 h-3 w-2.5 shrink-0 rounded-[3px]', BED_STATES[bed.state].pill)} />
            <span className="min-w-0 text-ink-700"><strong className="text-ink-950">Bed {bed.bedNumber}</strong> · <span className={BED_STATES[bed.state].text}>{BED_STATES[bed.state].label}</span><span className="block truncate text-xs text-ink-500">{[bedName(bed), bedNote(bed)].filter(Boolean).join(' · ')}{bed.pending ? ` · rent due ${formatINR(bed.pending)}` : ''}</span></span>
          </li>
        ))}
      </ul>
      {room.beds.length > 8 ? <p className="mt-1 text-xs text-ink-500">and {room.beds.length - 8} more</p> : null}
      {!room.beds.length ? <p className="mt-2 text-ink-500">No beds added yet.</p> : null}
      <p className="mt-2 text-xs text-ink-500">Click for details</p>
    </div>,
    document.body
  )
}

// A phone has no mouse to rest on a room, so the little window is only for computers.
const hasMouse = () => window.matchMedia('(hover: hover)').matches

function RoomTile({ room, onOpen, onTip }) {
  const status = roomStatus(room)
  const show = (event) => { if (hasMouse()) onTip({ room, rect: event.currentTarget.getBoundingClientRect() }) }
  const hide = () => onTip(null)
  const summary = Object.entries(countStates(room.beds)).map(([state, n]) => `${n} ${BED_STATES[state].label.toLowerCase()}`).join(', ')
  const most = room.beds.length > 8 ? 7 : 8

  return (
    <button
      type="button"
      onClick={() => { hide(); onOpen(room) }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-label={`Room ${room.roomNumber}, ${plural(room.beds.length, 'bed')}: ${summary || 'none'}`}
      className={cx('flex min-h-[6.25rem] min-w-0 flex-col justify-between gap-1.5 rounded-2xl border p-2.5 text-center transition active:scale-[0.97] sm:min-h-28 sm:hover:-translate-y-0.5 sm:hover:shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30', TILE[status.tone])}
    >
      <span className="truncate font-display text-base font-semibold text-ink-950">{room.roomNumber}</span>
      <span className="flex flex-wrap justify-center gap-1" aria-hidden="true">
        {room.beds.slice(0, most).map((bed) => <span key={bed._id} className={cx('h-5 w-3.5 rounded-[5px]', BED_STATES[bed.state].pill)} />)}
        {room.beds.length > most ? <span className="text-xs leading-5 text-ink-600">+{room.beds.length - most}</span> : null}
      </span>
      <span className={cx('truncate text-xs font-semibold', BED_STATES[status.tone].text)}>{status.text}</span>
    </button>
  )
}

// A room in the list: its beds with the names, so nothing has to be opened to see who is where.
function RoomRow({ room, only, onOpen }) {
  const status = roomStatus(room)
  const beds = only ? room.beds.filter((b) => b.state === only) : room.beds
  return (
    <button type="button" onClick={() => onOpen(room)} aria-label={`Open room ${room.roomNumber}`} className="grid w-full content-start gap-2.5 rounded-2xl border border-line bg-card p-3.5 text-left transition active:scale-[0.99] hover:border-brand/40 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30">
      <span className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate"><strong className="font-display text-base text-ink-950">Room {room.roomNumber}</strong><span className="text-[13px] text-ink-600"> · {ROOM_TYPE[room.type] || room.type}</span></span>
        <span className={cx('shrink-0 text-[13px] font-semibold', BED_STATES[status.tone].text)}>{status.text}</span>
      </span>
      {beds.map((bed) => (
        <span key={bed._id} className="flex items-center gap-2.5">
          <BedBadge bed={bed} className="h-8 w-8 rounded-lg text-xs" />
          <span className="min-w-0 flex-1 text-sm">
            <span className={cx('block truncate', bed.resident ? 'font-medium text-ink-950' : BED_STATES[bed.state].text)}>{bedName(bed)}</span>
            {['VACATING', 'BOOKED'].includes(bed.state) ? <span className="block truncate text-xs text-ink-600">{bedNote(bed)}</span> : null}
          </span>
          {bed.pending ? <span className="shrink-0 text-[13px] font-semibold text-danger">{formatINR(bed.pending)} due</span> : null}
        </span>
      ))}
    </button>
  )
}

function RoomModal({ selection, onClose, onBedDeleted, onForm }) {
  const refresh = useRefreshRooms()
  const dropRoom = useMutation({
    mutationFn: (room) => roomApi.remove(room._id),
    onSuccess: (_data, room) => { toast.success(`Room ${room.roomNumber} deleted.`); onClose(); refresh() },
    onError: (e) => toast.error(e.message),
  })
  if (!selection) return null
  const { room, property } = selection

  return (
    <Modal open wide title={`Room ${room.roomNumber}`} onClose={onClose} footer={
      <div className="grid auto-cols-fr grid-flow-col gap-2 sm:flex sm:justify-end [&_button]:w-full sm:[&_button]:w-auto">
        {property.canEditRooms ? <Button variant="secondary" onClick={() => onForm({ type: 'EDIT', room })}><Pencil size={15} /> Edit room</Button> : null}
        <Link to={`/rooms/${room._id}`}><Button variant="secondary">Room page</Button></Link>
      </div>
    }>
      <p className="mb-3 text-sm text-ink-600">{property.name} · {floorName(room.floor)} · {ROOM_TYPE[room.type] || room.type}{room.status !== 'ACTIVE' ? ` · ${ROOM_STATUS[room.status] || room.status}` : ''}</p>
      <RoomBeds room={room} property={property} onForm={onForm} onFilled={onClose} onDeleted={onBedDeleted} />
      {property.canRemoveRooms ? (
        <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:flex sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-ink-600">{room.beds.some(taken) ? 'This room can be deleted once nobody stays in it or has booked it.' : 'Past records of this room are kept.'}</p>
          {!room.beds.some(taken) ? <Button size="sm" variant="secondary" className="text-danger" loading={dropRoom.isPending} onClick={() => { if (window.confirm(`Delete room ${room.roomNumber}${room.beds.length ? ` and its ${plural(room.beds.length, 'bed')}` : ''}? This cannot be undone.`)) dropRoom.mutate(room) }}><Trash2 size={14} /> Delete room</Button> : null}
        </div>
      ) : null}
    </Modal>
  )
}

const CHIP = 'flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm transition active:scale-95 sm:min-h-9'
const CHIP_ON = 'border-ink-950 bg-ink-950 font-semibold text-paper'
const CHIP_ROW = '-mx-3.5 flex flex-nowrap items-center gap-2 overflow-x-auto px-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:px-0'

// Every room, floor by floor: as squares with one coloured mark per bed, or (`list`) with the names on each bed.
export function RoomMap({ propertyId, list = false }) {
  const query = useQuery({ queryKey: ['room-map', propertyId], queryFn: () => roomApi.map(propertyId ? { propertyId } : {}), refetchOnMount: 'always' })
  const [only, setOnly] = useState(null)
  const [floorFilter, setFloorFilter] = useState(null)
  const [search, setSearch] = useState('')
  const [tip, setTip] = useState(null)
  const [selection, setSelection] = useState(null)
  const { open: openForm, forms } = useRoomForms()
  // The forms of the map itself: { type: 'FLOOR' } | { type: 'ROOM', property, floor }
  const [adding, setAdding] = useState(null)
  const refresh = useRefreshRooms()
  const dropFloor = useMutation({
    mutationFn: ({ propertyId, floor }) => roomApi.removeFloor(propertyId, floor),
    onSuccess: () => { toast.success('Floor removed.'); refresh() },
    onError: (e) => toast.error(e.message),
  })

  // The tooltip is pinned to the screen, so it goes away as soon as the page moves.
  useEffect(() => {
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [])

  if (query.isLoading) return <TableSkeleton rows={5} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const { counts = {}, properties = [] } = query.data || {}
  const q = search.trim().toLowerCase()
  const matches = (room) => !q || String(room.roomNumber).toLowerCase().includes(q) || room.beds.some((b) => `${b.resident?.name || ''} ${b.booking?.name || ''}`.toLowerCase().includes(q))
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const addable = properties.filter((p) => p.canAddRooms)
  const allFloors = [...new Set(properties.flatMap((p) => asArray(p.floors).map((f) => f.floor)))].sort((a, b) => a - b)
  const filtering = Boolean(only || q || floorFilter !== null)
  // A floor with no rooms yet is shown unless a filter or search is on.
  const visible = (floor, list) => (floorFilter !== null && floor !== floorFilter ? false : filtering ? list.length > 0 : true)

  return (
    <div className="grid gap-4 sm:gap-5">
      {addable.length ? <div className="flex justify-end max-sm:order-last"><Button variant="secondary" className="max-sm:w-full" onClick={() => setAdding({ type: 'FLOOR' })}><Plus size={16} /> Add floor</Button></div> : null}
      <Card className="grid gap-3 p-3.5 sm:p-4">
        <Input type="search" className="sm:max-w-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Room number or resident" aria-label="Find a room or resident" />
        <div className={CHIP_ROW} role="group" aria-label="Show beds by status">
          <button type="button" aria-pressed={!only} onClick={() => setOnly(null)} className={cx(CHIP, !only ? CHIP_ON : 'border-line text-ink-700')}>All {plural(total, 'bed')}</button>
          {/* A state no bed is in would only be in the way. */}
          {Object.entries(BED_STATES).filter(([state]) => counts[state] || only === state).map(([state, meta]) => (
            <button key={state} type="button" aria-pressed={only === state} onClick={() => setOnly(only === state ? null : state)} className={cx(CHIP, only === state ? CHIP_ON : 'border-line text-ink-700')}>
              <span className={cx('h-3.5 w-2.5 rounded-[3px]', meta.pill)} />{meta.label} {counts[state] || 0}
            </button>
          ))}
        </div>
        {allFloors.length > 1 ? (
          <div className={CHIP_ROW} role="group" aria-label="Filter by floor">
            {[null, ...allFloors].map((f) => (
              <button key={String(f)} type="button" aria-pressed={floorFilter === f} onClick={() => setFloorFilter(f)} className={cx(CHIP, floorFilter === f ? 'border-brand bg-brand-soft font-semibold text-brand' : 'border-line text-ink-700')}>{f === null ? 'All floors' : f === 0 ? 'Ground' : `Floor ${f}`}</button>
            ))}
          </div>
        ) : null}
      </Card>

      {properties.map((property) => {
        const floors = asArray(property.floors)
          .map((f) => ({ ...f, shown: f.rooms.filter((r) => matches(r) && (!only || r.beds.some((b) => b.state === only))) }))
          .filter((f) => visible(f.floor, f.shown))
        if (!floors.length && (filtering || !property.canAddRooms)) return null
        return (
          <section key={property._id} className="grid gap-4">
            {properties.length > 1 ? <h2 className="font-display text-xl text-ink-950 sm:text-2xl">{property.name}</h2> : null}
            {!floors.length ? <Card className="p-5 text-sm text-ink-600">No floors yet. Use “Add floor” to begin.</Card> : null}
            {floors.map(({ floor, rooms, shown }) => {
              const n = countStates(rooms.flatMap((r) => r.beds))
              const beds = Object.values(n).reduce((a, b) => a + b, 0)
              return (
                <Card key={floor} className="p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold text-ink-950">{floorName(floor)}</h3>
                      <p className="text-[13px] text-ink-600">{plural(rooms.length, 'room')} · {plural(beds, 'bed')} · {n.VACANT ? <strong className="text-brand">{n.VACANT} vacant</strong> : 'none vacant'}</p>
                    </div>
                    {property.canAddRooms ? <Button size="sm" variant="secondary" onClick={() => setAdding({ type: 'ROOM', property, floor })}><Plus size={14} /> Add room</Button> : null}
                  </div>
                  {/* The share of each status on this floor. */}
                  <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
                    {Object.keys(BED_STATES).map((state) => (n[state] ? <span key={state} className={BED_STATES[state].bar} style={{ width: `${(n[state] / beds) * 100}%` }} /> : null))}
                  </div>
                  {list
                    ? <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{shown.map((room) => <RoomRow key={room._id} room={room} only={only} onOpen={(r) => setSelection({ room: r, property })} />)}</div>
                    : <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(112px,1fr))] sm:gap-3">{shown.map((room) => <RoomTile key={room._id} room={room} onTip={setTip} onOpen={(r) => setSelection({ room: r, property })} />)}</div>}
                  {!rooms.length ? (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-600">
                      <p>No rooms on this floor yet.</p>
                      {property.canAddRooms ? <button type="button" className="min-h-10 text-danger hover:underline" onClick={() => { if (window.confirm(`Remove ${floorName(floor)}?`)) dropFloor.mutate({ propertyId: property._id, floor }) }}>Remove floor</button> : null}
                    </div>
                  ) : null}
                </Card>
              )
            })}
          </section>
        )
      })}
      {(filtering ? !properties.some((p) => p.floors.some((f) => f.rooms.some((r) => matches(r) && (!only || r.beds.some((b) => b.state === only))))) : !addable.length && !total) ? <EmptyState title="No rooms to show" description={filtering ? 'Change the filter or search.' : 'Rooms and beds will appear here.'} /> : null}
      <Tooltip tip={tip} />
      <RoomModal selection={selection} onClose={() => setSelection(null)} onForm={(form) => { setSelection(null); openForm(form) }} onBedDeleted={(id) => setSelection((s) => s && { ...s, room: { ...s.room, beds: s.room.beds.filter((b) => b._id !== id) } })} />
      {forms}
      {adding?.type === 'FLOOR' ? <AddFloorModal properties={addable} onClose={() => setAdding(null)} /> : null}
      {adding?.type === 'ROOM' ? <AddRoomModal property={adding.property} floor={adding.floor} onClose={() => setAdding(null)} /> : null}
    </div>
  )
}
