import { ChevronDown, Search, X } from 'lucide-react'
import { cx } from '../../utils/format'
import { DateInput, DateTimeInput } from './DateInput'

const focusRing =
  'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/10'

const transition =
  'transition-[background-color,border-color,box-shadow,color,transform,opacity] duration-200 ease-out'

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  disabled,
  type = 'button',
  ...props
}) {
  const variants = {
    primary: [
      'bg-gradient-to-r from-[#dc2626] via-[#e11d48] to-[#b91c1c] text-white',
      'shadow-[0_2px_6px_rgba(220,38,38,.22),0_6px_18px_rgba(225,29,72,.18)]',
      'hover:brightness-105',
      'hover:shadow-[0_4px_14px_rgba(220,38,38,.28),0_10px_24px_rgba(225,29,72,.22)]',
      'active:translate-y-px active:scale-[0.97]',
    ].join(' '),

    secondary: [
      'border border-line bg-card text-ink-950',
      'shadow-[0_1px_2px_rgba(18,26,47,.035)]',
      'hover:border-ink-200 hover:bg-card',
      'hover:shadow-[0_4px_12px_rgba(18,26,47,.06)]',
      'active:translate-y-px active:scale-[0.98]',
    ].join(' '),

    ghost: [
      'bg-transparent text-ink-700',
      'hover:bg-ink-50 hover:text-ink-950',
      'active:bg-ink-100',
    ].join(' '),

    danger: [
      'bg-danger text-white',
      'shadow-[0_1px_2px_rgba(18,26,47,.08)]',
      'hover:brightness-[.96]',
      'hover:shadow-[0_4px_12px_rgba(180,35,24,.16)]',
      'active:translate-y-px active:scale-[0.98]',
    ].join(' '),

    gold: [
      'bg-gold-soft text-navy-950',
      'shadow-[0_1px_2px_rgba(18,26,47,.06)]',
      'hover:brightness-[.97]',
      'hover:shadow-[0_4px_12px_rgba(18,26,47,.08)]',
      'active:translate-y-px active:scale-[0.98]',
    ].join(' '),
  }

  const sizes = {
    sm: 'h-10 sm:h-9 rounded-xl sm:rounded-[9px] px-3.5 sm:px-3 text-[13px]',
    md: 'h-11 sm:h-10 rounded-xl sm:rounded-[10px] px-4 text-sm',
    lg: 'h-12 sm:h-11 rounded-xl px-5 text-[15px]',
  }

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2',
        'whitespace-nowrap font-medium tracking-[-0.01em]',
        transition,
        focusRing,
        'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant] || variants.primary,
        sizes[size] || sizes.md,
        className
      )}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : null}

      {children}
    </button>
  )
}

const controlBase = [
  'border border-line bg-card text-ink-950',
  'shadow-[0_1px_2px_rgba(18,26,47,.025)]',
  transition,
  'hover:border-ink-200',
  'focus:border-brand focus:bg-card',
  'focus:outline-none focus:ring-4 focus:ring-brand/10',
  'disabled:cursor-not-allowed disabled:bg-ink-50 disabled:text-ink-400',
].join(' ')

export function Input({ className, ...props }) {
  const look = cx(
    'h-12 sm:h-11 w-full rounded-xl px-3.5 text-[15px]',
    'placeholder:text-ink-400',
    controlBase
  )

  // Date boxes are our own, so they read day/month/year on every device.
  if (props.type === 'date') return <DateInput {...props} className={className} inputClassName={look} />
  if (props.type === 'datetime-local') return <DateTimeInput {...props} className={className} inputClassName={look} />

  if (props.type === 'search') {
    const hasValue = Boolean(props.value)
    return (
      <div className={cx('relative w-full', className)}>
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 z-[1] -translate-y-1/2 text-ink-400" />
        <input
          {...props}
          className={cx(look, 'pl-10', hasValue && props.onChange ? 'pr-10' : '')}
        />
        {hasValue && props.onChange ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => props.onChange({ target: { value: '', name: props.name } })}
            className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-ink-950"
          >
            <X size={15} />
          </button>
        ) : null}
      </div>
    )
  }

  const extra = props.type === 'number' && !props.inputMode ? { inputMode: 'decimal' } : {}
  return <input {...extra} className={cx(look, className)} {...props} />
}

export function Textarea({ className, ...props }) {
  return (
    <textarea
      className={cx(
        'min-h-28 w-full resize-y rounded-xl px-3.5 py-3',
        'text-[15px] leading-6 placeholder:text-ink-400',
        controlBase,
        className
      )}
      {...props}
    />
  )
}

