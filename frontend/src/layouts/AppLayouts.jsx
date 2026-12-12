import { LoginVisual } from '../components/auth/LoginVisual'
import { DemoBanner } from '../components/ui/DemoBanner'
import { MaintenanceBanner } from '../components/ui/MaintenanceBanner'
import { GlobalSearch } from '../components/ui/GlobalSearch'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { useScrollLock } from '../hooks/useScrollLock'
import { useThemeStore } from '../store/themeStore'
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'

import {
  BarChart3,
  Bell,
  BedDouble,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  CreditCard,
  FileText,
  Globe,
  Headphones,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareWarning,
  PhoneCall,
  Plus,
  Receipt,
  Search,
  Settings2,
  UserCheck,
  UserCog,
  UserRound,
  Users,
  UtensilsCrossed,
  WalletCards,
  X,
} from 'lucide-react'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { useAuthStore } from '../store/authStore'
import { usePropertyStore } from '../store/propertyStore'
import { NAV_GROUPS, TENANT_NAV } from '../config/navigation'
import { canAccessNavItem } from '../config/authz'
import { PERMISSIONS, ROLES } from '../config/permissions'
import { Modal } from '../components/modals/Modal'
import {
  notificationApi,
  propertyApi,
  dashboardApi,
  residentApi,
} from '../services/apis'
import { initials, nameOf } from '../utils/format'
import { useMyPicture } from '../components/people/ProfilePicture'
import { PrivateImage } from '../components/docs/PrivateFile'
import { asArray, asNumber } from '../utils/collections'
import { Button } from '../components/ui'
import { ErrorBoundary } from '../app/ErrorBoundary'
import { PageLoading } from '../app/PageLoading'
import { todayIndia } from '../utils/dates'

/* =========================================================
   BRAND
========================================================= */

function FullLogo({ className }) {
  const theme = useThemeStore((s) => s.theme)
  return (
    <img
      src={theme === 'dark' ? '/logo-full-light.webp' : '/logo-full.webp'}
      alt="The Hostel Yard"
      className={className}
    />
  )
}

function Brand({ compact = false, dark = false }) {
  return (
    <Link
      to="/"
      className={[
        'group flex items-center',
        compact ? 'justify-center' : 'gap-3',
      ].join(' ')}
      aria-label="The Hostel Yard"
    >
      <div
        className={[
          'flex h-10 w-10 shrink-0 items-center justify-center',
          'overflow-hidden rounded-xl',
          'bg-card ring-1 ring-black/[0.06]',
          'shadow-[0_2px_10px_rgba(0,0,0,.06)]',
          'transition-transform duration-200',
          'group-hover:scale-[1.03]',
        ].join(' ')}
      >
        <img
          src="/logo-mark.webp"
          alt="The Hostel Yard"
          className="h-full w-full object-contain p-1.5"
        />
      </div>

      {!compact ? (
        <div className="min-w-0">
          <span
            className={[
              'block truncate text-[15px] font-extrabold',
              'uppercase tracking-[0.025em]',
              dark ? 'text-white' : 'text-ink-950',
            ].join(' ')}
          >
            The Hostel Yard
          </span>

          <span
            className={[
              'mt-0.5 block text-[10px] font-medium',
              'uppercase tracking-[0.18em]',
              dark ? 'text-white/40' : 'text-ink-400',
            ].join(' ')}
          >
            Property operations
          </span>
        </div>
      ) : null}
    </Link>
  )
}

/* =========================================================
   NAVIGATION
========================================================= */

function navClass(active) {
  return [
    'group relative flex items-center gap-3',
    'rounded-xl px-3 py-2',
    'text-[13px] font-semibold',
    'transition-all duration-150 ease-out active:scale-[0.98]',
    active
      ? 'bg-gradient-to-r from-brand-soft via-brand-soft/65 to-transparent text-brand'
      : [
          'text-ink-600',
          'hover:bg-ink-50',
          'hover:text-ink-950',
        ].join(' '),
  ].join(' ')
}

