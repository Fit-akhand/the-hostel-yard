import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { Badge, Card } from '../ui'
import { cx, initials } from '../../utils/format'

// The building blocks of the home screens. Everything stacks to one or two columns on a phone.

export const TONES = {
  red: 'bg-red-500/10 text-red-600 dark:text-red-400',
  green: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  blue: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  orange: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
  purple: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  teal: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
}
const VALUE_TONES = { red: 'text-brand', green: 'text-success', blue: 'text-info', orange: 'text-ink-950', purple: 'text-ink-950', teal: 'text-ink-950' }

export function IconCircle({ icon: Icon, tone = 'red', className }) {
  return (
    <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-full sm:h-12 sm:w-12', TONES[tone], className)}>
      <Icon size={22} strokeWidth={1.9} aria-hidden="true" />
    </span>
  )
}

export const greeting = (hour = new Date().getHours()) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening')

export function Greeting({ name, subtitle, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
      <div className="min-w-0">
        <h1 className="font-display text-xl font-bold text-ink-950 sm:text-[26px]">{greeting()}, {name}! <span aria-hidden="true">👋</span></h1>
        <p className="mt-0.5 text-sm text-ink-600 sm:mt-1">{subtitle}</p>
      </div>
      {children}
    </div>
  )
}

// How a figure moved against the same days of the month before. `upIsGood` colours it: more spending is not good news.
export function Delta({ now, before, label, upIsGood = true, money }) {
  if (before == null) return null
  if (!before) return <span className="text-ink-500">Nothing {label} to compare</span>
  const change = ((now - before) / Math.abs(before)) * 100
  const up = change >= 0
  const good = up === upIsGood
  const Arrow = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className="text-ink-600">
      <span className={cx('inline-flex items-center font-semibold', change === 0 ? 'text-ink-600' : good ? 'text-success' : 'text-danger')}>
        <Arrow size={13} aria-hidden="true" />{Math.abs(change).toFixed(Math.abs(change) >= 100 ? 0 : 1)}%
      </span>{' '}
      <span className="sr-only">{up ? 'higher' : 'lower'} </span>vs {label}{money ? ` (${money(before)})` : ''}
    </span>
  )
}

export function Stat({ icon, tone = 'red', label, value, hint, to, colorValue = false, footer }) {
  const body = (
    <Card className={cx('@container flex h-full flex-col gap-2.5 p-3 sm:gap-3 sm:p-4', to && 'transition hover:-translate-y-0.5 hover:shadow-lg')}>
      {/* The icon sits beside the text only when the card is wide enough for both, whatever the screen. */}
      <div className="flex flex-col gap-2.5 @[11.5rem]:flex-row @[11.5rem]:items-center @[11.5rem]:gap-3.5">
        <IconCircle icon={icon} tone={tone} className="!h-9 !w-9 @[11.5rem]:!h-12 @[11.5rem]:!w-12" />
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-ink-700">{label}</p>
          <p className={cx('tabular break-words font-bold leading-tight', String(value).length > 10 ? 'text-base sm:text-xl' : 'text-xl sm:text-2xl', colorValue ? VALUE_TONES[tone] : 'text-ink-950')}>{value}</p>
          {hint ? <p className="mt-0.5 text-xs leading-snug text-ink-600">{hint}</p> : null}
        </div>
      </div>
      {footer ? <p className={cx('mt-auto rounded-lg px-2 py-1.5 text-center text-xs font-semibold', TONES[tone])}>{footer}</p> : null}
    </Card>
  )
  return to ? <Link to={to} className="block rounded-[var(--thy-radius)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30">{body}</Link> : body
}

export function Panel({ title, to, linkLabel = 'View all', action, className, children }) {
  return (
    <Card className={cx('flex min-w-0 flex-col p-4 sm:p-5', className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-ink-950">{title}</h2>
        {action || (to ? <Link to={to} className="-my-2 inline-flex min-h-10 shrink-0 items-center gap-1 text-[13px] font-semibold text-brand hover:underline sm:my-0 sm:min-h-0 sm:py-1 sm:text-xs">{linkLabel} <ArrowRight size={13} aria-hidden="true" /></Link> : null)}
      </div>
      {children}
    </Card>
  )
}

export const Empty = ({ children }) => <p className="rounded-xl bg-ink-50 px-4 py-6 text-center text-sm text-ink-600">{children}</p>

// A line in a list: who or what on the left, the figure on the right.
export function Line({ to, avatar, icon, tone = 'red', title, sub, value, valueClass, badge, badgeTone }) {
  const body = (
    <>
      {icon ? <IconCircle icon={icon} tone={tone} className="!h-9 !w-9 [&>svg]:h-[18px] [&>svg]:w-[18px]" /> : null}
      {avatar ? <span aria-hidden="true" className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold', TONES[tone])}>{initials(avatar)}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-ink-950">{title}</span>
        {sub ? <span className="block truncate text-xs text-ink-600">{sub}</span> : null}
      </span>
      {value != null || badge ? (
        <span className="flex shrink-0 flex-col items-end gap-1">
          {value != null ? <span className={cx('tabular text-sm font-bold', valueClass || 'text-ink-950')}>{value}</span> : null}
          {badge ? <Badge tone={badgeTone}>{badge}</Badge> : null}
        </span>
      ) : null}
    </>
  )
  const shape = 'flex items-center gap-3 border-b border-line py-2.5 last:border-0'
  return <li>{to ? <Link to={to} className={cx(shape, 'rounded-lg transition hover:bg-ink-50')}>{body}</Link> : <div className={shape}>{body}</div>}</li>
}

// Big buttons for the things done every day. `items`: { label, icon, tone, to | href }.
export function QuickActions({ items, className }) {
  if (!items.length) return null
  return (
    <Panel title="Quick actions" className={className}>
      <ul className="grid auto-rows-fr grid-cols-3 gap-2.5">
        {items.map(({ label, icon, tone, to, href, onClick }) => {
          const body = (
            <>
              <IconCircle icon={icon} tone={tone} className="!h-10 !w-10" />
              <span className="flex min-h-8 items-center text-xs font-semibold leading-4 text-ink-950">{label}</span>
            </>
          )
          const shape = 'flex h-full min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-xl border border-line p-2 text-center transition hover:-translate-y-0.5 hover:border-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30'
          if (onClick) return <li key={label}><button type="button" onClick={onClick} className={`${shape} w-full`}>{body}</button></li>
          return <li key={label}>{href ? <a href={href} className={shape}>{body}</a> : <Link to={to} className={shape}>{body}</Link>}</li>
        })}
      </ul>
    </Panel>
  )
}
