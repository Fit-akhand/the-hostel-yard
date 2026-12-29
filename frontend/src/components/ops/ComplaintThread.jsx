import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { complaintApi } from '../../services/apis'
import { Badge, Button, Card, Field, StatusBadge, Textarea } from '../ui'
import { PrivateFileLink, PrivateImage } from '../docs/PrivateFile'
import { PhotoSource } from '../people/PhotoSource'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'
import { cx, formatDateTime, nameOf } from '../../utils/format'

export const COMPLAINT_CATS = ['ELECTRICAL', 'PLUMBING', 'CLEANING', 'FURNITURE', 'AC', 'WIFI', 'SECURITY', 'MAINTENANCE', 'OTHER']
export const wordOf = (value) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()).replace(/^(Ac|Wifi)$/, (w) => ({ Ac: 'AC', Wifi: 'Wi-Fi' })[w])

export const isOpen = (c) => ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(c?.status)

// How long is left, or how late it is.
export function DueText({ complaint: c }) {
  if (!c?.dueBy || !isOpen(c)) return c?.late ? <Badge tone="warning">Fixed late</Badge> : null
  const hours = Math.round(Math.abs(new Date(c.dueBy) - Date.now()) / 3600000)
  const span = hours < 1 ? 'less than an hour' : hours < 48 ? `${hours} hour${hours === 1 ? '' : 's'}` : `${Math.round(hours / 24)} days`
  return <Badge tone={c.late ? 'danger' : 'neutral'}><span className="whitespace-nowrap">{c.late ? `Late by ${span}` : `${span} left`}</span></Badge>
}

const lineOf = (e) => ({
  RAISED: 'raised this complaint',
  STATUS: { RESOLVED: 'marked it as fixed', IN_PROGRESS: 'started work', CLOSED: 'closed it', CANCELLED: 'cancelled it' }[e.status],
  ASSIGNED: `gave it to ${e.text}`,
  CONFIRMED: 'said it is fixed',
  NOT_FIXED: 'said it is not fixed',
})[e.kind]

function Event({ complaintId, event: e, resident }) {
  const mine = e.fromResident === resident
  const photo = complaintApi.photoUrl(complaintId, e._id)
  if (e.kind !== 'MESSAGE') {
    return (
      <li className="px-1 text-center text-xs leading-5 text-ink-600">
        <span className="font-semibold text-ink-800">{e.byName || 'Someone'}</span> {lineOf(e)} · {formatDateTime(e.at)}
        {e.text && e.kind !== 'ASSIGNED' ? <span className="block text-sm text-ink-950">“{e.text}”</span> : null}
      </li>
    )
  }
  return (
    <li className={cx('max-w-[85%] rounded-2xl border border-line px-3.5 py-2.5', mine ? 'justify-self-end bg-brand/5' : 'justify-self-start bg-ink-50')}>
      <p className="text-xs text-ink-600"><span className="font-semibold text-ink-800">{e.byName}</span> · {formatDateTime(e.at)}</p>
      {e.hasPhoto ? <PrivateFileLink href={photo}><PrivateImage src={photo} alt={`Photo from ${e.byName}`} className="mt-1.5 h-40 w-40 rounded-xl object-cover" /></PrivateFileLink> : null}
      {e.text ? <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-950">{e.text}</p> : null}
    </li>
  )
}

// The resident's answer once the team says it is fixed.
function FixedQuestion({ onAnswer, busy }) {
  const [no, setNo] = useState(false)
  const [text, setText] = useState('')
  return (
    <Card className="grid gap-3 border-brand/30 p-5">
      <p className="font-display text-lg text-ink-950">Is it fixed?</p>
      {no ? (
        <>
          <Field label="What is still wrong?" htmlFor="still-wrong"><Textarea id="still-wrong" className="min-h-20" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} disabled={text.trim().length < 3} onClick={() => onAnswer({ fixed: false, text: text.trim() })}>Send</Button>
            <Button variant="secondary" onClick={() => setNo(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} onClick={() => onAnswer({ fixed: true })}>Yes, it is fixed</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setNo(true)}>No, not yet</Button>
        </div>
      )}
    </Card>
  )
}

// One complaint with everything that happened. `resident` is the resident's own view; `mayWrite` lets the team answer.
export function ComplaintThread({ complaint: c, resident = false, mayWrite = true, children }) {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const saved = (complaint) => { qc.setQueryData(['complaint', c._id], complaint); qc.invalidateQueries({ queryKey: ['complaints'] }) }
  const failed = (e) => { toast.error(e.message); qc.invalidateQueries({ queryKey: ['complaint', c._id] }) }
  const answer = useMutation({ mutationFn: (body) => complaintApi.answer(c._id, body), onSuccess: (r) => { toast.success('Answer sent.'); saved(r) }, onError: failed })
  const send = useMutation({ mutationFn: () => complaintApi.message(c._id, text.trim()), onSuccess: (r) => { setText(''); saved(r) }, onError: failed })
  const photo = useMutation({
    mutationFn: async (file) => complaintApi.addPhoto(c._id, await compressImage(file), text.trim()),
    onSuccess: (r) => { setText(''); saved(r) }, onError: failed,
  })
  const closed = ['CLOSED', 'CANCELLED'].includes(c.status)
  const busy = send.isPending || photo.isPending

  return (
    <div className="grid gap-4">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge status={c.status} /><StatusBadge status={c.priority} /><DueText complaint={c} /></div>
        <p className="mt-4 whitespace-pre-wrap break-words text-[15px] text-ink-950">{c.description}</p>
        <p className="mt-3 text-sm text-ink-600">
          {[wordOf(c.category), !resident && nameOf(c.tenant), `Room ${c.room?.roomNumber || '—'} · Bed ${c.bed?.bedNumber || '—'}`, !resident && nameOf(c.property)].filter(Boolean).join(' · ')}
        </p>
        <p className="mt-1 text-sm text-ink-600">{c.assignedTo ? `${nameOf(c.assignedTo)} is looking after it.` : isOpen(c) ? 'Not given to anyone yet.' : ''}{isOpen(c) ? ` To be fixed by ${formatDateTime(c.dueBy)}.` : ''}</p>
        {c.reopened ? <p className="mt-1 text-sm text-warning">The resident said “not fixed” {c.reopened === 1 ? 'once' : `${c.reopened} times`}.</p> : null}
      </Card>

      {resident && c.status === 'RESOLVED' ? <FixedQuestion busy={answer.isPending} onAnswer={(body) => answer.mutate(body)} /> : null}
      {children}

      <Card className="p-5 sm:p-6">
        <h2 className="font-display text-lg text-ink-950">Messages and history</h2>
        <ul className="mt-4 grid gap-3">{c.events.map((e) => <Event key={e._id} complaintId={c._id} event={e} resident={resident} />)}</ul>
        {mayWrite && !closed ? (
          <div className="mt-5 grid gap-3 border-t border-line pt-4">
            <Textarea className="min-h-20" maxLength={1000} placeholder="Write a message" aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" loading={send.isPending} disabled={!text.trim() || busy} onClick={() => send.mutate()}>Send message</Button>
              <PhotoSource title="Photo of the problem" disabled={busy} onPhoto={(file) => photo.mutate(file)} />
              {photo.isPending ? <span className="text-sm text-ink-600">Adding the photo…</span> : null}
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  )
}
