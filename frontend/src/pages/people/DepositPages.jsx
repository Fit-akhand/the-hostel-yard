import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { checklistApi, depositApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, PageHeader, Select } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { usePropertyStore } from '../../store/propertyStore'
import { formatDate, formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { todayText } from '../../utils/dates'
import { securityToCome } from '../../utils/security'

const METHODS = [['CASH', 'Cash'], ['UPI', 'UPI'], ['BANK_TRANSFER', 'Bank transfer'], ['OTHER', 'Other']]
const label = (m) => (METHODS.find(([k]) => k === m) || [])[1] || m

const Line = ({ label: text, value, strong, tone }) => (
  <div className={`flex justify-between gap-6 py-2.5 text-sm ${strong ? 'border-t border-ink-300 text-base font-bold' : ''}`}>
    <span className={strong ? '' : 'text-ink-600'}>{text}</span>
    <span className={tone}>{value}</span>
  </div>
)

// ------------------------------------------------- deposit tab on the tenant page

export function DepositPanel({ tenant }) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['deposit', tenant._id], queryFn: () => depositApi.forTenant(tenant._id) })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ amount: '', agreed: '', receivedOn: todayText(), method: 'CASH', notes: '' })
  const deposit = query.data

  const save = useMutation({
    mutationFn: () => depositApi.save(tenant._id, { amount: Number(form.amount), agreedAmount: form.agreed === '' ? null : Number(form.agreed), receivedOn: form.receivedOn, method: form.method, notes: form.notes || null }),
    onSuccess: () => { toast.success('Deposit saved.'); setOpen(false); for (const key of ['deposit', 'deposits', 'tenants', 'dashboard', 'report']) qc.invalidateQueries({ queryKey: [key] }) },
    onError: (e) => toast.error(e.message),
  })

  const startEdit = () => {
    setForm({ amount: deposit ? String(deposit.amount) : '', agreed: deposit?.agreedAmount ? String(deposit.agreedAmount) : '', receivedOn: deposit?.receivedOn || todayText(), method: deposit?.method || 'CASH', notes: deposit?.notes || '' })
    setOpen(true)
  }

  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (query.error) return <p className="text-sm text-danger">{query.error.message}</p>

  const s = deposit?.settlement
  const left = securityToCome(deposit)
  const badAmount = form.amount === '' || Number(form.amount) < 0 || (Number(form.amount) === 0 && !Number(form.agreed)) || (form.agreed !== '' && Number(form.agreed) < Number(form.amount))
  return (
    <Card className="p-6">
      {!deposit ? (
        <div className="text-center">
          <p className="font-display text-xl">No security deposit recorded</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-600">Record what {tenant.name} paid when moving in, so it can be returned or adjusted when they leave.</p>
          <Button className="mt-4" onClick={startEdit}>Record deposit</Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.14em] text-ink-400">Security deposit</p>
              <p className="font-display text-3xl">{formatINR(deposit.amount)}</p>
              {left ? <p className="text-sm font-semibold text-warning">{formatINR(left)} still to come (full security {formatINR(deposit.agreedAmount)})</p> : null}
              {deposit.amount === 0 ? null : <p className="text-sm text-ink-600">Received {formatDate(deposit.receivedOn)} by {label(deposit.method).toLowerCase()}{deposit.notes ? ` · ${deposit.notes}` : ''}</p>}
            </div>
            <Badge tone={deposit.status === 'HELD' ? 'warning' : 'success'}>{deposit.status === 'HELD' ? 'Held' : 'Settled'}</Badge>
          </div>

          {deposit.status === 'HELD' ? (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {left && tenant.status !== 'LEFT' ? <Link to={`/tenants/${tenant._id}/onboarding#money`}><Button>Collect {formatINR(left)}</Button></Link> : null}
              <Button variant="secondary" onClick={startEdit}>Edit</Button>
              {tenant.status === 'ACTIVE'
                ? <p className="text-sm text-ink-600">To settle the deposit, first start the notice period or move the tenant out.</p>
                : <Link to={`/tenants/${tenant._id}/settlement`}><Button>Settle and refund</Button></Link>}
            </div>
          ) : (
            <div className="mt-5 divide-y divide-line rounded-xl border border-line px-4">
              <Line label="Settled on" value={formatDate(s.settledOn)} />
              <Line label="Unpaid rent taken from deposit" value={formatINR(s.rentAdjusted)} />
              {asArray(s.deductions).map((d, i) => <Line key={i} label={d.reason} value={`− ${formatINR(d.amount)}`} />)}
              <Line label={`Refunded${s.refundMethod ? ` (${label(s.refundMethod).toLowerCase()})` : ''}`} value={formatINR(s.refundAmount)} strong tone="text-success" />
              {s.stillOwed > 0 ? <Line label="Still owed by tenant" value={formatINR(s.stillOwed)} tone="text-danger" /> : null}
            </div>
          )}
        </>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Security deposit">
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Received so far (₹)" required hint="Write 0 if nothing has come yet"><Input type="number" inputMode="numeric" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
            <Field label="Full security agreed (₹)" hint={Number(form.agreed) > Number(form.amount) ? `Still to come: ${formatINR(Number(form.agreed) - Number(form.amount))}` : 'Leave empty if all of it has come'}><Input type="number" inputMode="numeric" min="0" value={form.agreed} onChange={(e) => setForm({ ...form, agreed: e.target.value })} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Received on"><Input type="date" value={form.receivedOn} onChange={(e) => setForm({ ...form, receivedOn: e.target.value })} /></Field>
            <Field label="Paid by"><Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          </div>
          <Field label="Note"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button loading={save.isPending} disabled={badAmount} onClick={() => save.mutate()}>Save</Button>
          </div>
        </div>
      </Modal>
    </Card>
  )
}

