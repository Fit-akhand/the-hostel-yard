import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge, Button, StatusBadge } from '../ui'
import { PayPanel } from './PayPanel'
import { SecurityBox } from './SecurityBox'
import { ResidentAvatar } from '../people/ResidentAvatar'
import { formatINR, cx } from '../../utils/format'
import { monthLabel } from '../../utils/dates'

const STEP = 40

// A row for someone whose security is still to come, with no rent month behind it.
export const securityRow = (s, canCollect) => ({ ...s, rentDueId: `security-${s.tenantId}`, securityOnly: true, amount: 0, paidAmount: 0, canCollect })

function Row({ due, open, onToggle, showProperty }) {
  const box = useRef(null)
  const balance = Math.max(0, due.amount - due.paidAmount)
  const security = due.security || 0
  // Brings the tapped name to the top of what is visible, so the details below it can be read at once.
  useEffect(() => { if (open) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [open])

  return (
    <li ref={box} className={cx('min-w-0 rounded-2xl border bg-card transition-colors', open ? 'border-brand' : 'border-line')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-3 text-left">
        <ResidentAvatar tenantId={due.tenantId} name={due.name} pictureAt={due.profilePictureAt} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-ink-950">{due.name}</span>
          <span className="block text-[13px] leading-snug text-ink-600">{due.place || due.property}</span>
          <span className="block text-xs text-ink-500">{[due.securityOnly ? null : monthLabel(due.billingMonth), showProperty && due.place ? due.property : null].filter(Boolean).join(' · ')}</span>
          {security && !due.securityOnly ? <span className="block text-xs text-ink-600">Rent {formatINR(balance)} + security {formatINR(security)}</span> : null}
        </span>
        <span className="grid justify-items-end gap-1">
          <span className="font-semibold text-ink-950">{formatINR(balance + security || due.amount)}</span>
          {due.waiting ? <Badge tone="warning">Waiting to verify</Badge> : security && !balance ? <Badge tone="warning">Security</Badge> : <StatusBadge status={due.status} />}
        </span>
        <ChevronDown size={18} aria-hidden="true" className={cx('shrink-0 text-ink-400 transition-transform', open && 'rotate-180')} />
      </button>
      {open ? <div className="thy-open border-t border-line p-3 sm:p-4">{due.securityOnly ? <SecurityBox key={due.security} due={due} open /> : <PayPanel due={due} />}</div> : null}
    </li>
  )
}

// Rent months as a list that opens in place: tap a name and the details slide down under it.
// Give `more` ({ left, loading, onMore }) when the server sends the list a page at a time.
export function DueList({ dues, all = dues, resetKey, more, onOpen }) {
  const [open, setOpenRow] = useState(null)
  const setOpen = (id) => { setOpenRow(id); onOpen?.(id) }
  const [shown, setShown] = useState(STEP)
  useEffect(() => { setShown(STEP) }, [resetKey])
  // The open one stays where it is, even when a payment moves it out of the chosen filter.
  const wanted = new Set(dues.map((d) => d.rentDueId))
  const rows = all.filter((d) => wanted.has(d.rentDueId) || d.rentDueId === open)

  // Room numbers repeat between properties, so the property is named when the list mixes them.
  const mixed = new Set(all.map((d) => d.property)).size > 1

  return (
    <div className="grid grid-cols-1 gap-2">
      <ul className="grid grid-cols-1 gap-2">
        {(more ? rows : rows.slice(0, shown)).map((due) => <Row key={due.rentDueId} due={due} showProperty={mixed} open={open === due.rentDueId} onToggle={() => setOpen(open === due.rentDueId ? null : due.rentDueId)} />)}
      </ul>
      {more?.left ? <Button type="button" variant="secondary" loading={more.loading} onClick={more.onMore}>Show more ({more.left} left)</Button> : null}
      {!more && rows.length > shown ? <Button type="button" variant="secondary" onClick={() => setShown((n) => n + STEP)}>Show more ({rows.length - shown} left)</Button> : null}
    </div>
  )
}
