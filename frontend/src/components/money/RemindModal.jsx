import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { rentApi } from '../../services/apis'
import { Badge, Button } from '../ui'
import { Modal } from '../modals/Modal'
import { formatINR } from '../../utils/format'
import { monthLabel } from '../../utils/dates'
import { asArray } from '../../utils/collections'

const CHANNEL = { WHATSAPP: 'WhatsApp', SMS: 'SMS', EMAIL: 'e-mail' }
const when = (days) => (days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'due today' : `due in ${days} day${days === 1 ? '' : 's'}`)
const STATE = { TO_VERIFY: 'Payment to verify', REMINDED: 'Reminded today' }

// Pick residents who owe rent and remind them together. Sent in small lots, so a long list does not time out.
export function RemindModal({ propertyId, onClose }) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['rent-reminders', propertyId], queryFn: () => rentApi.toRemind(propertyId ? { propertyId } : {}), refetchOnMount: 'always', refetchOnWindowFocus: false, gcTime: 0 })
  const data = query.data
  const people = asArray(data?.people)
  const ready = people.filter((p) => p.state === 'READY')
  const [picked, setPicked] = useState(null) // null: everyone who is late
  const chosen = ready.filter((p) => (picked ? picked.has(p._id) : p.days < 0))
  const [progress, setProgress] = useState(null)
  const [done, setDone] = useState(null)
  const channels = asArray(data?.channels).map((c) => CHANNEL[c])

  const toggle = (id) => {
    const next = new Set(chosen.map((p) => p._id))
    if (!next.delete(id)) next.add(id)
    setPicked(next)
  }
  const send = async () => {
    const ids = chosen.map((p) => p._id)
    const results = []
    let error = null
    setProgress(0)
    for (let i = 0; i < ids.length && !error; i += data.atOnce) {
      try {
        results.push(...(await rentApi.remind(ids.slice(i, i + data.atOnce))).results)
        setProgress(results.length)
      } catch (e) {
        error = e.message
      }
    }
    setProgress(null)
    setDone({ results, error, left: ids.length - results.length })
    qc.invalidateQueries({ queryKey: ['rent-reminders'] })
  }
  const count = (result) => done.results.filter((r) => r.result === result).length

  let body
  if (query.isLoading) body = <p className="text-sm text-ink-600">Loading…</p>
  else if (query.isError) body = <p className="text-sm text-danger">{query.error.message}</p>
  else if (done) {
    const failed = done.results.filter((r) => r.result === 'FAILED')
    const skipped = done.results.filter((r) => STATE[r.result]).length
    body = (
      <div className="grid gap-3 text-sm text-ink-800" role="status">
        {count('SENT') ? <p><strong>{count('SENT')}</strong> sent on {channels.join(', ')}.</p> : null}
        {count('APP_ONLY') ? <p><strong>{count('APP_ONLY')}</strong> told in the app only.</p> : null}
        {skipped ? <p><strong>{skipped}</strong> left out: already reminded today, or a payment is waiting to be verified.</p> : null}
        {failed.length ? (
          <div className="text-danger">
            <p><strong>{failed.length}</strong> could not be reached:</p>
            <ul className="list-disc pl-5">{failed.map((r) => <li key={r._id}>{r.name}{r.error ? ` (${r.error})` : ''}</li>)}</ul>
          </div>
        ) : null}
        {done.error ? <p className="text-danger">Stopped with {done.left} not sent: {done.error}</p> : null}
        <Button onClick={onClose}>Done</Button>
      </div>
    )
  } else if (!data.on) body = <p className="text-sm text-ink-600">Rent reminders are switched off. The owner can switch them on in Settings, under Notifications.</p>
  else if (!people.length) body = <p className="text-sm text-ink-600">Nobody owes rent.</p>
  else {
    body = (
      <div className="grid gap-4">
        <p className="text-sm text-ink-600">
          {channels.length ? `Goes out on ${channels.join(', ')}${data.inApp ? ' and in the app' : ''}.` : data.inApp ? 'WhatsApp, SMS and e-mail are off, so only residents who use the app will see it.' : 'All channels are off in Settings, so nobody can be reached.'}
          {' '}Each person gets one reminder a day at most.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPicked(null)}>Only late</Button>
          <Button size="sm" variant="secondary" onClick={() => setPicked(new Set(ready.map((p) => p._id)))}>Everyone</Button>
          <Button size="sm" variant="secondary" onClick={() => setPicked(new Set())}>None</Button>
        </div>
        <ul className="max-h-[45vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {people.map((p) => {
            const off = p.state !== 'READY'
            return (
              <li key={p._id}>
                <label className={`flex items-center gap-3 p-3 text-sm ${off ? 'opacity-60' : 'cursor-pointer'}`}>
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--color-brand)]" disabled={off || progress !== null} checked={chosen.includes(p)} onChange={() => toggle(p._id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-ink-950">{p.name}</span>
                    <span className="block text-xs text-ink-500">{[p.months.map(monthLabel).join(', '), p.place || p.property].filter(Boolean).join(' · ')}</span>
                    {!off && !channels.length && !p.hasAccount ? <span className="block text-xs text-warning">Does not use the app</span> : null}
                  </span>
                  <span className="grid justify-items-end gap-1 text-right">
                    <span className="font-semibold text-ink-950">{formatINR(p.balance)}</span>
                    {off ? <Badge tone="neutral">{STATE[p.state]}</Badge> : <span className={`text-xs ${p.days < 0 ? 'text-danger' : 'text-ink-500'}`}>{when(p.days)}</span>}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
        <Button loading={progress !== null} disabled={!chosen.length || (!channels.length && !data.inApp)} onClick={send}>
          {progress !== null ? `Sending… ${progress} of ${chosen.length}` : `Remind ${chosen.length} resident${chosen.length === 1 ? '' : 's'}`}
        </Button>
      </div>
    )
  }
  return <Modal open title="Remind about rent" onClose={progress === null ? onClose : undefined}>{body}</Modal>
}