export function Select({ className, children, ...props }) {
  return (
    <div className={cx('relative w-full', className)}>
      <select
        className={cx(
          'h-12 sm:h-11 w-full appearance-none rounded-xl pl-3.5 pr-10 text-[15px]',
          controlBase
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-400"
      />
    </div>
  )
}

export function Field({
  label,
  htmlFor,
  required,
  hint,
  error,
  children,
}) {
  return (
    <div className="grid gap-1.5">
      {label ? (
        <label
          htmlFor={htmlFor}
          className="text-[13px] font-semibold tracking-[-0.01em] text-ink-800"
        >
          {label}

          {required ? (
            <span className="ml-0.5 text-danger" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}

      {children}

      {error ? (
        <p
          className="text-[13px] font-medium leading-5 text-danger"
          role="alert"
        >
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-5 text-ink-400">{hint}</p>
      ) : null}
    </div>
  )
}

export function Card({ children, className }) {
  return (
    <div
      className={cx(
        'rounded-[var(--thy-radius)] border border-line bg-card',
        'shadow-[var(--thy-shadow)]',
        'reveal relative overflow-hidden',
        className
      )}
    >
      {children}
    </div>
  )
}

export function Badge({ tone = 'neutral', children, title }) {
  const tones = {
    neutral: [
      'border-line bg-ink-50 text-ink-700',
    ].join(' '),

    success: [
      'border-success/25 bg-success-bg text-success',
    ].join(' '),

    warning: [
      'border-warning/25 bg-warning-bg text-warning',
    ].join(' '),

    danger: [
      'border-danger/25 bg-danger-bg text-danger',
    ].join(' '),

    info: [
      'border-info/25 bg-info-bg text-info',
    ].join(' '),

    navy: [
      'border-navy-700 bg-navy-900 text-white',
    ].join(' '),
  }

  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center rounded-full border',
        'px-2.5 py-1',
        'text-[11px] font-semibold uppercase leading-none',
        'tracking-[0.06em]',
        tones[tone] || tones.neutral
      )}
    >
      {children}
    </span>
  )
}

export function statusTone(status) {
  const map = {
    ACTIVE: 'success',
    AVAILABLE: 'success',
    PAID: 'success',
    VERIFIED: 'success',
    RESOLVED: 'success',
    COMPLETED: 'success',
    PUBLISHED: 'success',
    CONFIRMED: 'success',

    PENDING: 'warning',
    PARTIAL: 'warning',
    NOTICE_PERIOD: 'warning',
    MAINTENANCE: 'warning',

    ASSIGNED: 'info',
    IN_PROGRESS: 'info',
    OPEN: 'info',

    CLOSED: 'neutral',
    DRAFT: 'neutral',
    LEFT: 'neutral',
    ENDED: 'neutral',
    INACTIVE: 'neutral',

    OCCUPIED: 'navy',

    NOT_STARTED: 'neutral',
    SUBMITTED: 'info',
    SENT: 'info',
    TENANT_SIGNED: 'warning',
    NEW: 'info',
    CONTACTED: 'info',
    VISIT_SCHEDULED: 'warning',
    VISITED: 'info',
    BOOKED: 'warning',
    CONVERTED: 'success',
    LOST: 'neutral',

    OVERDUE: 'danger',
    REJECTED: 'danger',
    CANCELLED: 'danger',
    VOIDED: 'danger',
    EXPIRED: 'danger',
    URGENT: 'danger',
    SUSPENDED: 'danger',
    REMOVED: 'danger',
    UNPAID: 'danger',
  }

  return map[status] || 'neutral'
}

export function StatusBadge({ status }) {
  if (!status) {
    return <span className="text-ink-400">—</span>
  }

  return (
    <Badge tone={statusTone(status)}>
      {String(status).replaceAll('_', ' ')}
    </Badge>
  )
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}) {
  return (
    // On a phone a single button sits beside the title, so the page itself starts higher up.
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 sm:mb-7 sm:flex-nowrap sm:items-end sm:gap-5">
      <div className="min-w-0">
        {breadcrumb ? (
          <div className="mb-2 text-xs font-medium text-ink-400">
            {breadcrumb}
          </div>
        ) : null}

        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-ink-950 sm:text-[32px]">
          {title}
        </h1>

        {description ? (
          <p className="mt-1 hidden max-w-2xl text-sm leading-6 text-ink-600 sm:block">
            {description}
          </p>
        ) : null}
      </div>

      {actions ? (
        <div className="flex max-w-full flex-wrap items-center gap-2 sm:shrink-0">
          {actions}
        </div>
      ) : null}

      {description ? <p className="w-full text-[13px] leading-5 text-ink-600 sm:hidden">{description}</p> : null}
    </div>
  )
}

// The save button of a long page. On a phone it stays above the bottom menu, so it is always in reach.
export function SaveBar({ children }) {
  return (
    <div className="glass-strong sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 mt-4 rounded-2xl border border-line bg-card p-2 shadow-[0_8px_30px_rgba(15,23,42,0.16)] sm:hidden [&>button]:w-full">
      {children}
    </div>
  )
}

export function StatCard({ label, value, hint }) {
  return (
    <Card
      className={cx(
        'group p-3.5 sm:p-5',
        transition,
        'hover:-translate-y-0.5 hover:border-brand/30',
        'hover:shadow-[0_12px_28px_rgba(18,26,47,.09)]'
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand/70 via-rose-400/50 to-transparent opacity-70 transition-opacity group-hover:opacity-100"
      />
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-ink-400">
          {label}
        </p>

        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-full bg-brand/70"
        />
      </div>

      <p className="mt-2.5 font-display text-2xl font-semibold leading-none tracking-[-0.035em] text-ink-950 tabular sm:mt-3 sm:text-[30px]">
        {value}
      </p>

      {hint ? (
        <p className="mt-1.5 text-xs leading-5 text-ink-600 sm:mt-2 sm:text-[13px]">
          {hint}
        </p>
      ) : null}
    </Card>
  )
}

export function EmptyState({
  title,
  description,
  action,
}) {
  return (
    <Card className="flex flex-col items-center px-5 py-10 text-center sm:px-6 sm:py-16">
      <div className="relative mb-5 grid h-12 w-12 place-items-center rounded-2xl border border-line bg-ink-50 text-ink-400 shadow-[0_1px_2px_rgba(18,26,47,.03)]">
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full bg-ink-300"
        />

        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-brand/70"
        />
      </div>

      <p className="font-display text-2xl font-semibold tracking-[-0.025em] text-ink-950">
        {title}
      </p>

      {description ? (
        <p className="mt-2 max-w-md text-sm leading-6 text-ink-600">
          {description}
        </p>
      ) : null}

      {action ? (
        <div className="mt-6">
          {action}
        </div>
      ) : null}
    </Card>
  )
}

export function ErrorState({
  title = 'Unable to load this page.',
  message,
  onRetry,
}) {
  return (
    <Card className="flex flex-col items-center px-5 py-10 text-center sm:px-6 sm:py-16">
      <div className="mb-5 grid h-12 w-12 place-items-center rounded-2xl border border-danger/25 bg-danger-bg text-danger shadow-[0_1px_2px_rgba(180,35,24,.05)]">
        <span className="text-lg font-bold leading-none">
          !
        </span>
      </div>

      <p className="font-display text-2xl font-semibold tracking-[-0.025em] text-ink-950">
        {title}
      </p>

      {message ? (
        <p className="mt-2 max-w-md text-sm leading-6 text-ink-600">
          {message}
        </p>
      ) : null}

      {onRetry ? (
        <Button
          className="mt-6"
          onClick={onRetry}
          variant="secondary"
        >
          Try again
        </Button>
      ) : null}
    </Card>
  )
}

export function Skeleton({ className }) {
  return (
    <div
      aria-hidden="true"
      className={cx(
        'animate-pulse rounded-[9px] bg-ink-100',
        className
      )}
    />
  )
}

export function TableSkeleton({ rows = 6 }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line bg-ink-50/60 px-4 py-3">
        <Skeleton className="h-3 w-28" />
      </div>

      <div className="grid gap-3 p-4">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-4"
          >
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />

            <div className="min-w-0 flex-1">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="mt-2 h-3 w-1/4" />
            </div>

            <Skeleton className="h-7 w-20" />
          </div>
        ))}
      </div>
    </Card>
  )
}

export function Tabs({
  tabs,
  value,
  onChange,
}) {
  return (
    <div
      className="flex flex-nowrap gap-1 overflow-x-auto rounded-xl bg-ink-50 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:rounded-none sm:border-b sm:border-line sm:bg-transparent sm:p-0"
      role="tablist"
      aria-label="Sections"
    >
      {tabs.map((tab) => {
        const active = value === tab.id

        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={cx(
              'relative shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold sm:rounded-none sm:px-4 sm:py-3 sm:font-medium',
              transition,
              focusRing,
              active
                ? 'bg-card text-ink-950 shadow-sm sm:bg-transparent sm:shadow-none'
                : 'text-ink-600 hover:text-ink-950'
            )}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}

            {active ? (
              <span className="hidden sm:block sm:absolute sm:inset-x-2 sm:-bottom-px sm:h-0.5 sm:rounded-full sm:bg-gradient-to-r sm:from-brand sm:to-rose-400" />
            ) : null}
          </button>
        )
      })}
    </div>
  )
}