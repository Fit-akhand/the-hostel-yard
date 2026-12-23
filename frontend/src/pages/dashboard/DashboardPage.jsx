import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, BadgeCheck, BarChart3, BedDouble, BookOpen, Building2, CalendarCheck, CalendarClock, ChartNoAxesColumn, Clock, DoorOpen, FileText, IndianRupee,
  Landmark, LogOut, Megaphone, MessageSquareWarning, PhoneCall, Plus, ReceiptText, UserCog, UserPlus, UserRound, Users, UtensilsCrossed, Wallet,
} from 'lucide-react'
import { dashboardApi, payrollApi } from '../../services/apis'
import { Card, ErrorState, Select, Skeleton } from '../../components/ui'
import { Delta, Empty, Greeting, IconCircle, Line, Panel, QuickActions, Stat } from '../../components/dashboard/parts'
import { CollectRent } from '../../components/money/CollectRent'
import { AdvanceQuick } from '../../components/money/AdvanceQuick'
import { BedDonut, MoneyChart, MoneyCompare } from '../../components/dashboard/charts'
import { usePropertyStore } from '../../store/propertyStore'
import { useAuthStore } from '../../store/authStore'
import { can } from '../../config/authz'
import { PERMISSIONS, ROLES } from '../../config/permissions'
import { cx, formatDate, formatINR } from '../../utils/format'
import { monthLabel, todayIndia } from '../../utils/dates'

const shortMonth = (month) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })
const METHOD = { CASH: 'Cash', UPI: 'UPI', ONLINE: 'Online', BANK_TRANSFER: 'Bank transfer', ADVANCE: 'Advance' }

const lastMonths = (count = 12) => {
  const [year, month] = todayIndia().split('-').map(Number)
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 1 - i, 1))
    return date.toISOString().slice(0, 7)
  })
}

function Loading() {
  return (
    <div className="grid gap-4" aria-busy="true">
      <Skeleton className="h-14 w-72 max-w-full" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  )
}

function Alerts({ data, rentTo, salaries, className }) {
  const due = salaries && (salaries.toPay || salaries.notCalculated) ? salaries : null
  const items = [
    due && {
      to: `/payroll?month=${due.month}`, icon: Wallet, tone: 'orange',
      title: due.toPay ? `${monthLabel(due.month)}: ${due.toPay} salar${due.toPay === 1 ? 'y' : 'ies'} to pay` : `${monthLabel(due.month)} salaries not worked out yet`,
      sub: [due.toPay ? formatINR(due.toPayAmount) : null, due.notCalculated ? `${due.notCalculated} not calculated yet` : null].filter(Boolean).join(' · '),
    },
    data.dues?.overdueTenants && { to: rentTo, icon: AlertTriangle, tone: 'red', title: `${data.dues.overdueTenants} resident${data.dues.overdueTenants === 1 ? ' has' : 's have'} overdue rent`, sub: `${formatINR(data.dues.overdue)} to collect` },
    data.collection?.waiting.count && { to: '/payments', icon: Clock, tone: 'orange', title: `${data.collection.waiting.count} payment${data.collection.waiting.count === 1 ? '' : 's'} to verify`, sub: formatINR(data.collection.waiting.amount) },
    data.agreements?.nextMonth + data.agreements?.thisMonth && { to: '/agreements-ending', icon: CalendarClock, tone: 'orange', title: `${data.agreements.nextMonth + data.agreements.thisMonth} agreement${data.agreements.nextMonth + data.agreements.thisMonth === 1 ? '' : 's'} ending soon`, sub: 'This month and next' },
    data.agreements?.ended && { to: '/agreements-ending', icon: FileText, tone: 'red', title: `${data.agreements.ended} agreement${data.agreements.ended === 1 ? '' : 's'} already ended`, sub: 'Renew or record the move-out' },
    data.complaints?.open && { to: '/complaints', icon: MessageSquareWarning, tone: 'purple', title: `${data.complaints.open} open complaint${data.complaints.open === 1 ? '' : 's'}`, sub: data.complaints.high ? `${data.complaints.high} high priority` : 'None urgent' },
    data.bookings?.newEnquiries && { to: '/enquiries', icon: PhoneCall, tone: 'blue', title: `${data.bookings.newEnquiries} new enquir${data.bookings.newEnquiries === 1 ? 'y' : 'ies'}`, sub: 'Waiting for a call' },
  ].filter(Boolean)

  return (
    <Panel title="Needs attention" className={className}>
      {items.length ? <ul>{items.map(({ title, ...item }) => <Line key={title} title={title} {...item} />)}</ul> : <Empty>Nothing is waiting. All clear.</Empty>}
    </Panel>
  )
}

