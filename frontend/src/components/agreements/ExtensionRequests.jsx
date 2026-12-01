import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { agreementApi, myExtensionApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, Textarea } from '../ui'
import { RenewModal } from './RenewModal'
import { useAuthStore } from '../../store/authStore'
import { isOwnerRole } from '../../config/authz'
import { ROLES } from '../../config/permissions'
import { toast } from '../../store/toastStore'
import { formatDate, nameOf } from '../../utils/format'
import { asArray } from '../../utils/collections'

const message = (e) => e.errors?.[0]?.message || e.message
const months = (n) => `${n} month${n === 1 ? '' : 's'}`
export const useIsManagement = () => {
  const role = useAuthStore((s) => s.user?.role)
  return isOwnerRole(role) || role === ROLES.PROPERTY_MANAGER
}

// One request, with "Renew" (months already filled) and "Say no".
function RequestCard({ request, tenant, showName }) {
  const qc = useQueryClient()
  const [renewing, setRenewing] = useState(false)
  const decline = useMutation({
    mutationFn: (reason) => agreementApi.decline(request._id, reason),
    onSuccess: () => { toast.success('Answer sent.'); qc.invalidateQueries({ queryKey: ['extension-requests'] }); qc.invalidateQueries({ queryKey: ['extension-request'] }) },
    onError: (e) => toast.error(message(e)),
  })
  const waiting = request.status === 'WAITING'
  return (
    <Card className="grid gap-2 border-brand/40 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink-950">
          {showName ? <><Link className="hover:text-brand" to={`/tenants/${tenant._id}`}>{tenant.name}</Link> asks to stay {months(request.months)} longer</> : `Asked to stay ${months(request.months)} longer`}
        </p>
        <Badge tone={waiting ? 'warning' : request.status === 'RENEWING' ? 'info' : 'neutral'}>{{ WAITING: 'Waiting', RENEWING: 'Signing', DONE: 'Renewed', DECLINED: 'Said no', WITHDRAWN: 'Taken back' }[request.status]}</Badge>
      </div>
      <p className="text-ink-600">{showName ? `${nameOf(request.property)} · ` : ''}Sent {formatDate(request.createdAt)}{tenant.agreementEndDate ? ` · agreement ends ${formatDate(tenant.agreementEndDate)}` : ''}</p>
      {request.message ? <p className="break-words rounded-lg bg-ink-50 p-2">{request.message}</p> : null}
      {request.reason ? <p className="text-ink-600">Reason: {request.reason}</p> : null}
      <div className="flex flex-wrap gap-2">
        {waiting ? (
          <>
            <Button size="sm" onClick={() => setRenewing(true)}>Renew</Button>
            <Button size="sm" variant="ghost" loading={decline.isPending} onClick={() => { const reason = window.prompt('Why not? The resident will see this.'); if (reason?.trim()) decline.mutate(reason.trim()) }}>Say no</Button>
          </>
        ) : null}
        {request.status === 'RENEWING' ? <Link to={`/tenants/${tenant._id}/sign`}><Button size="sm">Continue signing</Button></Link> : null}
      </div>
      {renewing ? <RenewModal tenant={tenant} months={request.months} onClose={() => setRenewing(false)} /> : null}
    </Card>
  )
}

// At the top of "Agreements ending".
export function ExtensionRequestList({ propertyId }) {
  const management = useIsManagement()
  const query = useQuery({ queryKey: ['extension-requests', propertyId], queryFn: () => agreementApi.requests(propertyId ? { propertyId } : {}), enabled: management, retry: false })
  const rows = asArray(query.data?.requests)
  if (!rows.length) return null
  return (
    <section className="mb-5 grid gap-3" aria-label="Extension requests">
      <h2 className="font-display text-xl text-ink-950">Extension requests ({rows.length})</h2>
      {rows.map((r) => <RequestCard key={r._id} request={r} tenant={r.tenant} showName />)}
    </section>
  )
}

// On the resident's page: any open request, and renewing without one.
export function TenantRenewal({ tenant }) {
  const management = useIsManagement()
  const [renewing, setRenewing] = useState(false)
  const query = useQuery({ queryKey: ['extension-request', tenant._id], queryFn: () => agreementApi.requestFor(tenant._id), enabled: management, retry: false })
  if (!management || tenant.status === 'LEFT') return null
  const request = query.data?.request
  const open = request && ['WAITING', 'RENEWING'].includes(request.status)
  if (open) return <RequestCard request={request} tenant={tenant} />
  if (!tenant.agreementEndDate || tenant.status === 'NOTICE_PERIOD') return null
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <p className="text-ink-700">Agreement ends <strong>{formatDate(tenant.agreementEndDate)}</strong>.</p>
      <Button size="sm" variant="secondary" onClick={() => setRenewing(true)}>Renew agreement</Button>
      {renewing ? <RenewModal tenant={tenant} onClose={() => setRenewing(false)} /> : null}
    </Card>
  )
}

// What the resident sees on "My stay".
export function MyExtension() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-extension'], queryFn: myExtensionApi.get, retry: false })
  const [form, setForm] = useState({ months: '11', message: '' })
  const saved = (data) => qc.setQueryData(['my-extension'], data)
  const ask = useMutation({ mutationFn: () => myExtensionApi.ask({ months: Number(form.months), message: form.message }), onSuccess: (data) => { toast.success('Request sent.'); saved(data) }, onError: (e) => toast.error(message(e)) })
  const withdraw = useMutation({ mutationFn: (id) => myExtensionApi.withdraw(id), onSuccess: (data) => { toast.success('Request taken back.'); saved(data) }, onError: (e) => toast.error(message(e)) })
  const data = query.data
  if (!data || (!data.agreementEnds && !data.request)) return null
  const r = data.request

  return (
    <Card className="grid gap-3 p-6">
      <h2 className="font-display text-xl text-ink-950">Stay longer</h2>
      {data.agreementEnds ? <p className="text-sm text-ink-700">Your agreement ends on <strong>{formatDate(data.agreementEnds)}</strong>.</p> : null}
      {r?.status === 'WAITING' ? (
        <div className="grid gap-2 text-sm"><p>You asked for {months(r.months)} on {formatDate(r.createdAt)}. Waiting for an answer.</p><div><Button size="sm" variant="secondary" loading={withdraw.isPending} onClick={() => withdraw.mutate(r._id)}>Take it back</Button></div></div>
      ) : null}
      {r?.status === 'RENEWING' ? <p className="text-sm">Your new agreement for {months(r.months)} is ready. <Link className="font-semibold text-brand underline" to="/tenant/documents">Read and sign it</Link>. Your end date changes after both have signed.</p> : null}
      {r?.status === 'DECLINED' ? <p className="rounded-xl border border-danger/40 p-3 text-sm text-danger">Your request for {months(r.months)} was not agreed. {r.reason}</p> : null}
      {data.canAsk ? (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); ask.mutate() }}>
          <Field label="How many months do you want to extend your agreement?" required><Input type="number" min="1" max="60" step="1" value={form.months} onChange={(e) => setForm({ ...form, months: e.target.value })} required /></Field>
          <Field label="Message (optional)"><Textarea rows={2} maxLength={500} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
          <div><Button type="submit" loading={ask.isPending}>Ask to extend</Button></div>
        </form>
      ) : data.why && !r?.status?.match(/WAITING|RENEWING/) ? <p className="text-sm text-ink-600">{data.why}</p> : null}
    </Card>
  )
}
