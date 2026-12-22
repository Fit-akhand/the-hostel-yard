import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle, BedDouble, Building2, CalendarClock, CheckCircle2, Coffee, CreditCard, Download, FileText, Layers, Lock, Megaphone,
  MessageSquareWarning, Moon, Phone, QrCode, ShieldCheck, Soup, Sun, Users,
} from 'lucide-react'
import { myGuestApi, residentApi, residentDocsApi } from '../../services/apis'
import { Badge, Button, Card, ErrorState, Skeleton } from '../../components/ui'
import { DocumentThumbs } from '../../components/docs/DocumentThumbs'
import { Empty, Greeting, IconCircle, Line, Panel, QuickActions, Stat } from '../../components/dashboard/parts'
import { AddPictureReminder } from '../../components/people/ProfilePicture'
import { Modal } from '../../components/modals/Modal'
import { floorName } from '../inventory/RoomMapForms'
import { formatDate, formatINR } from '../../utils/format'
import { monthLabel } from '../../utils/dates'
import { asArray } from '../../utils/collections'

const METHOD = { CASH: 'Cash', UPI: 'UPI', ONLINE: 'Online', BANK_TRANSFER: 'Bank transfer', ADVANCE: 'Advance' }
const ROOM_TYPE = { SINGLE: 'Single room', DOUBLE: 'Double sharing', TRIPLE: 'Triple sharing', DORMITORY: 'Dormitory' }
const PAYMENT_STATE = { VERIFIED: ['Paid', 'success'], PENDING: ['Checking', 'warning'], REJECTED: ['Rejected', 'danger'] }
const MEALS = { BREAKFAST: ['Breakfast', Sun, 'orange'], LUNCH: ['Lunch', Soup, 'green'], SNACKS: ['Evening snacks', Coffee, 'purple'], DINNER: ['Dinner', Moon, 'blue'] }
const AGREEMENT = { ACTIVE: ['Active', 'success'], TO_SIGN: ['To be signed', 'warning'], AWAITING_MANAGEMENT: ['Awaiting management', 'warning'], NONE: ['Not made yet', 'neutral'] }
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`

function Fact({ icon: Icon, label, children }) {
  return (
    <li className="flex min-w-0 items-start gap-2.5 text-sm">
      <Icon size={16} className="mt-0.5 shrink-0 text-ink-500" aria-hidden="true" />
      <span className="shrink-0 text-ink-600">{label}:</span> <span className="min-w-0 break-words font-semibold text-ink-950">{children}</span>
    </li>
  )
}

// What the resident has to do first: sign or finish their form, or answer a guest.
function Notices() {
  const guests = useQuery({ queryKey: ['my-guests'], queryFn: myGuestApi.list, refetchInterval: 30000 })
  const docs = useQuery({ queryKey: ['resident-docs', '/me'], queryFn: residentDocsApi('/me').profile })
  const waiting = asArray(guests.data?.passes).filter((p) => p.status === 'PENDING')
  const toSign = asArray(docs.data?.documents).filter((d) => d.status === 'SENT').length
  const formOpen = ['NOT_STARTED', 'REJECTED'].includes(docs.data?.kyc.status)
  // Photo and ID may already be on file, taken when the bed was booked.
  const files = docs.data?.kyc.documents || []
  const hasPapers = files.some((d) => d.kind === 'PHOTO') && files.some((d) => d.kind === 'ID_FRONT')
  const banner = (title, text, to, action) => (
    <Card className="flex flex-wrap items-center justify-between gap-3 border-brand p-4">
      <div><p className="font-bold text-ink-950">{title}</p><p className="text-sm text-ink-600">{text}</p></div>
      <Link to={to}><Button>{action}</Button></Link>
    </Card>
  )

  return (
    <>
      {toSign || formOpen ? banner(
        toSign ? 'Your agreement is ready to sign' : docs.data.kyc.status === 'REJECTED' ? 'Your resident form needs a fix' : 'Complete your resident form',
        toSign ? 'Read it and sign it on your phone.' : hasPapers ? 'Your photo and ID are saved. Check your details and sign.' : 'Fill in your details, upload your ID and sign.',
        '/tenant/documents', 'Open documents'
      ) : null}
      {waiting.length ? banner(waiting.length === 1 ? `${waiting[0].visitorName} wants to visit you` : `${waiting.length} guests are waiting`, 'Approve or decline so the gate knows.', '/tenant/guests', 'Answer now') : null}
      {files.length ? (
        <Panel title="Your photo and ID" to="/tenant/documents" linkLabel="Open documents" className="order-last">
          <DocumentThumbs documents={files} fileUrl={residentDocsApi('/me').fileUrl} />
        </Panel>
      ) : null}
    </>
  )
}

export function TenantDashboardPage() {
  const [callOpen, setCallOpen] = useState(false)
  const home = useQuery({ queryKey: ['resident-home'], queryFn: residentApi.dashboard, refetchOnMount: 'always' })

  if (home.isLoading) {
    return (
      <div className="grid gap-4" aria-busy="true">
        <Skeleton className="h-14 w-64 max-w-full" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    )
  }
  if (home.isError) return <ErrorState message={home.error.message} onRetry={() => home.refetch()} />

  const data = home.data
  const { stay, agreement, nextDue, dues, lastPayment, deposit, rent, contact, contacts: rawContacts } = data
  const contacts = rawContacts?.length ? rawContacts : (contact ? [contact] : [])
  const [agreementLabel, agreementTone] = AGREEMENT[agreement.state]
  const payTo = nextDue ? `/tenant/payments?due=${nextDue._id}` : '/tenant/payments'
  const receipt = lastPayment ? `/tenant/receipts/${lastPayment._id}` : null
  const call = contact ? `tel:${contact.phone}` : null

  const actions = [
    { label: 'Pay rent', icon: CreditCard, tone: 'red', to: payTo },
    nextDue && { label: 'View QR', icon: QrCode, tone: 'green', to: payTo },
    { label: 'Raise complaint', icon: MessageSquareWarning, tone: 'purple', to: '/tenant/complaints' },
    { label: 'My documents', icon: FileText, tone: 'orange', to: '/tenant/documents' },
    receipt && { label: 'Last receipt', icon: Download, tone: 'blue', to: receipt },
    contacts.length && { label: 'Call manager', icon: Phone, tone: 'green', onClick: () => setCallOpen(true) },
  ].filter(Boolean)

  return (
    <div className="grid grid-cols-1 gap-4">
      <Greeting name={data.name.split(' ')[0]} subtitle="Here’s your account summary.">
        <span className="rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink-800">
          {new Date(`${data.today}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}
        </span>
      </Greeting>

      <Notices />
      <AddPictureReminder name={data.name} />

      <div className="thy-hero-card rounded-2xl border border-white/10 p-4 text-white sm:hidden">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60">{data.property || 'My stay'}</p>
            <p className="mt-1 font-display text-2xl font-semibold tracking-tight">
              {stay ? `Room ${stay.roomNumber} · Bed ${stay.bedNumber}` : 'Bed not assigned'}
            </p>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${dues.total ? 'bg-rose-500/20 text-rose-200' : 'bg-emerald-500/20 text-emerald-200'}`}>
            {dues.total ? `${dues.count} due` : 'Paid up'}
          </span>
        </div>
        <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-white/10 pt-3">
          <div>
            <p className="text-xs text-white/60">{nextDue?.overdue ? 'Overdue rent' : dues.total ? 'Total pending' : 'Monthly rent'}</p>
            <p className="mt-0.5 text-lg font-bold tabular">{formatINR(dues.total || rent?.monthly || 0)}</p>
          </div>
          <Link to={payTo} className="shrink-0 rounded-full bg-brand inline-flex min-h-11 items-center px-5 text-sm font-semibold text-white shadow-sm transition active:scale-95">
            {dues.total ? 'Pay now' : 'View rent'}
          </Link>
        </div>
      </div>

      {/* Phone order: what to pay, the everyday buttons, today's food, then the details. */}
      <QuickActions items={actions} className="sm:hidden" />

      <div className="grid grid-cols-2 gap-3 max-sm:order-2 xl:grid-cols-4 [&>*:nth-child(-n+2)]:max-sm:hidden">
        <Stat icon={CalendarClock} tone="red" label={nextDue?.overdue ? 'Rent overdue' : 'Next rent due'} value={nextDue ? formatINR(nextDue.amount) : rent ? formatINR(rent.monthly) : '—'} colorValue={Boolean(nextDue)}
          hint={nextDue ? `Due on ${formatDate(nextDue.dueDate)}` : 'Nothing due now'} footer={rent ? `Rent day: ${ordinal(rent.dueDay)} of every month` : null} to={payTo} />
        <Stat icon={AlertCircle} tone={dues.total ? 'red' : 'green'} label="Total dues" value={formatINR(dues.total)} colorValue hint={dues.count ? `${dues.count} month${dues.count === 1 ? '' : 's'} pending` : 'You are all paid up'} footer="View dues" to="/tenant/rent" />
        <Stat icon={CheckCircle2} tone="green" label="Last payment" value={lastPayment ? formatINR(lastPayment.amount) : '—'} colorValue={Boolean(lastPayment)} hint={lastPayment ? `Paid on ${formatDate(lastPayment.date)}` : 'No verified payment yet'} footer={lastPayment ? `Paid by ${METHOD[lastPayment.method] || lastPayment.method}` : null} to={receipt || '/tenant/payments'} />
        <Stat icon={ShieldCheck} tone="blue" label="Security deposit" value={deposit ? formatINR(deposit.received) : '—'} colorValue={Boolean(deposit)} hint={deposit ? (deposit.settled ? 'Settled' : 'Refundable') : 'Not recorded'}
          footer={deposit ? (deposit.settled ? 'Settled' : deposit.received < deposit.agreed ? `${formatINR(deposit.agreed - deposit.received)} still to pay` : 'Paid') : null} />
      </div>

      <div className="grid grid-cols-1 gap-4 max-sm:order-4 xl:grid-cols-12">
        <Card className="flex flex-col gap-4 p-4 sm:p-5 md:flex-row md:flex-wrap xl:col-span-8">
          <div className="hidden min-h-36 flex-col items-center justify-center sm:flex rounded-2xl bg-gradient-to-br from-red-500/15 via-orange-500/10 to-blue-500/15 text-center md:w-[180px] md:shrink-0">
            <BedDouble size={48} strokeWidth={1.5} className="text-brand" aria-hidden="true" />
            <p className="mt-2 text-3xl font-bold text-ink-950">{stay?.roomNumber || '—'}</p>
            <p className="text-sm text-ink-700">{stay ? `Bed ${stay.bedNumber}` : 'No bed yet'}</p>
          </div>
          <div className="min-w-0 md:grow-[999] md:basis-[270px]">
            <h2 className="mb-3 text-xl font-bold text-ink-950">{stay ? `Room ${stay.roomNumber} · Bed ${stay.bedNumber}` : 'Your bed is not given yet'}</h2>
            <ul className="grid grid-cols-1 gap-2">
              {data.property ? <Fact icon={Building2} label="Property">{data.property}</Fact> : null}
              {stay ? <Fact icon={Users} label="Room type">{ROOM_TYPE[stay.type] || stay.type}</Fact> : null}
              {stay ? <Fact icon={Layers} label="Floor">{floorName(stay.floor)}</Fact> : null}
              {agreement.lockInMonths != null ? <Fact icon={Lock} label="Lock-in">{agreement.lockInMonths} months</Fact> : null}
              <Fact icon={CalendarClock} label="Notice period">{agreement.noticePeriodDays} days</Fact>
            </ul>
            <Link to="/tenant/stay" className="mt-3 inline-block"><Button variant="secondary" size="sm">Room details and move-out</Button></Link>
          </div>
          <div className="flex flex-col gap-3 rounded-xl border border-line p-4 md:grow md:basis-[240px]">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-ink-950">Agreement</h3><Badge tone={agreementTone}>{agreementLabel}</Badge></div>
            <dl className="grid gap-2 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-ink-600">Moved in</dt><dd className="font-semibold text-ink-950">{formatDate(agreement.start)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-600">Agreement ends</dt><dd className="font-semibold text-ink-950">{agreement.end ? formatDate(agreement.end) : 'Not set'}</dd></div>
            </dl>
            <Link to="/tenant/documents" className="mt-auto"><Button variant="secondary" size="sm" className="w-full">View agreement</Button></Link>
            {agreement.end ? <Link to="/tenant/stay" className="py-2 text-center text-sm font-semibold text-brand hover:underline">Ask to extend</Link> : null}
          </div>
        </Card>
        <QuickActions items={actions} className="max-sm:hidden xl:col-span-4" />
      </div>

      <div className="grid grid-cols-1 gap-4 max-sm:order-3 lg:grid-cols-2 xl:grid-cols-12">
        <Panel title="Payment history" to="/tenant/payments" className="xl:col-span-4">
          {data.payments.length ? (
            <ul>
              {data.payments.map((p) => {
                const [label, tone] = PAYMENT_STATE[p.status] || [p.status, 'neutral']
                return <Line key={p._id} to={p.status === 'VERIFIED' ? `/tenant/receipts/${p._id}` : undefined} icon={p.status === 'VERIFIED' ? Download : CreditCard} tone={p.status === 'VERIFIED' ? 'blue' : 'orange'} title={p.billingMonth ? monthLabel(p.billingMonth) : formatDate(p.date)} sub={`${formatDate(p.date)} · ${METHOD[p.method] || p.method}`} value={formatINR(p.amount)} badge={label} badgeTone={tone} />
              })}
            </ul>
          ) : <Empty>No payments yet.</Empty>}
        </Panel>
        <Panel title="Due details" to="/tenant/rent" className="xl:col-span-4">
          {dues.items.length ? (
            <>
              <ul>{dues.items.map((d) => <Line key={d._id} to={`/tenant/payments?due=${d._id}`} icon={AlertCircle} tone={d.overdue ? 'red' : 'orange'} title={`Rent for ${monthLabel(d.billingMonth)}`} sub={`Due ${formatDate(d.dueDate)}${d.lateFee ? ` · late fee ${formatINR(d.lateFee)}` : ''}`} value={formatINR(d.amount)} badge={d.overdue ? 'Overdue' : 'Due'} badgeTone={d.overdue ? 'danger' : 'warning'} />)}</ul>
              <div className="mt-auto pt-3">
                <p className="mb-2 flex justify-between text-sm font-bold text-ink-950"><span>Total due</span><span className="tabular text-brand">{formatINR(dues.total)}</span></p>
                <Link to={payTo}><Button className="w-full">Pay dues</Button></Link>
              </div>
            </>
          ) : <Empty>Nothing to pay. Thank you!</Empty>}
        </Panel>
        <Panel title="Announcements" to="/tenant/announcements" className="lg:col-span-2 xl:col-span-4">
          {data.announcements.length ? (
            <ul>{data.announcements.map((a) => <Line key={a._id} to="/tenant/announcements" icon={Megaphone} tone="blue" title={a.title} sub={`${formatDate(a.date)} · ${a.message}`} />)}</ul>
          ) : <Empty>No announcements.</Empty>}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel title="Food menu · today" to="/tenant/food" linkLabel="Full week" className="xl:col-span-9">
          {data.food.meals.some((m) => m.items) ? (
            <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {data.food.meals.map(({ meal, time, items }) => {
                const [label, icon, tone] = MEALS[meal] || [meal, Soup, 'orange']
                return (
                  <li key={meal} className="flex gap-3 rounded-xl border border-line p-3">
                    <IconCircle icon={icon} tone={tone} className="!h-10 !w-10" />
                    <div className="min-w-0"><p className="text-sm font-bold text-ink-950">{label}</p>{time ? <p className="text-xs text-ink-500">{time}</p> : null}<p className="text-sm text-ink-700">{items || 'Not listed'}</p></div>
                  </li>
                )
              })}
            </ul>
          ) : <Empty>The food menu for today has not been added.</Empty>}
        </Panel>
        <Panel title="Need help?" className="xl:col-span-3">
          <p className="text-sm text-ink-600">
            {contacts.length > 1
              ? `${contacts.length} managers are assigned to your property.`
              : contact
                ? `${contact.role}: ${contact.name}`
                : 'Please speak to the staff at your property.'}
          </p>
          {contacts.length ? (
            <div className="mt-3 grid gap-2">
              {contacts.length > 1 ? (
                <Button className="w-full" onClick={() => setCallOpen(true)}><Phone size={16} /> Call manager</Button>
              ) : (
                <a href={call}><Button className="w-full"><Phone size={16} /> {contact.phone}</Button></a>
              )}
              <Link to="/tenant/complaints"><Button variant="secondary" className="w-full">Raise a complaint{data.openComplaints ? ` (${data.openComplaints} open)` : ''}</Button></Link>
            </div>
          ) : null}
        </Panel>
      </div>

      {callOpen ? (
        <Modal open title="Call manager" onClose={() => setCallOpen(false)}>
          <div className="grid gap-2.5">
            {contacts.map((c) => (
              <a
                key={`${c.phone}-${c.name}`}
                href={`tel:${c.phone}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card p-3.5 transition hover:border-brand/40 active:scale-[0.99]"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-950">{c.name}</p>
                  <p className="text-xs text-ink-500">{c.role} · <span className="tabular font-medium text-ink-700">{c.phone}</span></p>
                </div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <Phone size={18} aria-hidden="true" />
                </span>
              </a>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