function NavIcon({ item }) {
  const label = String(item.label || '').toLowerCase()

  const props = {
    size: 17,
    strokeWidth: 1.9,
    'aria-hidden': true,
  }

  if (label.includes('dashboard')) return <LayoutDashboard {...props} />
  if (label.includes('guest')) return <UserCheck {...props} />
  if (label.includes('public')) return <Globe {...props} />
  if (label.includes('enquir')) return <PhoneCall {...props} />
  if (label.includes('food')) return <UtensilsCrossed {...props} />

  if (
    label === 'properties' ||
    label.includes('property')
  ) {
    return <Building2 {...props} />
  }

  if (label.includes('rooms')) return <BedDouble {...props} />
  if (label.includes('beds')) return <BedDouble {...props} />
  if (label.includes('tenant')) return <Users {...props} />
  if (label.includes('manager')) return <UserCog {...props} />
  if (label.includes('staff')) return <Users {...props} />
  if (label.includes('allocation')) return <ClipboardList {...props} />
  if (label.includes('booking')) return <CalendarDays {...props} />
  if (label.includes('rent')) return <CircleDollarSign {...props} />
  if (label.includes('payment')) return <CreditCard {...props} />
  if (label.includes('expense')) return <Receipt {...props} />
  if (label.includes('complaint')) {
    return <MessageSquareWarning {...props} />
  }
  if (label.includes('announcement')) return <Megaphone {...props} />
  if (label.includes('notification')) return <Bell {...props} />
  if (label.includes('document')) return <FileText {...props} />
  if (label.includes('agreement')) return <FileText {...props} />
  if (label.includes('report')) return <BarChart3 {...props} />
  if (label.includes('food')) return <UtensilsCrossed {...props} />
  if (label.includes('setting')) return <Settings2 {...props} />
  if (label.includes('profile')) return <UserRound {...props} />
  if (label.includes('finance')) return <WalletCards {...props} />

  return <ClipboardList {...props} />
}

/* =========================================================
   NOTIFICATIONS
========================================================= */

function NotificationButton({ to, count }) {
  const numericCount = asNumber(count)

  return (
    <Link
      to={to}
      className={[
        'relative flex h-10 w-10 items-center justify-center',
        'rounded-xl border border-line bg-card',
        'text-ink-600',
        'shadow-[0_1px_2px_rgba(0,0,0,.02)]',
        'transition-all duration-150',
        'hover:border-line hover:bg-ink-50 hover:text-ink-950',
      ].join(' ')}
      aria-label="Notifications"
    >
      <Bell size={18} strokeWidth={1.8} />

      {numericCount > 0 ? (
        <span
          className={[
            'absolute -right-1 -top-1',
            'flex min-h-5 min-w-5 items-center justify-center',
            'rounded-full border-2 border-white',
            'bg-brand px-1',
            'text-[10px] font-bold leading-none text-white',
          ].join(' ')}
        >
          {numericCount > 9 ? '9+' : numericCount}
        </span>
      ) : null}
    </Link>
  )
}

/* =========================================================
   USER AVATAR
========================================================= */

function UserAvatar({ user, dark = false }) {
  const own = Boolean(user && !user.isDemo)
  const { url } = useMyPicture(own)
  if (own && url) return <PrivateImage src={url} alt="Your profile photo" className="h-10 w-10 shrink-0 rounded-full border border-line object-cover" />
  return (
    <div
      className={[
        'flex h-10 w-10 shrink-0 items-center justify-center',
        'rounded-full text-xs font-bold',
        dark
          ? 'bg-gray-950 text-white'
          : 'bg-brand-soft text-brand',
      ].join(' ')}
    >
      {initials(user?.name)}
    </div>
  )
}

/* =========================================================
   PROPERTY SELECTOR
========================================================= */

