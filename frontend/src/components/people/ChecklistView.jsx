import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { checklistApi } from '../../services/apis'
import { Badge, Button, Card, Field, Textarea } from '../ui'
import { PrivateFileLink, PrivateImage } from '../docs/PrivateFile'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'

export const CONDITION = { GOOD: ['Good', 'success'], WORN: ['Worn', 'warning'], DAMAGED: ['Damaged', 'danger'], MISSING: ['Missing', 'danger'] }

export function ChecklistPhoto({ tenantId, stage, item, version, className = 'h-14 w-14' }) {
  if (!item[stage].hasPhoto) return null
  const src = `${checklistApi.photoUrl(tenantId, stage, item._id)}?v=${encodeURIComponent(version || '')}`
  return <PrivateFileLink href={src}><PrivateImage src={src} alt={`${item.name}, ${stage === 'moveIn' ? 'at move-in' : 'at move-out'}`} className={`${className} shrink-0 rounded-lg object-cover`} /></PrivateFileLink>
}

function Side({ label, side, children }) {
  const [word, tone] = CONDITION[side.condition] || ['Not checked', 'neutral']
  return (
    <div className="flex min-w-0 flex-1 items-start gap-2.5">
      {children}
      <div className="min-w-0 text-sm">
        <p className="text-xs text-ink-600">{label}</p>
        <Badge tone={tone}>{word}</Badge>
        {side.note ? <p className="mt-1 break-words text-ink-800">{side.note}</p> : null}
        {side.cut ? <p className="mt-1 font-semibold text-danger">{formatINR(side.cut)} from security</p> : null}
      </div>
    </div>
  )
}

export function ChecklistItems({ tenantId, checklist: c, showOut = Boolean(c.moveOutDone.at) }) {
  return (
    <ul className="divide-y divide-line">
      {c.items.map((i) => (
        <li key={i._id} className="py-3">
          <p className="mb-2 font-medium text-ink-950">{i.name}{i.count > 1 ? ` × ${i.count}` : ''}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Side label="At move-in" side={i.moveIn}><ChecklistPhoto tenantId={tenantId} stage="moveIn" item={i} version={c.moveInDone.at} /></Side>
            {showOut ? <Side label="At move-out" side={i.moveOut}><ChecklistPhoto tenantId={tenantId} stage="moveOut" item={i} version={c.moveOutDone.at} /></Side> : null}
          </div>
        </li>
      ))}
    </ul>
  )
}

// On the resident's "My stay" page: what is in the room, and whether they agree.
export function MyChecklist() {
  const qc = useQueryClient()
  const [wrong, setWrong] = useState(false)
  const [note, setNote] = useState('')
  const query = useQuery({ queryKey: ['my-checklist'], queryFn: checklistApi.mine })
  const c = query.data?.checklist
  const answer = useMutation({
    mutationFn: (body) => checklistApi.answer({ ...body, shownAt: c.moveInDone.at }),
    onSuccess: (data) => { toast.success('Answer sent.'); setWrong(false); setNote(''); qc.setQueryData(['my-checklist'], data) },
    onError: (e) => { toast.error(e.message); query.refetch() },
  })
  if (!c) return null
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-display text-xl text-ink-950">Things in my room</h2>
      <p className="mt-1 text-sm text-ink-600">Checked on {formatDate(c.moveInDone.at)} by {c.moveInDone.byName}.{c.moveOutDone.at ? ` Checked again on ${formatDate(c.moveOutDone.at)}.` : ''}</p>
      <div className="mt-2"><ChecklistItems tenantId={query.data.tenant._id} checklist={c} /></div>
      {c.moveOutDone.at ? <p className="mt-2 text-sm font-medium text-ink-950">{c.cuts ? `${formatINR(c.cuts)} is to be taken from your security for the room.` : 'Nothing is to be taken from your security for the room.'}</p> : null}
      {c.agreedAt ? <p className="mt-3 text-sm text-success">You agreed to this list on {formatDate(c.agreedAt)}.</p> : c.moveOutDone.at ? null : (
        <div className="mt-3 grid gap-3 border-t border-line pt-4">
          {c.residentNote ? <p className="text-sm text-ink-800">You wrote: “{c.residentNote}”. The team will check it.</p> : <p className="text-sm text-ink-800">Is this list right? It is compared when you leave.</p>}
          {wrong ? <Field label="What is wrong?" htmlFor="list-wrong"><Textarea id="list-wrong" className="min-h-20" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field> : null}
          <div className="flex flex-wrap gap-2">
            {wrong ? (
              <>
                <Button loading={answer.isPending} disabled={note.trim().length < 3} onClick={() => answer.mutate({ agree: false, note: note.trim() })}>Send</Button>
                <Button variant="secondary" onClick={() => setWrong(false)}>Cancel</Button>
              </>
            ) : (
              <>
                <Button loading={answer.isPending} onClick={() => answer.mutate({ agree: true })}>Yes, I agree</Button>
                <Button variant="secondary" onClick={() => setWrong(true)}>Something is wrong</Button>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}
