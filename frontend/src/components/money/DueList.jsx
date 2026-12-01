import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge, Button, StatusBadge } from '../ui'
import { PayPanel } from './PayPanel'
import { formatINR, cx, initials } from '../../utils/format'
import { monthLabel } from '../../utils/dates'

const STEP = 40

function Row({ due, open, onToggle }) {
  const box = useRef(null)
  const balance = Math.max(0, due.amount - due.paidAmount)
  // Brings the tapped name to the top of what is visible, so the details below it can be read at once.
  useEffect(() => { if (open) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [open])

  return (
    <li ref={box} className={cx('min-w-0 rounded-2xl border bg-card transition-colors', open ? 'border-brand' : 'border-line')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-3 text-left">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand">{initials(due.name)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-ink-950">{due.name}</span>
          <span className="block truncate text-xs text-ink-500">{[monthLabel(due.billingMonth), due.place || due.property].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="grid justify-items-end gap-1">
          <span className="font-semibold text-ink-950">{formatINR(balance || due.amount)}</span>
          {due.waiting ? <Badge tone="warning">Waiting to verify</Badge> : <StatusBadge status={due.status} />}
        </span>
        <ChevronDown size={18} aria-hidden="true" className={cx('shrink-0 text-ink-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open ? <div className="thy-open border-t border-line p-3 sm:p-4"><PayPanel due={due} /></div> : null}
    </li>
  )
}

// Rent months as a list that opens in place: tap a name and the details slide down under it.
export function DueList({ dues, all = dues, resetKey }) {
  const [open, setOpen] = useState(null)
  const [shown, setShown] = useState(STEP)
  useEffect(() => { setShown(STEP) }, [resetKey])
  // The open one stays where it is, even when a payment moves it out of the chosen filter.
  const wanted = new Set(dues.map((d) => d.rentDueId))
  const rows = all.filter((d) => wanted.has(d.rentDueId) || d.rentDueId === open)

  return (
    <div className="grid grid-cols-1 gap-2">
      <ul className="grid grid-cols-1 gap-2">
        {rows.slice(0, shown).map((due) => <Row key={due.rentDueId} due={due} open={open === due.rentDueId} onToggle={() => setOpen(open === due.rentDueId ? null : due.rentDueId)} />)}
      </ul>
      {rows.length > shown ? <Button type="button" variant="secondary" onClick={() => setShown((n) => n + STEP)}>Show more ({rows.length - shown} left)</Button> : null}
    </div>
  )
}