function PropertySelector({
  properties,
  currentPropertyId,
  setCurrentPropertyId,
  loading,
  error,
  onRetry,
}) {
  return (
    <div className="px-4 pb-3">
      <div className="mb-1.5 flex items-center justify-between">
        <label
          htmlFor="current-property"
          className="text-[10px] font-bold uppercase tracking-[0.18em] text-ink-400"
        >
          Workspace
        </label>

        {properties.length > 1 ? (
          <span className="text-[10px] font-medium text-ink-400">
            {properties.length} properties
          </span>
        ) : null}
      </div>

      <div className="relative">
        <Building2
          size={15}
          strokeWidth={1.8}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400"
        />

        <select
          id="current-property"
          value={currentPropertyId}
          onChange={(e) => setCurrentPropertyId(e.target.value)}
          disabled={loading}
          aria-label="Current property"
          className={[
            'h-11 w-full appearance-none',
            'rounded-xl border border-line',
            'bg-ink-50',
            'pl-10 pr-9',
            'text-sm font-semibold text-ink-950',
            'outline-none',
            'transition-all duration-150',
            'hover:border-line hover:bg-card',
            'focus:border-brand',
            'focus:bg-card',
            'focus:ring-4 focus:ring-brand/10',
            'disabled:cursor-not-allowed disabled:opacity-50',
          ].join(' ')}
        >
          <option value="">All properties</option>

          {properties.map((property) => (
            <option
              key={property._id || property.id}
              value={property._id || property.id}
            >
              {property.name}
            </option>
          ))}
        </select>

        <ChevronDown
          size={15}
          strokeWidth={1.8}
          className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-400"
        />
      </div>

      {error ? (
        <p className="mt-2 text-xs leading-5 text-red-600">
          Unable to load properties.{' '}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={onRetry}
          >
            Retry
          </button>
        </p>
      ) : null}
    </div>
  )
}

/* =========================================================
   SIDEBAR
========================================================= */

const FOLDED_KEY = 'thy-nav-open'
const readOpen = () => {
  try {
    return JSON.parse(localStorage.getItem(FOLDED_KEY)) || {}
  } catch {
    return {}
  }
}

function NavGroup({ group, children }) {
  const { pathname } = useLocation()
  const here = group.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  // The first groups start open; the rest open when asked or when you are inside them.
  const [chosen, setChosen] = useState(() => readOpen()[group.id])
  const open = chosen ?? (here || ['overview', 'money', 'front', 'people'].includes(group.id))
  const toggle = () => {
    setChosen(!open)
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify({ ...readOpen(), [group.id]: !open }))
    } catch {
      /* storage unavailable */
    }
  }
  if (group.id === 'overview') return <div className="mb-2 space-y-0.5">{children}</div>

  return (
    <div className="mt-2 border-t border-line/60 pt-2">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-ink-400 transition-colors hover:text-ink-950">
        {group.label}
        <ChevronDown size={14} aria-hidden="true" className={open ? 'rotate-180 transition-transform duration-150' : 'transition-transform duration-150'} />
      </button>
      {open ? <div className="mt-0.5 space-y-0.5">{children}</div> : null}
    </div>
  )
}

