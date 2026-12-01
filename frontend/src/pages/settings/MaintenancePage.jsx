import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { maintenanceApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, TableSkeleton } from '../../components/ui'
import { toast } from '../../store/toastStore'
import { asArray } from '../../utils/collections'
import { formatDateTime } from '../../utils/format'

// The owner sees what the maintenance admin opened and can switch the access off.
export function MaintenancePage() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['maintenance'], queryFn: maintenanceApi.overview })
  const toggle = useMutation({
    mutationFn: ({ id, active }) => maintenanceApi.set(id, active),
    onSuccess: (data) => { toast.success('Saved.'); qc.setQueryData(['maintenance'], data) },
    onError: (e) => toast.error(e.message),
  })
  const accounts = asArray(query.data?.accounts)
  const activity = asArray(query.data?.activity)

  return (
    <div className="grid max-w-2xl gap-4">
      <PageHeader title="Maintenance access" description="A support sign-in that can look and change nothing. ID photos and bank account numbers are hidden from it." />
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !accounts.length ? <EmptyState title="No maintenance account" description="Your developer creates one with a script when support is needed." /> : null}
      {accounts.map((a) => {
        const active = a.status === 'ACTIVE'
        return (
          <Card key={a._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="font-semibold text-ink-950">{a.name} <Badge tone={active ? 'success' : 'neutral'}>{active ? 'On' : 'Off'}</Badge></p>
              <p className="break-all text-sm text-ink-600">{a.email} · {a.lastLoginAt ? `last signed in ${formatDateTime(a.lastLoginAt)}` : 'never signed in'}</p>
            </div>
            <Button size="sm" variant={active ? 'danger' : 'secondary'} loading={toggle.isPending} onClick={() => toggle.mutate({ id: a._id, active: !active })}>{active ? 'Switch off' : 'Switch on'}</Button>
          </Card>
        )
      })}
      {activity.length ? (
        <Card className="p-5">
          <h2 className="mb-2 font-display text-lg text-ink-950">Activity</h2>
          <ul className="grid max-h-[28rem] gap-2 overflow-y-auto text-sm">
            {activity.map((c) => (
              <li key={c._id} className="border-b border-line pb-2 last:border-0">
                <p className="break-all text-ink-950">{c.action}</p>
                <p className="text-xs text-ink-500">{c.byName} · {formatDateTime(c.createdAt)}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}
