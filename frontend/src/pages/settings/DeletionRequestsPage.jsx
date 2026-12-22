import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deletionApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, PageHeader, TableSkeleton, Textarea } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate } from '../../utils/format'

const STATES = { WAITING: ['Waiting', 'warning'], DONE: ['Deleted', 'success'], DECLINED: ['Declined', 'neutral'], WITHDRAWN: ['Taken back', 'neutral'] }

// The owner answers residents who asked for their account to be deleted.
export function DeletionRequestsPage() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['deletion-requests'], queryFn: deletionApi.list })
  const [asked, setAsked] = useState(null)
  const [deleteFiles, setDeleteFiles] = useState(false)
  const [reason, setReason] = useState('')
  const start = (kind, request) => { setDeleteFiles(false); setReason(''); setAsked({ kind, request }) }
  const answer = useMutation({
    mutationFn: () => (asked.kind === 'approve' ? deletionApi.approve(asked.request._id, { deleteFiles }) : deletionApi.decline(asked.request._id, reason.trim())),
    onSuccess: (data) => {
      toast.success(asked.kind === 'approve' ? 'Account deleted.' : 'Answer sent.')
      setAsked(null)
      qc.setQueryData(['deletion-requests'], data)
      qc.invalidateQueries({ queryKey: ['tenants'] })
      qc.invalidateQueries({ queryKey: ['tenant'] })
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const rows = query.data?.requests || []
  const name = asked?.request.tenant.name

  return (
    <div className="grid max-w-2xl gap-4">
      <PageHeader title="Deletion requests" description="Residents who asked for their account to be deleted." />
      {query.isLoading ? <TableSkeleton rows={3} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !rows.length ? <EmptyState title="No requests" description="A resident can ask from their Profile page." /> : null}
      {rows.map((r) => {
        const [label, tone] = STATES[r.status]
        const left = r.tenant.status === 'LEFT'
        return (
          <Card key={r._id} className="grid gap-3 p-4">
            <div>
              <p className="font-semibold text-ink-950"><Link to={`/tenants/${r.tenant._id}`} className="hover:underline">{r.tenant.name}</Link> <Badge tone={tone}>{label}</Badge></p>
              <p className="text-sm text-ink-600">{[r.property?.name, `asked ${formatDate(r.createdAt)}`, r.decidedAt ? `answered ${formatDate(r.decidedAt)}` : null].filter(Boolean).join(' · ')}</p>
              {r.message ? <p className="mt-2 text-sm text-ink-800">“{r.message}”</p> : null}
              {r.reason ? <p className="mt-2 text-sm text-ink-600">Reason given: {r.reason}</p> : null}
              {r.status === 'DONE' ? <p className="mt-2 text-sm text-ink-600">{r.filesDeleted ? 'The ID papers were deleted too.' : 'The ID papers were kept.'}</p> : null}
            </div>
            {r.status === 'WAITING' ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="danger" disabled={!left} onClick={() => start('approve', r)}>Delete account</Button>
                <Button size="sm" variant="secondary" onClick={() => start('decline', r)}>Decline</Button>
                {!left ? <p className="text-sm text-ink-600">Record the move-out first.</p> : null}
              </div>
            ) : null}
          </Card>
        )
      })}
      <Modal
        open={Boolean(asked)}
        title={asked?.kind === 'approve' ? `Delete the account of ${name}?` : `Decline the request of ${name}?`}
        onClose={() => setAsked(null)}
        footer={<><Button variant="secondary" onClick={() => setAsked(null)}>Cancel</Button><Button variant={asked?.kind === 'approve' ? 'danger' : 'primary'} loading={answer.isPending} disabled={asked?.kind === 'decline' && reason.trim().length < 3} onClick={() => answer.mutate()}>{asked?.kind === 'approve' ? 'Delete account' : 'Send answer'}</Button></>}
      >
        {asked?.kind === 'approve' ? (
          <div className="grid gap-4 text-sm leading-6 text-ink-600">
            <p>Their sign-in, its mobile number and e-mail, and their profile picture are removed. This cannot be undone. Rent, payments, agreements and the resident’s record stay.</p>
            <label className="flex items-start gap-3 text-ink-950">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={deleteFiles} onChange={(e) => setDeleteFiles(e.target.checked)} />
              <span>Also delete their photo and ID papers. Check first that you do not need them for police verification.</span>
            </label>
          </div>
        ) : (
          <Field label="Reason" required hint="The resident sees this."><Textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        )}
      </Modal>
    </div>
  )
}
