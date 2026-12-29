import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRightLeft, CalendarPlus, ChevronRight, IndianRupee, MoreHorizontal, Phone, Plus, Trash2, UserPlus } from 'lucide-react'
import { bedApi } from '../../services/apis'
import { AddBedModal, EditRoomModal, useRefreshRooms } from './RoomMapForms'
import { toast } from '../../store/toastStore'
import { Button } from '../../components/ui'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { cx, formatDate, formatINR } from '../../utils/format'
import { mayShift, ShiftRoomModal } from '../../components/people/ShiftRoomModal'
import { AddResidentModal, mayAddResident } from '../../components/people/AddResidentModal'
import { ResidentAvatar } from '../../components/people/ResidentAvatar'
import { CollectRent } from '../../components/money/CollectRent'

// One colour per bed state. Occupied is quiet grey and vacant glows red, so free beds stand out.
export const BED_STATES = {
  VACANT: { label: 'Vacant', bar: 'bg-brand', pill: 'bg-brand shadow-[0_0_10px_rgba(239,68,68,.75)]', text: 'text-brand', badge: 'border-brand/50 bg-brand-soft text-brand' },
  VACATING: { label: 'Vacating', bar: 'bg-violet-500', pill: 'bg-violet-500 shadow-[0_0_8px_rgba(139,92,246,.6)]', text: 'text-violet-700 dark:text-violet-300', badge: 'border-violet-500/50 bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  BOOKED: { label: 'Booked', bar: 'bg-info', pill: 'bg-info', text: 'text-info', badge: 'border-info/50 bg-info/10 text-info' },
  OCCUPIED: { label: 'Occupied', bar: 'bg-ink-300', pill: 'bg-ink-300', text: 'text-ink-600', badge: 'border-line bg-ink-50 text-ink-700' },
  MAINTENANCE: { label: 'Under repair', bar: 'bg-amber-500', pill: 'bg-amber-500', text: 'text-warning', badge: 'border-amber-500/50 bg-amber-500/10 text-warning' },
  INACTIVE: { label: 'Not in use', bar: 'bg-ink-400', pill: 'border border-dashed border-ink-400 bg-transparent', text: 'text-ink-500', badge: 'border-dashed border-ink-300 bg-transparent text-ink-500' },
}
export const ROOM_TYPE = { SINGLE: 'Single', DOUBLE: 'Double', TRIPLE: 'Triple', DORMITORY: 'Dormitory' }
export const ROOM_STATUS = { ACTIVE: 'Active', MAINTENANCE: 'Under maintenance', INACTIVE: 'Not in use' }
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
export const countStates = (beds) => beds.reduce((sum, b) => ({ ...sum, [b.state]: (sum[b.state] || 0) + 1 }), {})

// Someone is on the bed, or waiting for it.
export const taken = (bed) => bed.booked || ['OCCUPIED', 'VACATING', 'BOOKED'].includes(bed.state)

// Who or what is on a bed, in one short name.
export const bedName = (bed) => {
  if (bed.resident) return bed.resident.name
  if (bed.state === 'BOOKED') return bed.booking?.name || 'Held for a booking'
  return bed.state === 'VACANT' ? 'Free now' : BED_STATES[bed.state].label
}
// The few words that go with the name.
export const bedNote = (bed) => {
  if (bed.state === 'VACATING') return `Leaving ${bed.vacantFrom ? formatDate(bed.vacantFrom) : '(date not set)'}${bed.booked ? ' · already booked' : ''}`
  if (bed.state === 'BOOKED') return bed.booking ? `Booked · moving in ${formatDate(bed.booking.moveInDate)}` : 'Booked'
  if (bed.state === 'OCCUPIED') return bed.resident ? `Since ${formatDate(bed.resident.moveInDate)}` : ''
  return ''
}

export function BedBadge({ bed, className = 'h-11 w-11 rounded-xl text-sm' }) {
  return <span aria-hidden="true" className={cx('grid shrink-0 place-items-center overflow-hidden border px-0.5 font-bold', BED_STATES[bed.state].badge, className)}>{String(bed.bedNumber).slice(0, 4)}</span>
}

// The forms a bed or room opens. They live beside the list, so the sheet behind them can close first.
export function useRoomForms() {
  const qc = useQueryClient()
  const [form, setForm] = useState(null)
  const close = () => setForm(null)
  const forms = form ? (
    <>
      {form.type === 'SHIFT' ? <ShiftRoomModal tenant={form.tenant} propertyId={form.propertyId} onClose={close} /> : null}
      {form.type === 'RESIDENT' ? <AddResidentModal bed={form.bed} room={form.room} property={form.property} onClose={close} /> : null}
      {form.type === 'COLLECT' ? <CollectRent open find={[form.tenant.name, form.tenant.phone].filter(Boolean).join(' ')} property={form.propertyId} onClose={() => { close(); qc.invalidateQueries({ queryKey: ['room-map'] }) }} /> : null}
      {form.type === 'BED' ? <AddBedModal room={form.room} onClose={close} /> : null}
      {form.type === 'EDIT' ? <EditRoomModal room={form.room} onClose={close} /> : null}
    </>
  ) : null
  return { open: setForm, forms }
}

function BedCard({ bed, room, property, onForm, onDeleted }) {
  const user = useAuthStore((s) => s.user)
  const refresh = useRefreshRooms()
  const [more, setMore] = useState(false)
  const drop = useMutation({
    mutationFn: () => bedApi.remove(bed._id),
    onSuccess: () => { toast.success(`Bed ${bed.bedNumber} deleted.`); onDeleted?.(bed._id); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const who = bed.resident
  const phone = who?.phone || (bed.state === 'BOOKED' ? bed.booking?.phone : null)
  const bookLink = `/bookings/new?${new URLSearchParams({ propertyId: property._id, roomId: room._id, bedId: bed._id, ...(bed.vacantFrom ? { date: bed.vacantFrom } : {}) })}`
  const mayDelete = property.canRemoveRooms && !taken(bed)
  const maySet = can(user, PERMISSIONS.EDIT_ROOMS)
  const full = 'w-full'

  const actions = [
    who && bed.pending > 0 && can(user, PERMISSIONS.COLLECT_RENT) && <Button key="pay" size="sm" className={full} onClick={() => onForm({ type: 'COLLECT', tenant: who, propertyId: property._id })}><IndianRupee size={14} /> Collect rent</Button>,
    who && mayShift(user) && <Button key="shift" size="sm" variant="secondary" className={full} onClick={() => onForm({ type: 'SHIFT', tenant: who, propertyId: property._id })}><ArrowRightLeft size={14} /> Shift room</Button>,
    bed.bookable && can(user, PERMISSIONS.MANAGE_BOOKINGS) && <Link key="book" to={bookLink}><Button size="sm" variant={bed.state === 'VACANT' ? 'primary' : 'secondary'} className={full}><CalendarPlus size={14} /> {bed.state === 'VACATING' ? 'Book next' : 'Book bed'}</Button></Link>,
    bed.state === 'VACANT' && !bed.booked && room.status === 'ACTIVE' && mayAddResident(user) && <Button key="add" size="sm" variant="secondary" className={full} onClick={() => onForm({ type: 'RESIDENT', bed, room, property })}><UserPlus size={14} /> Add resident</Button>,
    bed.booking && <Link key="booking" to={`/bookings/${bed.booking._id}`}><Button size="sm" variant="secondary" className={full}>Open booking</Button></Link>,
  ].filter(Boolean)

  const heading = (
    <>
      {who ? <ResidentAvatar tenantId={who._id} name={who.name} pictureAt={who.profilePictureAt} className="h-11 w-11 rounded-full text-sm" /> : <BedBadge bed={bed} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 font-semibold text-ink-950"><span className="truncate">{bedName(bed)}</span>{who ? <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-400" /> : null}</span>
        <span className="block text-[13px] leading-5 text-ink-600"><strong className={cx('font-semibold', BED_STATES[bed.state].text)}>Bed {bed.bedNumber}{who || bed.state === 'VACANT' ? ` · ${BED_STATES[bed.state].label}` : ''}</strong>{bedNote(bed) ? <span className="block">{bedNote(bed)}</span> : null}</span>
      </span>
    </>
  )

  return (
    <li className="grid gap-3 rounded-2xl border border-line bg-card p-3.5 sm:p-4">
      <div className="flex items-start gap-2">
        {who
          ? <Link to={`/tenants/${who._id}`} aria-label={`Open ${who.name}, bed ${bed.bedNumber}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30">{heading}</Link>
          : <div className="flex min-w-0 flex-1 items-center gap-3">{heading}</div>}
        {phone ? <a href={`tel:${phone}`} aria-label={`Call ${bedName(bed)}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line text-ink-700 active:scale-95"><Phone size={17} /></a> : null}
        {maySet || mayDelete ? <button type="button" aria-label={`More for bed ${bed.bedNumber}`} aria-expanded={more} onClick={() => setMore(!more)} className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line text-ink-700 active:scale-95', more && 'bg-ink-100')}><MoreHorizontal size={18} /></button> : null}
      </div>

      {who && (bed.monthlyRent != null || bed.pending != null) ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-ink-50 px-3 py-2 text-sm">
          {bed.monthlyRent != null ? <span className="text-ink-600">Rent <strong className="text-ink-950">{formatINR(bed.monthlyRent)}</strong></span> : null}
          {bed.pending != null ? <strong className={bed.pending ? 'text-danger' : 'text-success'}>{bed.pending ? `${formatINR(bed.pending)} due` : 'No rent due'}</strong> : null}
        </div>
      ) : null}
      {bed.booking && bed.state === 'VACATING' ? <p className="text-sm text-info">Next: {bed.booking.name}, moving in {formatDate(bed.booking.moveInDate)}</p> : null}

      {actions.length ? <div className="grid grid-cols-2 gap-2 [&>:last-child:nth-child(odd)]:col-span-2 sm:flex sm:flex-wrap sm:[&_button]:w-auto">{actions}</div> : null}
      {more ? (
        <div className="grid grid-cols-2 gap-2 border-t border-line pt-3 [&>:last-child:nth-child(odd)]:col-span-2 sm:flex sm:[&_button]:w-auto">
          {maySet ? <Link to={`/beds/${bed._id}`}><Button size="sm" variant="secondary" className={full}>Bed settings</Button></Link> : null}
          {mayDelete ? <Button size="sm" variant="secondary" className="w-full text-danger" loading={drop.isPending} onClick={() => { if (window.confirm(`Delete bed ${bed.bedNumber} of room ${room.roomNumber}? This cannot be undone.`)) drop.mutate() }}><Trash2 size={14} /> Delete bed</Button> : null}
        </div>
      ) : null}
    </li>
  )
}

// The beds of one room with everything that can be done with them: in the sheet of the map and on the room's page.
export function RoomBeds({ room, property, onForm, onFilled, onDeleted }) {
  const refresh = useRefreshRooms()
  const fill = useMutation({
    mutationFn: () => bedApi.fillRoom(room._id),
    onSuccess: (data) => { toast.success(`Added ${plural(data.added.length, 'bed')}: ${data.added.join(', ')}.`); onFilled?.(); refresh() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <>
      {room.missingBeds ? (
        <div className="mb-3 grid gap-3 rounded-2xl border border-warning/50 p-3.5 text-sm text-warning sm:flex sm:items-center sm:justify-between" role="alert">
          <p>This room is for {plural(room.capacity, 'bed')} but has {room.beds.length}. A bed that is not added cannot be booked.</p>
          {property.canAddRooms ? <Button size="sm" loading={fill.isPending} onClick={() => fill.mutate()}><Plus size={14} /> Add missing {room.missingBeds === 1 ? 'bed' : 'beds'}</Button> : null}
        </div>
      ) : null}
      {room.beds.length ? <ul className="grid gap-3">{room.beds.map((bed) => <BedCard key={bed._id} bed={bed} room={room} property={property} onForm={onForm} onDeleted={onDeleted} />)}</ul> : <p className="text-sm text-ink-600">No beds in this room yet.</p>}
      {property.canAddRooms && room.status === 'ACTIVE' ? (
        <button type="button" onClick={() => onForm({ type: 'BED', room })} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-ink-300 px-4 text-sm font-semibold text-ink-800 hover:border-brand hover:text-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30"><Plus size={17} /> Add bed</button>
      ) : null}
    </>
  )
}