// ---------------------------------------------------------- move-out settlement

export function SettlementPage() {
  const { tenantId } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [deductions, setDeductions] = useState([])
  const [draft, setDraft] = useState({ reason: '', amount: '' })
  const [refundMethod, setRefundMethod] = useState('CASH')
  const [settledOn, setSettledOn] = useState(todayText())
  const [keepSecurity, setKeepSecurity] = useState(false)

  // What the move-out list says is to be taken for the room, filled in once. It can still be removed here.
  const checklist = useQuery({ queryKey: ['checklist', tenantId], queryFn: () => checklistApi.get(tenantId) })
  const filled = useRef(false)
  useEffect(() => {
    const list = checklist.data?.checklist
    if (filled.current || !list?.moveOutDone.at) return
    filled.current = true
    const cuts = list.items.filter((i) => i.moveOut.cut).map((i) => ({ reason: `${i.name}: ${i.moveOut.note || (i.moveOut.condition || '').toLowerCase()}`.slice(0, 200), amount: i.moveOut.cut }))
    // A settlement takes up to 20 lines.
    const lines = cuts.length > 15 ? [{ reason: `Room list: ${cuts.length} items`, amount: list.cuts }] : cuts
    if (lines.length) setDeductions((now) => [...lines, ...now])
  }, [checklist.data])

  const preview = useQuery({
    queryKey: ['settlement-preview', tenantId, JSON.stringify(deductions), keepSecurity],
    queryFn: () => depositApi.preview(tenantId, deductions, keepSecurity),
    placeholderData: (previous) => previous,
  })
  const settle = useMutation({
    mutationFn: () => depositApi.settle(tenantId, { deductions, refundMethod, settledOn, keepSecurity }),
    onSuccess: () => {
      toast.success('Deposit settled.')
      qc.invalidateQueries({ queryKey: ['deposit', tenantId] })
      qc.invalidateQueries({ queryKey: ['rent-dues'] })
      qc.invalidateQueries({ queryKey: ['payments'] })
      navigate(`/tenants/${tenantId}`)
    },
    onError: (e) => toast.error(e.message),
  })

  if (preview.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (preview.error) return <p className="text-sm text-danger">{preview.error.message}</p>
  const p = preview.data

  const addDeduction = () => {
    setDeductions([...deductions, { reason: draft.reason.trim(), amount: Number(draft.amount) }])
    setDraft({ reason: '', amount: '' })
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={`Settle deposit: ${p.tenant.name}`} description="Unpaid rent and any damages are taken from the deposit. The rest is returned." />
      <Card className="grid gap-5 p-6">
        <div className="divide-y divide-line rounded-xl border border-line px-4">
          <Line label="Security deposit held" value={formatINR(p.deposit.amount)} />
          {asArray(p.dues).map((d) => (
            <Line key={d._id} label={`Unpaid rent ${d.billingMonth}${d.lateFee ? ` (incl. late fee ${formatINR(d.lateFee)})` : ''}`} value={`− ${formatINR(d.amount - d.paidAmount)}`} />
          ))}
          {!asArray(p.dues).length ? <Line label="Unpaid rent" value="None" /> : null}
          {deductions.map((d, i) => (
            <div key={i} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="text-ink-600">{d.reason}</span>
              <span>− {formatINR(d.amount)} <button type="button" className="ml-2 text-xs text-danger hover:underline" onClick={() => setDeductions(deductions.filter((_, k) => k !== i))}>Remove</button></span>
            </div>
          ))}
          {p.forfeit ? <Line label="Security not refundable (less than a month's notice)" value={`− ${formatINR(p.forfeited)}`} tone="text-danger" /> : null}
          <Line label="Refund to tenant" value={formatINR(p.refundAmount)} strong tone="text-success" />
          {p.stillOwed > 0 ? <Line label="Still owed by tenant after the deposit" value={formatINR(p.stillOwed)} tone="text-danger" /> : null}
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-ink-950">Other deductions (damages, lost keys…)</p>
          {checklist.data?.checklist && !checklist.data.checklist.moveOutDone.at ? <p className="mb-2 text-sm text-ink-600">The move-out list is not finished. <Link to={`/tenants/${tenantId}/checklist`} className="text-brand underline">Open the room list</Link></p> : null}
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
            <Input placeholder="Reason" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
            <Input type="number" min="1" placeholder="₹" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
            <Button variant="secondary" disabled={draft.reason.trim().length < 2 || !(Number(draft.amount) > 0)} onClick={addDeduction}>Add</Button>
          </div>
        </div>

        {p.forfeit || keepSecurity ? (
          <label className="flex items-start gap-2 text-sm text-ink-950">
            <input type="checkbox" className="mt-1" checked={keepSecurity} onChange={(e) => setKeepSecurity(e.target.checked)} />
            <span>Return the security anyway. The tenant gave less than a month's notice, so it is normally not refundable.</span>
          </label>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Refund paid by"><Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Settled on"><Input type="date" value={settledOn} max={todayText()} onChange={(e) => setSettledOn(e.target.value)} /></Field>
        </div>

        <div className="flex justify-end gap-2">
          <Link to={`/tenants/${tenantId}`}><Button variant="secondary">Cancel</Button></Link>
          <Button loading={settle.isPending} onClick={() => settle.mutate()}>Confirm settlement</Button>
        </div>
        <p className="text-xs text-ink-600">Rent taken from the deposit is recorded as a payment, so the tenant's rent and your reports stay correct. This cannot be undone.</p>
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ all deposits

export function DepositListPage() {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const query = useQuery({ queryKey: ['deposits', propertyId], queryFn: () => depositApi.list(propertyId ? { propertyId } : {}) })
  const rows = asArray(query.data)
  const held = rows.filter((d) => d.status === 'HELD').reduce((t, d) => t + d.amount, 0)

  return (
    <div>
      <PageHeader title="Security deposits" description={`${formatINR(held)} currently held for tenants.`} />
      <SecurityAdjustRequests propertyId={propertyId} />
      <DataTable
        loading={query.isLoading}
        error={query.error}
        rows={rows}
        rowTo={(d) => `/tenants/${d.tenant?._id}`}
        emptyTitle="No deposits recorded"
        emptyDescription="Open a tenant and use the Deposit tab to record one."
        columns={[
          { key: 'tenant', header: 'Tenant', render: (d) => d.tenant?.name },
          { key: 'property', header: 'Property', phone: 'sub', render: (d) => d.property?.name },
          { key: 'amount', header: 'Deposit', phone: 'value', render: (d) => (securityToCome(d) ? `${formatINR(d.amount)} of ${formatINR(d.agreedAmount)}` : formatINR(d.amount)) },
          { key: 'receivedOn', header: 'Received', render: (d) => formatDate(d.receivedOn) },
          { key: 'status', header: 'Status', render: (d) => <Badge tone={d.status === 'HELD' ? 'warning' : 'success'}>{d.status === 'HELD' ? 'Held' : `Refunded ${formatINR(d.settlement?.refundAmount || 0)}`}</Badge> },
        ]}
      />
    </div>
  )
}

// Residents who are leaving and ask for their security to be adjusted.
function SecurityAdjustRequests({ propertyId }) {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['security-adjust-requests', propertyId], queryFn: () => depositApi.adjustRequests(propertyId ? { propertyId } : {}), retry: false })
  const done = () => { qc.invalidateQueries({ queryKey: ['security-adjust-requests'] }); qc.invalidateQueries({ queryKey: ['deposits'] }) }
  const approve = useMutation({ mutationFn: ({ id, keepSecurity }) => depositApi.approveAdjust(id, { keepSecurity }), onSuccess: () => { toast.success('Security adjusted.'); done() }, onError: (e) => toast.error(e.errors?.[0]?.message || e.message) })
  const decline = useMutation({ mutationFn: ({ id, reason }) => depositApi.declineAdjust(id, reason), onSuccess: () => { toast.success('Answer sent.'); done() }, onError: (e) => toast.error(e.errors?.[0]?.message || e.message) })
  const rows = asArray(query.data?.requests)
  if (!rows.length) return null
  return (
    <div className="mb-5 grid gap-3">
      {rows.map((r) => (
        <Card key={r._id} className="grid gap-2 border-brand/40 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-ink-950"><Link className="hover:text-brand" to={`/tenants/${r.tenant._id}`}>{r.tenant.name}</Link> asks to adjust the security</p>
            <Badge tone="warning">Waiting</Badge>
          </div>
          <p className="text-ink-600">{r.property?.name} · leaving {formatDate(r.tenant.expectedMoveOutDate)}</p>
          {r.message ? <p className="break-words rounded-lg bg-ink-50 p-2">{r.message}</p> : null}
          {r.preview ? (
            <p className="text-ink-600">
              Security {formatINR(r.preview.security)} · unpaid rent {formatINR(r.preview.unpaidRent)} ·{' '}
              {r.preview.forfeit ? <span className="text-danger">not refundable (short notice)</span> : <>refund {formatINR(r.preview.refund)}</>}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate({ id: r._id, keepSecurity: false })}>Accept and adjust</Button>
            {r.preview?.forfeit ? <Button size="sm" variant="secondary" loading={approve.isPending} onClick={() => approve.mutate({ id: r._id, keepSecurity: true })}>Accept and return security anyway</Button> : null}
            <Button size="sm" variant="ghost" onClick={() => { const reason = window.prompt('Why not? The resident will see this.'); if (reason?.trim().length >= 3) decline.mutate({ id: r._id, reason: reason.trim() }) }}>Say no</Button>
          </div>
        </Card>
      ))}
    </div>
  )
}
