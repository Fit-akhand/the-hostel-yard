import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { paymentApi } from '../../services/apis'
import { Button, Input } from '../ui'
import { Modal } from '../modals/Modal'
import { Empty } from '../dashboard/parts'
import { DueList, securityRow } from './DueList'
import { usePropertyStore } from '../../store/propertyStore'
import { asArray } from '../../utils/collections'
import { formatINR } from '../../utils/format'

// Type a UTR and see everything recorded under it, added up, to compare with the bank statement.
function UtrCheck() {
  const [utr, setUtr] = useState('')
  const [bank, setBank] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const look = async () => {
    setBusy(true); setError(''); setResult(null)
    try { setResult(await paymentApi.utr(utr.trim())) } catch (e) { setError(e.errors?.[0]?.message || e.message) } finally { setBusy(false) }
  }
  const diff = result && bank ? Number(bank) - result.total : null
  return (
    <details className="rounded-xl border border-line p-3 text-sm">
      <summary className="cursor-pointer font-medium text-ink-950">Check a UTR against the bank statement</summary>
      <div className="mt-3 grid gap-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
          <Input placeholder="UTR / transaction number" value={utr} onChange={(e) => setUtr(e.target.value)} autoComplete="off" />
          <Input type="number" min="0" placeholder="Bank amount ₹" value={bank} onChange={(e) => setBank(e.target.value)} />
          <Button type="button" variant="secondary" loading={busy} disabled={utr.trim().length < 4} onClick={look}>Check</Button>
        </div>
        {error ? <p className="text-danger" role="alert">{error}</p> : null}
        {result ? (
          <div className="grid gap-1">
            {result.parts.length ? result.parts.map((p, i) => <p key={i} className="flex justify-between"><span className="text-ink-600">{p.tenant} · {p.kind}{p.label ? ` ${p.label}` : ''}{p.status === 'PENDING' ? ' (to verify)' : ''}</span><span>{formatINR(p.amount)}</span></p>) : <p className="text-ink-600">Nothing is recorded under this number.</p>}
            <p className="flex justify-between border-t border-line pt-1 font-semibold"><span>Total recorded</span><span>{formatINR(result.total)}</span></p>
            {diff !== null ? <p className={diff === 0 ? 'font-semibold text-success' : 'font-semibold text-danger'}>{diff === 0 ? 'Matches the bank statement.' : `Bank shows ${formatINR(Number(bank))}: ${diff > 0 ? `${formatINR(diff)} is not recorded yet.` : `${formatINR(-diff)} more is recorded than the bank received.`}`}</p> : null}
          </div>
        ) : null}
      </div>
    </details>
  )
}

// Take rent at the desk: search the name, tap it, and pay without leaving the list.
// Opened from a resident's page it already shows only that resident (`find`), in their property.
export function CollectRent({ open, onClose, find = '', property }) {
  const chosen = usePropertyStore((s) => s.currentPropertyId)
  const propertyId = property || chosen
  const [search, setSearch] = useState(find)
  const query = useQuery({ queryKey: ['collectable', propertyId], queryFn: () => paymentApi.collectable(propertyId ? { propertyId } : {}), enabled: open, refetchOnMount: 'always' })
  if (!open) return null
  const q = search.trim().toLowerCase()
  const dues = [
    ...asArray(query.data?.dues).map((d) => ({ ...d, status: d.overdue ? 'OVERDUE' : d.paidAmount ? 'PARTIAL' : 'PENDING', canCollect: true })),
    // Rent paid, security still to come.
    ...asArray(query.data?.security).map((s) => securityRow(s, true)),
  ]
    .filter((d) => !q || [d.name, d.phone, d.place, d.property].join(' ').toLowerCase().includes(q))
  const close = () => { setSearch(find); onClose() }

  return (
    <Modal open wide title="Collect rent" onClose={close}>
      <div className="grid grid-cols-1 gap-3">
        <Input type="search" autoFocus={!find} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone or room…" aria-label="Search who is paying" />
        {query.isLoading ? <p className="text-sm text-ink-600">Loading…</p> : null}
        {query.isError ? <p className="text-sm text-danger" role="alert">{query.error.message}</p> : null}
        {query.data && !dues.length ? <Empty>{q ? 'Nobody with money pending matches.' : 'Nothing is pending.'}</Empty> : null}
        {dues.length ? <p className="text-xs text-ink-500">Tap a name to take the payment.</p> : null}
        <DueList dues={dues} resetKey={q} />
        <UtrCheck />
      </div>
    </Modal>
  )
}
