import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Building2, Eye, Pause, Play, ShieldCheck, Users } from 'lucide-react'
import { platformApi } from '../../services/apis'
import { Badge, Button, Card, ErrorState, PageHeader, TableSkeleton } from '../../components/ui'
import { ConfirmDialog } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { cx, formatDateTime } from '../../utils/format'

const SYSTEMS = [
  { key: 'ON', label: 'Running', icon: Play, tone: 'success', help: 'Everything works as normal.' },
  { key: 'READ_ONLY', label: 'View only', icon: Eye, tone: 'warning', help: 'People can see everything, but cannot add or change anything.' },
  { key: 'OFF', label: 'Paused', icon: Pause, tone: 'danger', help: 'Only you can sign in. Everyone else sees a short “paused” message.' },
]
const FEATURES = [
  { key: 'newBookings', label: 'New bookings', help: 'New bookings and move-ins, inside the app and from the public page.' },
  { key: 'onlinePayments', label: 'Online payments', help: 'Paying rent online through the payment gateway.' },
]

function Stat({ icon: Icon, label, value }) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-ink-50 text-ink-700"><Icon size={18} aria-hidden="true" /></span>
      <span className="min-w-0"><span className="block text-xs text-ink-600">{label}</span><span className="block text-lg font-semibold text-ink-950">{value}</span></span>
    </Card>
  )
}

export function AdminPage() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['platform'], queryFn: platformApi.overview })
  const [ask, setAsk] = useState(null) // the system state waiting for a yes
  const refresh = () => client.invalidateQueries({ queryKey: ['platform'] })

  const system = useMutation({
    mutationFn: (to) => platformApi.setSystem(to),
    onSuccess: () => { toast.success('Saved.'); setAsk(null); refresh() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const feature = useMutation({
    mutationFn: ({ key, on }) => platformApi.setFeature(key, on),
    onSuccess: () => { toast.success('Saved.'); refresh() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  if (query.isLoading) return <TableSkeleton rows={5} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const { counts, control, history } = query.data
  const now = control.system
  const state = SYSTEMS.find((s) => s.key === now)

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Admin" description="Everything in your hand. Only this account can see or change this page." />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat icon={Building2} label="Properties" value={counts.properties} />
        <Stat icon={Users} label="Residents" value={counts.residents} />
        <Stat icon={ShieldCheck} label="Managers" value={counts.managers} />
        <Stat icon={ShieldCheck} label="Accountants" value={counts.accountants} />
      </div>

      <Card className="mb-5 p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-semibold text-ink-950">The whole system</h2>
          <Badge tone={state.tone}>{state.label}</Badge>
        </div>
        <div className="grid gap-2">
          {SYSTEMS.map((s) => {
            const on = s.key === now
            return (
              <button
                key={s.key}
                type="button"
                disabled={on || system.isPending}
                onClick={() => (s.key === 'ON' ? system.mutate('ON') : setAsk(s.key))}
                aria-pressed={on}
                className={cx('flex items-start gap-3 rounded-xl border p-3 text-left transition disabled:cursor-default', on ? 'border-brand bg-brand/5' : 'border-line hover:bg-ink-50')}
              >
                <s.icon size={18} className={cx('mt-0.5 shrink-0', on ? 'text-brand' : 'text-ink-500')} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-medium text-ink-950">{s.label}{on ? ' · now' : ''}</span>
                  <span className="block text-sm text-ink-600">{s.help}</span>
                </span>
              </button>
            )
          })}
        </div>
        {control.updatedByName ? <p className="mt-3 text-xs text-ink-600">Last changed by {control.updatedByName}{control.reason ? ` — ${control.reason}` : ''}.</p> : null}
      </Card>

      <Card className="mb-5 p-4 sm:p-5">
        <h2 className="mb-1 font-semibold text-ink-950">Switch off one part</h2>
        <p className="mb-3 text-sm text-ink-600">Each one stops only its own work. The rest keeps running.</p>
        <ul className="divide-y divide-line">
          {FEATURES.map((f) => {
            const on = control.features[f.key] !== false
            return (
              <li key={f.key} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0"><span className="block font-medium text-ink-950">{f.label}</span><span className="block text-sm text-ink-600">{f.help}</span></span>
                <Button size="sm" variant={on ? 'secondary' : 'danger'} loading={feature.isPending && feature.variables?.key === f.key} onClick={() => feature.mutate({ key: f.key, on: !on })}>
                  {on ? 'On' : <><Ban size={14} /> Off</>}
                </Button>
              </li>
            )
          })}
        </ul>
      </Card>

      {history.length ? (
        <Card className="p-4 sm:p-5">
          <h2 className="mb-2 font-semibold text-ink-950">What happened</h2>
          <ul className="divide-y divide-line">
            {history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="py-2.5 text-sm">
                <p className="font-medium text-ink-950">{h.what}</p>
                <p className="break-words text-ink-600">{[h.byName, formatDateTime(h.at), h.note].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(ask)}
        title={ask === 'OFF' ? 'Pause the whole system?' : 'Make the system view-only?'}
        description={ask === 'OFF'
          ? 'Everyone except you is stopped until you start it again. Receipts and records are not deleted.'
          : 'People can see everything but cannot add or change anything until you start it again.'}
        confirmLabel={ask === 'OFF' ? 'Pause now' : 'View only'}
        danger={ask === 'OFF'}
        loading={system.isPending}
        onConfirm={() => system.mutate(ask)}
        onClose={() => setAsk(null)}
      />
    </div>
  )
}

// Shown to everyone except the admin while the system is paused.
export function SystemPausedPage() {
  return (
    <div className="grid min-h-[70vh] place-items-center px-4">
      <Card className="max-w-md p-6 text-center">
        <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-ink-50 text-ink-500"><Pause size={22} aria-hidden="true" /></span>
        <h1 className="text-lg font-semibold text-ink-950">The service is paused</h1>
        <p className="mt-2 text-sm text-ink-600">This account is paused right now. Please contact the administrator. Your data is safe.</p>
      </Card>
    </div>
  )
}
