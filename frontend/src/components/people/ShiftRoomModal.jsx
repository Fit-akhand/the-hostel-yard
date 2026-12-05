import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { allocationApi, roomApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { todayIndia } from '../../utils/dates'
import { asArray } from '../../utils/collections'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'

export const mayShift = (user) => can(user, PERMISSIONS.ADD_ALLOCATIONS) && can(user, PERMISSIONS.REMOVE_ALLOCATIONS)

// Moves a resident to a free bed in the same property.
export function ShiftRoomModal({ tenant, propertyId, onClose }) {
  const qc = useQueryClient()
  const [roomId, setRoomId] = useState('')
  const [bedId, setBedId] = useState('')
  const [date, setDate] = useState(todayIndia())
  const map = useQuery({ queryKey: ['room-map', propertyId], queryFn: () => roomApi.map({ propertyId }), refetchOnMount: 'always' })

  // Only beds that are free now and not booked by someone else.
  const rooms = asArray(map.data?.properties?.[0]?.floors)
    .flatMap((floor) => floor.rooms)
    .map((room) => ({ ...room, free: room.beds.filter((bed) => bed.state === 'VACANT' && !bed.booked) }))
    .filter((room) => room.status === 'ACTIVE' && room.free.length)
  const room = rooms.find((r) => r._id === roomId)

  const shift = useMutation({
    mutationFn: () => allocationApi.shift({ tenantId: tenant._id, bedId, date }),
    onSuccess: (allocation) => {
      toast.success(`${tenant.name} is now in room ${allocation?.room?.roomNumber || room?.roomNumber}.`)
      for (const key of ['allocations', 'room-map', 'rooms', 'beds', 'bed-options', 'tenants', 'tenant', 'rent-plans', 'dashboard']) qc.invalidateQueries({ queryKey: [key] })
      onClose()
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <Modal
      open
      title={`Shift ${tenant.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={shift.isPending} disabled={!bedId || !date} onClick={() => shift.mutate()}>Shift to this bed</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">Only the room and bed change. Rent, deposit, bills, payments and documents stay the same.</p>
        {map.isError ? <p className="text-sm text-danger">{map.error.message}</p> : null}
        {map.data && !rooms.length ? <p className="text-sm text-danger">There is no free bed in this property.</p> : null}
        <Field label="New room" required>
          <Select value={roomId} onChange={(e) => { const next = rooms.find((r) => r._id === e.target.value); setRoomId(e.target.value); setBedId(next?.free.length === 1 ? next.free[0]._id : '') }}>
            <option value="">{map.isLoading ? 'Loading…' : 'Choose a room'}</option>
            {rooms.map((r) => <option key={r._id} value={r._id}>Room {r.roomNumber} · {r.free.length} free</option>)}
          </Select>
        </Field>
        <Field label="Bed" required>
          <Select value={bedId} onChange={(e) => setBedId(e.target.value)} disabled={!room}>
            <option value="">Choose a bed</option>
            {asArray(room?.free).map((bed) => <option key={bed._id} value={bed._id}>Bed {bed.bedNumber}</option>)}
          </Select>
        </Field>
        <Field label="Shifting date" required>
          <Input type="date" max={todayIndia()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}