// Whom a resident can ring, always within reach.
function SupportCard() {
  const [open, setOpen] = useState(false)
  const home = useQuery({ queryKey: ['resident-home'], queryFn: residentApi.dashboard })
  const contacts = home.data?.contacts?.length ? home.data.contacts : (home.data?.contact ? [home.data.contact] : [])
  if (!contacts.length) return null
  if (contacts.length === 1) {
    const contact = contacts[0]
    return (
      <a href={`tel:${contact.phone}`} className="mx-4 mb-3 flex items-center gap-3 rounded-xl border border-brand/20 bg-brand-soft p-3">
        <Headphones size={26} className="shrink-0 text-brand" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-xs text-ink-600">{contact.name} · {contact.role}</span>
          <span className="block truncate text-sm font-bold text-ink-950">{contact.phone}</span>
        </span>
      </a>
    )
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mx-4 mb-3 flex w-[calc(100%-2rem)] items-center gap-3 rounded-xl border border-brand/20 bg-brand-soft p-3 text-left transition hover:brightness-95">
        <Headphones size={26} className="shrink-0 text-brand" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-xs text-ink-600">Call manager</span>
          <span className="block truncate text-sm font-bold text-ink-950">{contacts.length} managers available</span>
        </span>
      </button>
      {open ? (
        <Modal open title="Call manager" onClose={() => setOpen(false)}>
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
                  <PhoneCall size={18} aria-hidden="true" />
                </span>
              </a>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  )
}

/* =========================================================
   BOTTOM BAR (phones)
========================================================= */

function BottomBar({ items, onMore, onQuick }) {
  const cell = (active) =>
    `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold transition-transform active:scale-95 ${
      active ? 'text-brand' : 'text-ink-600'
    }`
  const renderTab = ({ to, label, Icon }) => (
    <NavLink key={to} to={to} end={to === '/tenant' || to === '/dashboard'} className={({ isActive }) => cell(isActive)}>
      {({ isActive }) => (
        <>
          <span className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${isActive ? 'bg-brand-soft text-brand' : ''}`}>
            <Icon size={19} aria-hidden="true" />
          </span>
          {label}
        </>
      )}
    </NavLink>
  )
  const split = onQuick ? Math.ceil(items.length / 2) : items.length
  return (
    <nav aria-label="Quick menu" className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-1 border-t border-line bg-card/85 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(15,23,42,0.06)] glass-strong lg:hidden">
      {items.slice(0, split).map(renderTab)}
      {onQuick ? (
        <button type="button" onClick={onQuick} aria-label="Quick actions" className="mx-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ef4444] via-[#dc2626] to-[#be123c] text-white shadow-[0_6px_18px_rgba(220,38,38,0.4)] transition-transform active:scale-90">
          <Plus size={22} strokeWidth={2.2} aria-hidden="true" />
        </button>
      ) : null}
      {items.slice(split).map(renderTab)}
      <button type="button" onClick={onMore} className={cell(false)}>
        <span className="flex h-7 w-11 items-center justify-center rounded-full">
          <Menu size={19} aria-hidden="true" />
        </span>
        <span className="text-[11px] font-semibold">Menu</span>
      </button>
    </nav>
  )
}

// The four places used most, among those this person may open.
const STAFF_TABS = [
  { to: '/dashboard', label: 'Home', Icon: LayoutDashboard },
  { to: '/bookings', label: 'Bookings', Icon: CalendarDays },
  { to: '/tenants', label: 'Tenants', Icon: Users },
  { to: '/rooms', label: 'Rooms', Icon: BedDouble },
  { to: '/payments', label: 'Payments', Icon: CreditCard },
  { to: '/complaints', label: 'Issues', Icon: MessageSquareWarning },
]
const TENANT_TABS = [
  { to: '/tenant', label: 'Home', Icon: LayoutDashboard },
  { to: '/tenant/payments', label: 'Pay', Icon: CreditCard },
  { to: '/tenant/food', label: 'Food', Icon: UtensilsCrossed },
  { to: '/tenant/complaints', label: 'Help', Icon: MessageSquareWarning },
]

function Sidebar({
  user,
  groups,
  properties,
  currentPropertyId,
  setCurrentPropertyId,
  propertiesLoading,
  propertiesError,
  onRetryProperties,
  logout,
  navigate,
  onNavigate,
  tenant = false,
  counts = {},
}) {
  return (
    <div className="flex h-full flex-col bg-card">
      {/* Brand */}
      <div className="flex h-[72px] shrink-0 items-center border-b border-line px-5">
        <Link to="/" aria-label="The Hostel Yard home"><FullLogo className="h-11 w-auto" /></Link>
      </div>

      {!tenant ? (
        <div className="border-b border-line pt-3">
          <PropertySelector
            properties={properties}
            currentPropertyId={currentPropertyId}
            setCurrentPropertyId={setCurrentPropertyId}
            loading={propertiesLoading}
            error={propertiesError}
            onRetry={onRetryProperties}
          />
        </div>
      ) : null}

      {/* Navigation */}
      <nav
        className="flex-1 overflow-y-auto overscroll-contain px-3 py-4"
        aria-label={tenant ? 'Resident navigation' : 'Main navigation'}
      >
        {!tenant ? (
          groups.map((group) => (
            <NavGroup key={group.id} group={group}>
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      navClass(isActive)
                    }
                    onClick={onNavigate}
                  >
                    {({ isActive }) => (
                      <>
                        <NavIcon item={item} />

                        <span className="min-w-0 flex-1 truncate">
                          {item.label}
                        </span>

                        {counts[item.to] ? <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-white" aria-label={`${counts[item.to]} waiting`}>{counts[item.to]}</span> : null}

                        {isActive ? (
                          <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-brand" aria-hidden="true" />
                        ) : null}
                      </>
                    )}
                  </NavLink>
                ))}
            </NavGroup>
          ))
        ) : (
          <>
            <div className="space-y-1">
              {TENANT_NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/tenant'}
                  className={({ isActive }) =>
                    navClass(isActive)
                  }
                  onClick={onNavigate}
                >
                  {({ isActive }) => (
                    <>
                      <NavIcon item={item} />

                      <span className="min-w-0 flex-1 truncate">
                        {item.label}
                      </span>

                      {isActive ? (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-brand" aria-hidden="true" />
                      ) : null}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </>
        )}
      </nav>

      {tenant ? <SupportCard onNavigate={onNavigate} /> : null}

      {/* User / Sign out */}
      <div className="border-t border-line p-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-ink-50/80 p-2">
          <Link to={tenant ? '/tenant/profile' : '/profile'} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-0.5 transition hover:opacity-85">
            <UserAvatar user={user} dark />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink-950">
                {user?.name}
              </p>
              <p className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-400">
                {user?.role?.replaceAll('_', ' ')}
              </p>
            </div>
          </Link>

          <button
            type="button"
            title="Sign out"
            aria-label="Sign out"
            onClick={async () => {
              await logout()
              navigate('/login')
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-500 transition hover:bg-card hover:text-danger active:scale-95"
          >
            <LogOut size={16} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </div>
  )
}

/* =========================================================
   DASHBOARD LAYOUT
========================================================= */

export function DashboardLayout() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  const navigate = useNavigate()
  const location = useLocation()

  const [open, setOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  useScrollLock(open || quickOpen)

  const currentPropertyId = usePropertyStore(
    (s) => s.currentPropertyId
  )

  const setCurrentPropertyId = usePropertyStore(
    (s) => s.setCurrentPropertyId
  )

  const canListProperties = [
    ROLES.BUSINESS_OWNER,
    ROLES.LANDLORD,
    ROLES.PROPERTY_MANAGER,
  ].includes(user?.role)

  const propertiesQuery = useQuery({
    queryKey: ['properties'],
    queryFn: propertyApi.list,
    enabled: canListProperties,
  })

  const dashboardPropsQuery = useQuery({
    queryKey: ['dashboard', 'overview', ''],
    queryFn: () => dashboardApi.overview({}),
    enabled: user?.role === ROLES.STAFF,
  })

  const properties = useMemo(() => {
    if (canListProperties) {
      return asArray(propertiesQuery.data, 'properties')
    }

    return asArray(
      dashboardPropsQuery.data?.properties?.items
    )
  }, [
    canListProperties,
    propertiesQuery.data,
    dashboardPropsQuery.data,
  ])

  useEffect(() => {
    if (!properties.length) return

    const exists = properties.some(
      (property) =>
        (property._id || property.id) === currentPropertyId
    )

    if (!exists) {
      setCurrentPropertyId('')
    }
  }, [
    properties,
    currentPropertyId,
    setCurrentPropertyId,
  ])

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: notificationApi.unreadCount,
    refetchInterval: 60000,
  })

  // Small numbers beside menu items where something is waiting.
  const waitingQuery = useQuery({
    queryKey: ['dashboard', 'home', currentPropertyId, todayIndia().slice(0, 7)],
    queryFn: () => dashboardApi.home({ month: todayIndia().slice(0, 7), ...(currentPropertyId ? { propertyId: currentPropertyId } : {}) }),
    staleTime: 60000,
    retry: false,
  })
  const waiting = waitingQuery.data
  const counts = {
    '/payments': waiting?.collection?.waiting.count,
    '/complaints': waiting?.complaints?.open,
    '/enquiries': waiting?.bookings?.newEnquiries,
    '/bookings': waiting?.bookings?.open,
    '/agreements-ending': waiting?.agreements ? waiting.agreements.ended + waiting.agreements.thisMonth : 0,
  }

  const groups = NAV_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        canAccessNavItem(user, item)
      ),
    }))
    .filter((group) => group.items.length)

  const crumbs = location.pathname
    .split('/')
    .filter(Boolean)
    .map((part, index, array) => ({
      label: part.replaceAll('-', ' '),
      to: '/' + array.slice(0, index + 1).join('/'),
    }))

  const selectedProperty = properties.find(
    (property) =>
      (property._id || property.id) === currentPropertyId
  )

  return (
    <div className="min-h-screen bg-transparent">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-card glass-strong lg:block">
        <Sidebar
          counts={counts}
          user={user}
          groups={groups}
          properties={properties}
          currentPropertyId={currentPropertyId}
          setCurrentPropertyId={setCurrentPropertyId}
          propertiesLoading={
            canListProperties
              ? propertiesQuery.isLoading
              : dashboardPropsQuery.isLoading
          }
          propertiesError={
            canListProperties
              ? propertiesQuery.isError
              : false
          }
          onRetryProperties={() =>
            propertiesQuery.refetch()
          }
          logout={logout}
          navigate={navigate}
        />
      </aside>

      {/* Mobile sidebar */}
      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 animate-fade-in touch-none bg-gray-950/45 backdrop-blur-[3px]"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />

          <div className="safe-top animate-drawer-in relative h-full w-[285px] overscroll-contain border-r border-line bg-card shadow-2xl">
            <Sidebar
              counts={counts}
              user={user}
              groups={groups}
              properties={properties}
              currentPropertyId={currentPropertyId}
              setCurrentPropertyId={setCurrentPropertyId}
              propertiesLoading={
                canListProperties
                  ? propertiesQuery.isLoading
                  : dashboardPropsQuery.isLoading
              }
              propertiesError={
                canListProperties
                  ? propertiesQuery.isError
                  : false
              }
              onRetryProperties={() =>
                propertiesQuery.refetch()
              }
              logout={logout}
              navigate={navigate}
              onNavigate={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <DemoBanner />
        <MaintenanceBanner />
        {/* Header */}
        <header className="safe-top sticky top-0 z-20 border-b border-line bg-card/85 glass-strong">
          <div className="flex h-14 items-center gap-2.5 px-3.5 sm:h-[72px] sm:gap-3 sm:px-6 lg:px-8">
            <button
              type="button"
              className={[
                'flex h-10 w-10 shrink-0 items-center justify-center',
                'rounded-xl border border-line',
                'bg-card text-ink-600',
                'transition hover:bg-ink-50 hover:text-ink-950',
                'lg:hidden',
              ].join(' ')}
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={20} strokeWidth={1.8} />
            </button>

            {/* Logo on mobile/tablet (same as tenant view) */}
            <Link to="/dashboard" className="shrink-0 lg:hidden" aria-label="The Hostel Yard home">
              <FullLogo className="h-7 w-auto sm:h-9" />
            </Link>

            {/* Search */}
            <GlobalSearch />

            <div className="ml-auto flex items-center gap-3">
              <ThemeToggle />
              <NotificationButton
                to="/notifications"
                count={unreadQuery.data}
              />

              <div className="hidden h-8 w-px bg-line sm:block" />

              <Link
                to="/profile"
                className="hidden items-center gap-3 rounded-xl px-2 py-1.5 transition hover:bg-ink-50 sm:flex"
              >
                <UserAvatar user={user} />

                <div className="max-w-[190px] text-left">
                  <p className="truncate text-sm font-semibold text-ink-950">
                    {user?.name}
                  </p>

                  <p className="truncate text-xs text-ink-500">
                    {selectedProperty ? nameOf(selectedProperty) : String(user?.role || '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
                  </p>
                </div>
              </Link>
            </div>
          </div>
        </header>

        {/* Main content */}
        <main className="px-4 pb-24 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8">
          <nav
            className={`mb-4 hidden items-center gap-2 overflow-x-auto whitespace-nowrap text-xs ${location.pathname === '/dashboard' ? '' : 'sm:flex'}`}
            aria-label="Breadcrumb"
          >
            <Link
              to="/dashboard"
              className="font-medium text-ink-400 transition hover:text-ink-800"
            >
              Home
            </Link>

            {crumbs.map((crumb, index) => (
              <span
                key={crumb.to}
                className="flex items-center gap-2"
              >
                <span className="text-gray-300">/</span>

                <Link
                  to={crumb.to}
                  className={[
                    'capitalize transition',
                    index === crumbs.length - 1
                      ? 'font-semibold text-ink-800'
                      : 'text-ink-400 hover:text-ink-800',
                  ].join(' ')}
                >
                  {crumb.label}
                </Link>
              </span>
            ))}
          </nav>

          <ErrorBoundary>
            <Suspense fallback={<PageLoading />}>
              <div key={location.pathname.split('/')[1] || 'home'} className="animate-page-in">
                <Outlet />
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <BottomBar
        items={STAFF_TABS.filter((tab) => groups.some((g) => g.items.some((item) => item.to === tab.to))).slice(0, 3)}
        onQuick={() => setQuickOpen(true)}
        onMore={() => setOpen(true)}
      />

      {quickOpen ? (
        <Modal open title="Quick actions" onClose={() => setQuickOpen(false)}>
          <div className="grid grid-cols-2 gap-3">
            {canAccessNavItem(user, { to: '/expenses/new', permission: PERMISSIONS.ADD_EXPENSES }) ? (
              <Link to="/expenses/new" onClick={() => setQuickOpen(false)} className="flex flex-col gap-2 rounded-2xl border border-line bg-card p-4 transition active:scale-95 hover:border-brand/40">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><Receipt size={20} /></span>
                <span className="text-sm font-semibold text-ink-950">Add expense</span>
              </Link>
            ) : null}
            {canAccessNavItem(user, { to: '/rent', permission: PERMISSIONS.VIEW_DUES }) ? (
              <Link to="/rent" onClick={() => setQuickOpen(false)} className="flex flex-col gap-2 rounded-2xl border border-line bg-card p-4 transition active:scale-95 hover:border-brand/40">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><CircleDollarSign size={20} /></span>
                <span className="text-sm font-semibold text-ink-950">Rent &amp; dues</span>
              </Link>
            ) : null}
            {canAccessNavItem(user, { to: '/bookings/new', permission: PERMISSIONS.MANAGE_BOOKINGS }) ? (
              <Link to="/bookings/new" onClick={() => setQuickOpen(false)} className="flex flex-col gap-2 rounded-2xl border border-line bg-card p-4 transition active:scale-95 hover:border-brand/40">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><CalendarDays size={20} /></span>
                <span className="text-sm font-semibold text-ink-950">New booking</span>
              </Link>
            ) : null}
            {canAccessNavItem(user, { to: '/rooms', permission: PERMISSIONS.VIEW_ROOMS }) ? (
              <Link to="/rooms" onClick={() => setQuickOpen(false)} className="flex flex-col gap-2 rounded-2xl border border-line bg-card p-4 transition active:scale-95 hover:border-brand/40">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><BedDouble size={20} /></span>
                <span className="text-sm font-semibold text-ink-950">Room map</span>
              </Link>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

/* =========================================================
   TENANT LAYOUT
========================================================= */

export function TenantLayout() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  const location = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  useScrollLock(open || quickOpen)

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: notificationApi.unreadCount,
    refetchInterval: 60000,
  })

  return (
    <div className="min-h-screen bg-transparent">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-card glass-strong lg:block">
        <Sidebar
          user={user}
          groups={[]}
          properties={[]}
          currentPropertyId=""
          setCurrentPropertyId={() => {}}
          propertiesLoading={false}
          propertiesError={false}
          onRetryProperties={() => {}}
          logout={logout}
          navigate={navigate}
          tenant
        />
      </aside>

      {/* Mobile sidebar */}
      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 animate-fade-in touch-none bg-gray-950/45 backdrop-blur-[3px]"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />

          <div className="safe-top animate-drawer-in relative h-full w-[285px] overscroll-contain border-r border-line bg-card shadow-2xl">
            <Sidebar
              user={user}
              groups={[]}
              properties={[]}
              currentPropertyId=""
              setCurrentPropertyId={() => {}}
              propertiesLoading={false}
              propertiesError={false}
              onRetryProperties={() => {}}
              logout={logout}
              navigate={navigate}
              tenant
              onNavigate={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <DemoBanner />
        <MaintenanceBanner />
        {/* Header */}
        <header className="safe-top sticky top-0 z-20 border-b border-line bg-card/85 glass-strong">
          <div className="flex h-14 items-center gap-2.5 px-3.5 sm:h-[72px] sm:gap-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                className={[
                  'flex h-10 w-10 items-center justify-center',
                  'rounded-xl border border-line',
                  'bg-card text-ink-600',
                  'transition hover:bg-ink-50 hover:text-ink-950',
                  'lg:hidden',
                ].join(' ')}
                onClick={() => setOpen(!open)}
                aria-label={
                  open ? 'Close menu' : 'Open menu'
                }
              >
                {open ? (
                  <X size={20} strokeWidth={1.8} />
                ) : (
                  <Menu size={20} strokeWidth={1.8} />
                )}
              </button>

              <Link to="/tenant" className="lg:hidden" aria-label="The Hostel Yard home"><FullLogo className="h-8 w-auto sm:h-10" /></Link>
            </div>

            <div className="ml-auto flex items-center gap-3">
              <ThemeToggle />
              <NotificationButton to="/tenant/notifications" count={unreadQuery.data} />
              <div className="hidden h-8 w-px bg-line sm:block" />
              <Link to="/tenant/profile" className="hidden items-center gap-3 rounded-xl px-2 py-1.5 transition hover:bg-ink-50 sm:flex">
                <UserAvatar user={user} />
                <div className="max-w-[190px] text-left">
                  <p className="truncate text-sm font-semibold text-ink-950">{user?.name}</p>
                  <p className="text-xs text-ink-500">Resident</p>
                </div>
              </Link>
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="px-4 pb-24 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8">
          <ErrorBoundary>
            <Suspense fallback={<PageLoading />}>
              <div key={location.pathname.split('/')[1] || 'home'} className="animate-page-in">
                <Outlet />
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <BottomBar items={TENANT_TABS} onMore={() => setOpen(true)} />
    </div>
  )
}

/* =========================================================
   AUTH LAYOUT
========================================================= */

export function AuthLayout() {
  return (
    <div className="safe-top min-h-screen bg-transparent lg:grid lg:grid-cols-2">
      {/* Premium brand panel */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-rose-100 via-indigo-100 to-teal-100 dark:from-[#2a1230] dark:via-[#141c45] dark:to-[#0c3340] lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        {/* Decorative grid */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.05]"
          aria-hidden="true"
          style={{
            backgroundImage:
              'linear-gradient(var(--color-ink-950) 1px, transparent 1px), linear-gradient(90deg, var(--color-ink-950) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        <div
          className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full border border-ink-950/10"
          aria-hidden="true"
        />

        <div
          className="pointer-events-none absolute -bottom-48 -left-40 h-[600px] w-[600px] rounded-full border border-brand/10"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <Brand />
        </div>

        <div className="relative z-10 max-w-xl pt-8">
          <div className="mb-7 flex items-center gap-3">
            <span className="h-1 w-10 rounded-full bg-brand" />

            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-600">
              Property management platform
            </span>
          </div>

          <h1 className="text-5xl font-extrabold leading-[1.02] tracking-[-0.045em] text-ink-950 xl:text-6xl">
            Run your hostel.
            <br />
            <span className="text-brand">
              Smarter.
            </span>
          </h1>

          <p className="mt-7 max-w-lg text-base leading-7 text-ink-700">
            Occupancy, rent, tenants, payments and daily
            property operations — connected in one modern
            workspace.
          </p>

          <LoginVisual />
        </div>

        <div className="relative z-10">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-500">
            THE HOSTEL YARD
          </p>

          <p className="mt-1 text-xs text-ink-400">
            Professional hostel & property management
          </p>
        </div>
      </section>

      {/* Auth content */}
      <section className="flex min-h-[100dvh] items-center justify-center px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 sm:px-8 sm:py-10 lg:px-12">
        <div className="relative w-full max-w-[430px]">
          <ThemeToggle className="absolute right-0 top-0 z-10 lg:-top-10" />
          {/* Mobile brand */}
          <div className="mb-8 text-center lg:hidden">
            <FullLogo className="mx-auto h-12 w-auto sm:h-16" />
            <div className="mx-auto mt-4 h-1 w-10 rounded-full bg-brand" />
            <p className="mt-3 text-xs font-medium uppercase tracking-[0.16em] text-ink-600">
              Property operations
            </p>
          </div>

          <main>
            <Outlet />
          </main>
        </div>
      </section>
    </div>
  )
}