// A row that slides sideways and never ends: three copies sit side by side, and when you drift into the first or last copy
// it quietly jumps one copy back, so the same actions keep coming. When everything fits on screen it is a plain row.
function LoopRow({ label, count, children }) {
  const ref = useRef(null)
  const [loop, setLoop] = useState(false)
  const gapOf = (el) => parseFloat(getComputedStyle(el).columnGap) || 0
  const periodOf = (el) => (el.scrollWidth + gapOf(el)) / (loop ? 3 : 1)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const check = () => {
      const one = loop ? periodOf(el) - gapOf(el) : el.scrollWidth
      setLoop(one > el.clientWidth + 1)
    }
    check()
    const watch = new ResizeObserver(check)
    watch.observe(el)
    return () => watch.disconnect()
  }, [loop, count])

  // Start in the middle copy, so there is room to go either way.
  useLayoutEffect(() => {
    if (loop && ref.current) ref.current.scrollLeft = periodOf(ref.current)
  }, [loop])

  const onScroll = () => {
    const el = ref.current
    if (!loop || !el) return
    const period = periodOf(el)
    if (el.scrollLeft < period * 0.5) el.scrollLeft += period
    else if (el.scrollLeft > period * 1.5) el.scrollLeft -= period
  }

  return (
    <ul ref={ref} onScroll={onScroll} className="flex gap-2.5 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={label}>
      {(loop ? [0, 1, 2] : [0]).map((copy) => children(copy))}
    </ul>
  )
}

