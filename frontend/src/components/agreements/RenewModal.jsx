import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { agreementApi } from '../../services/apis'
import { Button, Field, Input } from '../ui'
import { Modal } from '../modals/Modal'
import { DocumentBody } from '../docs/DocumentView'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'

const shown = (key, value) => (value === null || value === '' ? 'none' : ['monthlyRent', 'deposit'].includes(key) ? formatINR(value) : String(value))
const message = (e) => e.errors?.[0]?.message || e.message

// Renewal asks one question: how many months? Everything else comes from the old agreement.
export function RenewModal({ tenant, months: asked, onClose }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [months, setMonths] = useState(String(asked || 11))
  const preview = useMutation({ mutationFn: (n) => agreementApi.previewRenewal(tenant._id, n) })
  const create = useMutation({
    mutationFn: () => agreementApi.renew(tenant._id, Number(preview.data.terms.durationMonths)),
    onSuccess: () => {
      toast.success('Renewal ready. Both now sign it.')
      ;['agreements-ending', 'extension-requests', 'onboarding', 'kyc'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      navigate(`/tenants/${tenant._id}/sign`)
    },
    onError: (e) => toast.error(message(e)),
  })
  // With the months already asked by the resident, the preview opens at once.
  useEffect(() => { if (asked) preview.mutate(asked) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const data = preview.data && String(preview.data.terms.durationMonths) === months ? preview.data : null
  const gaps = data?.gaps || []

  return (
    <Modal open wide title={`Renew agreement: ${tenant.name}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>{data ? <Button loading={create.isPending} disabled={Boolean(gaps.length)} onClick={() => create.mutate()}>Make it and sign</Button> : <Button loading={preview.isPending} disabled={!(Number(months) > 0)} onClick={() => preview.mutate(Number(months))}>Show agreement</Button>}</>}>
      <div className="grid gap-4">
        <Field label="How many months do you want to extend your agreement?" required>
          <Input type="number" min="1" max="60" step="1" value={months} onChange={(e) => setMonths(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); preview.mutate(Number(months)) } }} />
        </Field>
        {preview.isError ? <p className="text-sm text-danger" role="alert">{message(preview.error)} <Link className="underline" to={`/tenants/${tenant._id}/sign`}>Open the agreement screen</Link></p> : null}
        {data ? (
          <>
            <p className="text-sm text-ink-700">From <strong>{formatDate(data.terms.startDate)}</strong>, the day after the old one ends ({formatDate(data.previousEnd)}), for <strong>{data.terms.durationMonths} months</strong>.</p>
            {data.differences.length ? (
              <div className="rounded-xl border border-warning/50 p-3 text-sm">
                <p className="font-semibold text-ink-950">Different from the old agreement</p>
                <ul>{data.differences.map((d) => <li key={d.key}>{d.label}: {shown(d.key, d.before)} → <strong>{shown(d.key, d.after)}</strong></li>)}</ul>
              </div>
            ) : <p className="text-sm text-ink-600">Rent, room, bed and rent day are the same as before.</p>}
            {gaps.length ? <p className="text-sm text-warning" role="alert">Still missing: {gaps.map((g) => g.label).join(', ')}. Fill it on the resident’s page first.</p> : null}
            <div className="max-h-72 overflow-y-auto rounded-xl border border-line p-4"><DocumentBody body={data.body} /></div>
            <p className="text-xs text-ink-500">The end date changes only after both of you have signed.</p>
          </>
        ) : null}
      </div>
    </Modal>
  )
}
