import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { reservationApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, TableSkeleton, Tabs } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { BedPicker } from '../../components/money/BedPicker'
import { PrivateFileLink } from '../../components/docs/PrivateFile'
import { usePropertyStore } from '../../store/propertyStore'
import { toast } from '../../store/toastStore'
import { todayIndia, plusDays } from '../../utils/dates'
import { formatDate, formatDateTime, formatINR, nameOf, toInputDate } from '../../utils/format'
import { asArray } from '../../utils/collections'

const STATUS = { PENDING: ['Checking', 'warning'], APPROVING: ['Being approved', 'warning'], APPROVED: ['Confirmed', 'success'], REJECTED: ['Not accepted', 'danger'] }
const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

function ApproveModal({ reservation: r, onClose, onDone }) {
  const planned = toInputDate(r.moveInDate)
  const [date, setDate] = useState(planned < todayIndia() ? todayIndia() : planned)
  const [place, setPlace] = useState({ roomId: '', bedId: '' })
  const [seen, setSeen] = useState(false)
  const approve = useMutation({
    mutationFn: () => reservationApi.approve(r._id, { moneySeen: true, ...place, moveInDate: date }),
    onSuccess: (data) => { toast.success('Approved. The bed is held.'); onDone(data.bookingId) },
    onError: fail,
  })
  return (
    <Modal open wide title={`Check and approve: ${r.name}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={approve.isPending} disabled={!seen || !place.bedId} onClick={() => approve.mutate()}>Approve and hold the bed</Button></>}>
      <div className="grid gap-4">
        <div className="rounded-xl border border-warning/50 p-3 text-sm">
          <p>Find <strong>{formatINR(r.amount)}</strong> with UTR <strong className="break-all">{r.utr}</strong> in your bank or UPI app.</p>
          <p className="text-ink-600">A photo does not prove that the money arrived.</p>
        </div>
        <Field label="Move-in date"><Input type="date" min={todayIndia()} max={plusDays(todayIndia(), 60)} value={date} onChange={(e) => { setDate(e.target.value); setPlace({ roomId: '', bedId: '' }) }} /></Field>
        <BedPicker propertyId={r.property?._id} moveInDate={date} roomId={place.roomId} bedId={place.bedId} onChange={(v) => setPlace((p) => ({ ...p, ...v }))} bedRequired />
        <label className="flex items-start gap-2 text-sm text-ink-800"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={seen} onChange={(e) => setSeen(e.target.checked)} />I have seen this money in the bank.</label>
      </div>
    </Modal>
  )
}

export function ReservationsPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const [status, setStatus] = useState('PENDING')
  const [approving, setApproving] = useState(null)
  const params = { status, ...(propertyId ? { propertyId } : {}) }
  const query = useQuery({ queryKey: ['reservations', params], queryFn: () => reservationApi.list(params), refetchInterval: 60000 })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['reservations'] }); qc.invalidateQueries({ queryKey: ['bookings'] }); qc.invalidateQueries({ queryKey: ['bed-options'] }) }
  const reject = useMutation({
    mutationFn: ({ id, reason }) => reservationApi.reject(id, reason),
    onSuccess: () => { toast.success('Marked as not accepted.'); refresh() },
    onError: (e) => { fail(e); refresh() },
  })
  const rows = asArray(query.data?.reservations)

  return (
    <div className="grid gap-4">
      <PageHeader title="Online reservations" description="People who paid a token on your public page. Check your bank before approving." />
      <Tabs value={status} onChange={setStatus} tabs={[{ id: 'PENDING', label: `To check${query.data?.waiting ? ` (${query.data.waiting})` : ''}` }, { id: 'APPROVED', label: 'Confirmed' }, { id: 'REJECTED', label: 'Not accepted' }, { id: 'ALL', label: 'All' }]} />
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map((r) => (
          <Card key={r._id} className="grid content-start gap-2 p-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="font-semibold text-ink-950">{r.name}</p><p className="text-ink-600"><a href={`tel:${r.phone}`} className="hover:text-brand">{r.phone}</a> · {nameOf(r.property)}</p></div>
              <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
            </div>
            <p>Move-in <strong>{formatDate(r.moveInDate)}</strong>{r.sharing && r.sharing !== 'ANY' ? ` · ${r.sharing.toLowerCase()} room` : ''}</p>
            <p>Paid <strong>{formatINR(r.amount)}</strong> · UTR <strong className="break-all">{r.utr}</strong></p>
            <p className="text-xs text-ink-500">Sent {formatDateTime(r.createdAt)}{r.decidedByName ? ` · decided by ${r.decidedByName}` : ''}</p>
            {r.rejectReason ? <p className="text-xs text-danger">{r.rejectReason}</p> : null}
            {r.hasProof ? <PrivateFileLink href={reservationApi.photoUrl(r._id)} className="font-semibold text-brand hover:underline">View payment photo</PrivateFileLink> : null}
            <div className="flex flex-wrap gap-2">
              {r.status === 'PENDING' ? (
                <>
                  <Button size="sm" onClick={() => setApproving(r)}>Check and approve</Button>
                  <Button size="sm" variant="ghost" disabled={reject.isPending} onClick={() => { const reason = window.prompt('Why is it not accepted? The person will see this.'); if (reason?.trim()) reject.mutate({ id: r._id, reason: reason.trim() }) }}>Not accepted</Button>
                </>
              ) : null}
              {r.booking ? <Link to={`/bookings/${r.booking._id || r.booking}`}><Button size="sm" variant="secondary">Open booking</Button></Link> : null}
            </div>
          </Card>
        ))}
      </div>
      {query.data && !rows.length ? <EmptyState title="Nothing here" description="Turn on online reservation for a property on the Public page." /> : null}
      {approving ? <ApproveModal reservation={approving} onClose={() => setApproving(null)} onDone={(id) => { setApproving(null); refresh(); navigate(`/bookings/${id}`) }} /> : null}
    </div>
  )
}