export function DashboardPage() {
  const user = useAuthStore((s) => s.user)
  const propertyId = usePropertyStore((s) => s.currentPropertyId) || undefined
  const months = lastMonths()
  const [month, setMonth] = useState(months[0])
  const [collecting, setCollecting] = useState(false)
  const [advancing, setAdvancing] = useState(false)
  // Last month's salaries still to pay, for whoever runs salaries.
  const salariesDue = useQuery({
    queryKey: ['payroll', 'due', propertyId || ''],
    queryFn: () => payrollApi.due(propertyId ? { propertyId } : {}),
    enabled: can(user, PERMISSIONS.MANAGE_PAYROLL),
  })
  const home = useQuery({
    queryKey: ['dashboard', 'home', propertyId || '', month],
    queryFn: () => dashboardApi.home({ month, ...(propertyId ? { propertyId } : {}) }),
    placeholderData: (previous) => previous,
    refetchOnMount: 'always',
  })

  if (home.isLoading) return <Loading />
  if (home.isError) return <ErrorState message={home.error.message} onRetry={() => home.refetch()} />

  const data = home.data
  const { collection, expenses, dues, net, beds, tenants, complaints, bookings, staff, period } = data
  const owner = user?.role === ROLES.BUSINESS_OWNER
  const name = shortMonth(period.month)
  const { from, to } = period.previous
  const before = period.running ? (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`) : shortMonth(period.previous.month)
  const vs = (figure, upIsGood = true) => <Delta now={figure.total} before={figure.previous} label={before} upIsGood={upIsGood} />

  // The rent screen is not open to every role; others go to the residents who owe.
  const rentTo = can(user, PERMISSIONS.VIEW_DUES) ? '/rent' : '/tenants'

  const stat = {
    today: collection && { icon: Wallet, tone: 'green', label: 'Today’s collection', value: formatINR(collection.today), colorValue: true, hint: <Delta now={collection.today} before={collection.yesterday || null} label="yesterday" />, to: '/payments' },
    collection: collection && { icon: Wallet, tone: 'green', label: `Collection (${name})`, value: formatINR(collection.total), colorValue: true, hint: <><span className="block">Rent {formatINR(collection.rent)} + security {formatINR(collection.security)}</span><Delta now={collection.total} before={collection.previous || null} label={`${shortMonth(period.previous.month)}`} /></>, to: '/payments' },
    monthDues: dues && { icon: ReceiptText, tone: 'orange', label: `${name} dues`, value: formatINR(dues.month), hint: 'Still to collect for the month', to: rentTo === '/rent' ? `/rent?month=${period.month}` : rentTo },
    dues: dues && { icon: AlertTriangle, tone: 'red', label: `Total dues till ${name}`, value: formatINR(dues.total + dues.security), colorValue: true, hint: dues.security ? <><span className="block">Rent {formatINR(dues.total)} + security {formatINR(dues.security)}</span>{dues.overdue ? `${formatINR(dues.overdue)} rent overdue` : null}</> : dues.overdue ? `${formatINR(dues.overdue)} overdue` : 'Nothing overdue', to: rentTo === '/rent' ? `/rent?upto=${period.month}` : rentTo },
    expenses: expenses && { icon: ChartNoAxesColumn, tone: 'purple', label: `Expenses (${name})`, value: formatINR(expenses.total), hint: <>{vs(expenses, false)}{period.running ? <span className="block">Today {formatINR(expenses.today)}</span> : null}</>, to: '/expenses' },
    net: net && { icon: BarChart3, tone: 'blue', label: `Net income (${name})`, value: formatINR(net.total), colorValue: net.total >= 0, hint: period.running ? 'Rent collected less expenses' : vs(net) },
    properties: { icon: Building2, tone: 'blue', label: 'Properties', value: data.portfolio.properties, hint: `${data.portfolio.cities} ${data.portfolio.cities === 1 ? 'city' : 'cities'}`, to: '/properties' },
    rooms: beds && { icon: DoorOpen, tone: 'teal', label: 'Rooms', value: beds.rooms, hint: `On ${beds.floors} floor${beds.floors === 1 ? '' : 's'}`, to: '/rooms' },
    occupied: beds && { icon: BedDouble, tone: 'blue', label: 'Occupied beds', value: beds.occupied, hint: `${beds.occupancy}% occupancy`, to: '/rooms' },
    vacant: beds && { icon: BedDouble, tone: 'green', label: 'Vacant beds', value: beds.vacant, hint: `Out of ${beds.total} beds`, to: '/rooms' },
    tenants: tenants && { icon: Users, tone: 'blue', label: 'Residents', value: tenants.staying, hint: 'Staying now', to: '/tenants' },
    notice: tenants && { icon: LogOut, tone: 'orange', label: 'On notice', value: tenants.notice, hint: 'Moving out', to: '/tenants' },
    bookings: bookings && { icon: CalendarCheck, tone: 'teal', label: 'Open bookings', value: bookings.open, hint: 'Yet to move in', to: '/bookings' },
    complaints: complaints && { icon: MessageSquareWarning, tone: 'purple', label: 'Open complaints', value: complaints.open, hint: complaints.high ? <span className="font-semibold text-danger">{complaints.high} high priority</span> : 'None urgent', to: '/complaints' },
    staff: staff && { icon: UserCog, tone: 'orange', label: 'Employees', value: staff.employees || 0, hint: 'Working now', to: '/employees' },
  }
  const row = (...keys) => keys.map((key) => stat[key]).filter(Boolean)
  const headline = owner ? row('collection', 'dues', 'expenses', 'net') : row('today', 'collection', 'monthDues', 'dues', 'expenses', 'tenants', 'notice', 'bookings')
  const counts = owner ? row('properties', 'rooms', 'occupied', 'vacant', 'tenants', 'staff') : row('rooms', 'vacant', 'complaints', 'staff')

  // The dark card on a phone already carries these figures.
  const onHero = collection && dues ? [stat.collection, stat.dues, net ? stat.net : stat.today] : []

  const may = (permission) => can(user, permission)
  // The things done every day with money, one tap away.
  const daily = [
    may(PERMISSIONS.COLLECT_RENT) && { label: 'Collect rent', icon: IndianRupee, tone: 'green', onClick: () => setCollecting(true), hint: dues ? `${formatINR(dues.total + dues.security)} pending` : 'Cash or UPI' },
    // Advance rent is handled by the owner, and by a manager who verifies payments.
    (owner || (user?.role === ROLES.PROPERTY_MANAGER && may(PERMISSIONS.VERIFY_PAYMENTS))) && { label: 'Advance payment', icon: Wallet, tone: 'blue', onClick: () => setAdvancing(true), hint: 'For which month' },
    may(PERMISSIONS.ADD_EXPENSES) && { label: 'Add expense', icon: ReceiptText, tone: 'purple', to: '/expenses/new', hint: expenses ? `Today ${formatINR(expenses.today)}` : 'Record spending' },
    may(PERMISSIONS.VERIFY_PAYMENTS) && { label: 'Verify payments', icon: BadgeCheck, tone: 'orange', to: '/payments', hint: collection?.waiting.count ? `${collection.waiting.count} waiting` : 'Nothing waiting' },
    may(PERMISSIONS.VERIFY_PAYMENTS) && { label: 'Bank matching', icon: Landmark, tone: 'blue', to: '/reconcile', hint: 'Check UPI with statement' },
    may(PERMISSIONS.VIEW_EXPENSES) && { label: 'Day book', icon: BookOpen, tone: 'teal', to: '/expenses', hint: 'Spending day by day' },
    may(PERMISSIONS.VIEW_DUES) && { label: 'Rent dues', icon: ReceiptText, tone: 'red', to: '/rent', hint: dues?.overdueTenants ? `${dues.overdueTenants} overdue` : 'Month by month' },
  ].filter(Boolean)
  const actions = [
    may(PERMISSIONS.MANAGE_BOOKINGS) && { label: 'New booking', icon: Plus, tone: 'red', to: '/bookings/new' },
    may(PERMISSIONS.VIEW_ROOMS) && { label: 'Rooms & beds', icon: BedDouble, tone: 'blue', to: '/rooms' },
    (owner || may(PERMISSIONS.SEND_ANNOUNCEMENT)) && { label: 'Announce', icon: Megaphone, tone: 'orange', to: '/announcements/new' },
    owner && { label: 'Add property', icon: Building2, tone: 'teal', to: '/properties/new' },
    owner && { label: 'Add manager', icon: UserPlus, tone: 'blue', to: '/managers/new' },
    may(PERMISSIONS.MANAGE_FOOD_MENU) && { label: 'Food menu', icon: UtensilsCrossed, tone: 'orange', to: '/food-menu' },
    may(PERMISSIONS.VIEW_TENANTS) && { label: 'Residents', icon: UserRound, tone: 'purple', to: '/tenants' },
    { label: 'Reports', icon: BarChart3, tone: 'purple', to: '/reports' },
  ].filter(Boolean).slice(0, 6)

  const withMoney = data.series.length > 0
  const totals = data.properties.reduce((sum, p) => ({ occupied: sum.occupied + (p.occupied || 0), beds: sum.beds + (p.beds || 0), collection: sum.collection + (p.collection || 0), dues: sum.dues + (p.dues || 0) }), { occupied: 0, beds: 0, collection: 0, dues: 0 })

  return (
    <div className={cx('grid grid-cols-1 gap-4', home.isPlaceholderData && 'opacity-60')}>
      <Greeting name={user?.name?.split(' ')[0] || 'there'} subtitle={owner ? 'How your properties are doing.' : 'What’s happening at your property today.'}>
        {collection || expenses ? (
          <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month shown" className="!w-full sm:!w-52">
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </Select>
        ) : <span className="text-sm text-ink-600">{formatDate(data.today)}</span>}
      </Greeting>

      {collection && dues ? (
        <div className="thy-hero-card rounded-2xl border border-white/10 p-4 text-white sm:hidden">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60">Collection · {name}</p>
              <Link to="/payments" className="mt-1 block font-display text-3xl font-semibold tracking-tight tabular">{formatINR(collection.total)}</Link>
              <p className="mt-0.5 text-xs text-white/60">Rent {formatINR(collection.rent)} · security {formatINR(collection.security)}</p>
            </div>
            {may(PERMISSIONS.COLLECT_RENT) ? (
              <button type="button" onClick={() => setCollecting(true)} className="min-h-11 shrink-0 rounded-full bg-brand px-4 text-sm font-semibold text-white shadow-sm transition active:scale-95">
                Collect rent
              </button>
            ) : null}
          </div>
          <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-xs">
            <Link to={rentTo} className="-my-1.5 block py-1.5">
              <p className="text-white/55">Pending dues</p>
              <p className="mt-0.5 font-semibold text-rose-300 tabular">{formatINR(dues.total + dues.security)}</p>
              {dues.security ? <p className="mt-0.5 text-[11px] leading-tight text-white/60">with security {formatINR(dues.security)}</p> : null}
            </Link>
            <div>
              <p className="text-white/55">{net ? 'Net income' : 'Today'}</p>
              <p className={cx('mt-0.5 font-semibold tabular', net?.total < 0 ? 'text-rose-300' : 'text-emerald-300')}>{formatINR(net ? net.total : collection.today)}</p>
            </div>
            {beds ? (
              <div>
                <p className="text-white/55">Occupancy</p>
                <p className="mt-0.5 font-semibold tabular">{beds.occupancy}% <span className="text-white/55">({beds.vacant} free)</span></p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {daily.length ? (
        <>
        {/* On a phone every action is in sight at once; nothing to slide. */}
        <ul className="grid grid-cols-4 gap-x-1 gap-y-3 sm:hidden" aria-label="Daily accounts">
          {daily.map(({ label, icon, tone, to, onClick }) => {
            const body = (
              <>
                <IconCircle icon={icon} tone={tone} className="!h-12 !w-12 !rounded-2xl" />
                <span className="text-xs font-semibold leading-tight text-ink-800">{label}</span>
              </>
            )
            const shape = 'flex w-full flex-col items-center gap-1.5 rounded-xl py-1 text-center transition active:scale-95'
            return <li key={label}>{to ? <Link to={to} className={shape}>{body}</Link> : <button type="button" onClick={onClick} className={shape}>{body}</button>}</li>
          })}
        </ul>
        <Panel title="Daily accounts" className="max-sm:hidden">
          {/* One row that slides sideways and goes round in a circle: after the last action the first comes again. */}
          <LoopRow label="Daily accounts" count={daily.length}>
            {(copy) => daily.map(({ label, icon, tone, to, onClick, hint }) => {
              const body = (
                <>
                  <IconCircle icon={icon} tone={tone} className="!h-11 !w-11 shrink-0 !rounded-2xl sm:!h-10 sm:!w-10 sm:!rounded-full" />
                  <span className="min-w-0 text-left"><span className="block text-[13px] font-semibold leading-tight text-ink-950 sm:text-sm sm:font-bold">{label}</span><span className="hidden text-xs leading-snug text-ink-600 sm:block">{hint}</span></span>
                </>
              )
              const shape = 'flex h-full min-h-[64px] w-full items-center gap-3 rounded-2xl border border-line bg-card p-3 text-left transition active:scale-95 active:bg-ink-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 sm:gap-2.5 sm:rounded-xl sm:hover:border-brand sm:hover:shadow-md'
              const extra = copy ? { tabIndex: -1, 'aria-hidden': true } : {}
              return <li key={`${copy}-${label}`} className="flex w-[148px] shrink-0 sm:w-56">{to ? <Link to={to} className={shape} {...extra}>{body}</Link> : <button type="button" onClick={onClick} className={shape} {...extra}>{body}</button>}</li>
            })}
          </LoopRow>
        </Panel>
        </>
      ) : null}
      {/* What is waiting comes before the figures on a phone. */}
      <Alerts data={data} rentTo={rentTo} salaries={salariesDue.data} className="sm:hidden" />
      <CollectRent open={collecting} onClose={() => setCollecting(false)} />
      <AdvanceQuick open={advancing} onClose={() => setAdvancing(false)} />

      {headline.length ? <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{headline.map((s) => (onHero.includes(s) ? <div key={s.label} className="hidden sm:block"><Stat {...s} /></div> : <Stat key={s.label} {...s} />))}</div> : null}
      {counts.length ? <div className={cx('grid grid-cols-2 gap-3', owner ? 'md:grid-cols-3 2xl:grid-cols-6' : 'xl:grid-cols-4')}>{counts.map((s) => <Stat key={s.label} {...s} />)}</div> : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {withMoney ? (
          <Panel title={`Money in and out · ${monthLabel(period.month)}`} className="xl:col-span-6">
            <MoneyChart series={data.series} />
          </Panel>
        ) : null}
        {beds ? (
          <Panel title="Occupancy" to="/rooms" linkLabel="Rooms & beds" className={withMoney ? 'xl:col-span-3' : 'xl:col-span-5'}>
            <BedDonut beds={beds} />
          </Panel>
        ) : null}
        {collection && expenses ? (
          <Panel title={`${name} so far`} className="xl:col-span-3">
            <MoneyCompare collection={collection.total} expenses={expenses.total} />
          </Panel>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-12">
        {collection ? (
          <Panel title="Recent collections" to="/payments" className="xl:col-span-4">
            {data.recentCollections.length ? (
              <ul>{data.recentCollections.map((p) => <Line key={p._id} to={`/payments/${p._id}`} avatar={p.tenant.name} tone="green" title={p.tenant.name} sub={[formatDate(p.date), p.tenant.place || p.property].filter(Boolean).join(' · ')} value={formatINR(p.amount)} valueClass="text-success" badge={METHOD[p.method] || p.method} badgeTone="success" />)}</ul>
            ) : <Empty>No collections in this month yet.</Empty>}
          </Panel>
        ) : null}
        {dues ? (
          <Panel title="Top dues" to={rentTo} className="xl:col-span-4">
            {data.topDues.length ? (
              <ul>{data.topDues.map((d) => <Line key={d.tenant._id} to={`/tenants/${d.tenant._id}`} avatar={d.tenant.name} tone="red" title={d.tenant.name} sub={[d.tenant.place || d.property, d.since ? `since ${formatDate(d.since)}` : 'security', d.since && d.security ? `with security ${formatINR(d.security)}` : null].filter(Boolean).join(' · ')} value={formatINR(d.amount)} badge={d.overdue ? 'Overdue' : 'Due'} badgeTone={d.overdue ? 'danger' : 'warning'} />)}</ul>
            ) : <Empty>Nothing pending.</Empty>}
          </Panel>
        ) : null}
        <div className="grid grid-cols-1 content-start gap-4 lg:col-span-2 xl:col-span-4">
          <Alerts data={data} rentTo={rentTo} salaries={salariesDue.data} className="max-sm:hidden" />
          {/* The + button holds these on a phone. */}
          <QuickActions items={actions} className="max-sm:hidden" />
        </div>
      </div>

      {data.properties.length > 1 || owner ? (
        <Panel title="Property summary" to="/properties">
          {data.properties.length ? (
            <>
            {/* On a phone each property is a short block instead of a wide table. */}
            <ul className="sm:hidden">
              {data.properties.map((p) => (
                <Line key={p._id} to={`/properties/${p._id}`} title={p.name}
                  sub={[p.beds != null ? `${Math.round(p.occupancy)}% full (${p.occupied}/${p.beds})` : p.city, p.collection != null ? `collected ${formatINR(p.collection)}` : null].filter(Boolean).join(' · ')}
                  value={p.dues != null ? formatINR(p.dues) : undefined} valueClass="text-danger" badge={p.dues ? 'Rent due' : undefined} badgeTone="danger" />
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-ink-600">
                    <th className="py-2 pr-3 font-semibold">Property</th>
                    {beds ? <th className="py-2 pr-3 font-semibold">Occupancy</th> : null}
                    {collection ? <th className="py-2 pr-3 text-right font-semibold">Collection ({name})</th> : null}
                    {dues ? <th className="py-2 text-right font-semibold">Rent dues</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.properties.map((p) => (
                    <tr key={p._id} className="border-b border-line">
                      <td className="py-2.5 pr-3"><Link to={`/properties/${p._id}`} className="block min-w-[130px] font-semibold text-ink-950 hover:text-brand">{p.name}</Link><span className="text-xs text-ink-600">{p.city}</span></td>
                      {beds ? <td className="py-2.5 pr-3">{p.beds != null ? <div className="w-24"><span className="tabular text-sm font-semibold">{Math.round(p.occupancy)}%</span> <span className="text-xs text-ink-500">{p.occupied}/{p.beds}</span><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><div className="h-full rounded-full bg-success" style={{ width: `${p.occupancy}%` }} /></div></div> : '—'}</td> : null}
                      {collection ? <td className="tabular py-2.5 pr-3 text-right">{p.collection != null ? formatINR(p.collection) : '—'}</td> : null}
                      {dues ? <td className="tabular py-2.5 text-right font-semibold text-danger">{p.dues != null ? formatINR(p.dues) : '—'}</td> : null}
                    </tr>
                  ))}
                </tbody>
                {data.properties.length > 1 ? (
                  <tfoot>
                    <tr className="font-bold text-ink-950">
                      <td className="py-2.5 pr-3">All properties</td>
                      {beds ? <td className="tabular py-2.5 pr-3">{totals.beds ? Math.round((totals.occupied / totals.beds) * 100) : 0}%</td> : null}
                      {collection ? <td className="tabular py-2.5 pr-3 text-right">{formatINR(totals.collection)}</td> : null}
                      {dues ? <td className="tabular py-2.5 text-right text-danger">{formatINR(totals.dues)}</td> : null}
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
            </>
          ) : <Empty>Add a property to see it here.</Empty>}
        </Panel>
      ) : null}

      {data.announcement ? (
        <Link to="/announcements">
          <Card className="flex flex-wrap items-center gap-x-4 gap-y-1 border-brand/30 bg-brand-soft p-4">
            <Megaphone size={20} className="text-brand" aria-hidden="true" />
            <span className="text-sm font-bold text-ink-950">Latest announcement</span>
            <span className="min-w-0 flex-1 basis-60 truncate text-sm text-ink-700">{data.announcement.title}: {data.announcement.message}</span>
            <span className="text-xs font-semibold text-brand">View all →</span>
          </Card>
        </Link>
      ) : null}
    </div>
  )
}
