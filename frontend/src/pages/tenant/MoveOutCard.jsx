import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { residentApi } from '../../services/apis'
import { Button, Card, Field, Input, Textarea } from '../../components/ui'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { todayIndia } from '../../utils/dates'

const addMonthsText = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10) }

// Lets a resident give (or withdraw) their move-out notice.
export function MoveOutCard() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-tenancy'], queryFn: residentApi.tenancy })
  const [open, setOpen] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-tenancy'] })
  const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)

  const give = useMutation({
    mutationFn: () => residentApi.giveNotice({ expectedMoveOutDate: date, reason }),
    onSuccess: () => { toast.success('Your notice has been sent.'); setOpen(false); refresh() },
    onError: fail,
  })
  const withdraw = useMutation({
    mutationFn: residentApi.withdrawNotice,
    onSuccess: () => { toast.success('Notice withdrawn.'); setWithdrawOpen(false); refresh() },
    onError: fail,
  })

  if (!query.data) return null
  const { tenant, noticePeriodDays, earliestMoveOut, contactEmail } = query.data
  const agreementEndDate = tenant.agreementEndDate ? String(tenant.agreementEndDate).slice(0, 10) : ''
  if (tenant.status === 'LEFT') return null
  const earliest = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(earliestMoveOut))
  const short = date && date < earliest
  // The resident also writes to the management, so there is a record of why they are leaving.
  const mailTo = () => {
    const subject = `Move-out notice: ${tenant.name}`
    const body = `Hello,\n\nI would like to move out on ${date ? formatDate(date) : '[date]'}.\nReason: ${reason.trim() || '[please write your reason]'}\n\nThank you,\n${tenant.name}`
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(contactEmail || '')}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  }
  const ending = agreementEndDate && agreementEndDate <= `${addMonthsText(todayIndia(), 1)}`

  return (
    <Card className="mt-5 p-6">
      <h2 className="font-display text-xl text-ink-950">Moving out</h2>
      {tenant.status === 'NOTICE_PERIOD' ? (
        <>
          <p className="mt-2 text-sm text-ink-600">You are on notice. Move-out date: <strong className="text-ink-950">{formatDate(tenant.expectedMoveOutDate)}</strong> (notice given {formatDate(tenant.noticeDate)}).</p>
          {tenant.noticeGivenBy === 'TENANT'
            ? <Button className="mt-4" variant="secondary" onClick={() => setWithdrawOpen(true)}>I want to stay</Button>
            : <p className="mt-2 text-xs text-ink-500">The management recorded this notice. Ask them to change it.</p>}
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-600">The notice period is {noticePeriodDays} days. Your security is returned only if you give notice at least one month before you leave; with less notice it is not refundable.</p>
          {ending ? <p className="mt-2 text-sm text-warning">Your agreement ends on {formatDate(agreementEndDate)}. Please tell us why you are leaving by sending an email to the management.</p> : null}
          <Button className="mt-4" variant="secondary" onClick={() => { setDate(earliest); setOpen(true) }}>Give notice</Button>
        </>
      )}

      <Modal open={open} title="Give move-out notice" onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={give.isPending} disabled={!date || reason.trim().length < 5} onClick={() => give.mutate()}>Send notice</Button></>}>
        <div className="grid gap-4">
          <Field label="The day you will move out" required><Input type="date" min={todayIndia()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          {short ? <p className="text-sm text-danger">This is earlier than one month from today (earliest full-notice date: {formatDate(earliest)}). Your security will not be refundable.</p> : null}
          <Field label="Why are you leaving?" required hint="At least 5 letters."><Textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <a className="text-sm text-brand hover:underline" href={mailTo()} target="_blank" rel="noreferrer">Also send this as an email to the management (opens Gmail)</a>
        </div>
      </Modal>
      <ConfirmDialog open={withdrawOpen} title="Withdraw your notice?" description="You will keep your bed and rent continues as before." confirmLabel="Withdraw notice" loading={withdraw.isPending} onClose={() => setWithdrawOpen(false)} onConfirm={() => withdraw.mutate()} />
    </Card>
  )
}

// A resident who is leaving asks the management to adjust the security against rent and dues.
export function SecurityAdjustCard() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-security-adjust'], queryFn: residentApi.securityAdjust })
  const [message, setMessage] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-security-adjust'] })
  const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
  const ask = useMutation({ mutationFn: () => residentApi.askSecurityAdjust({ message: message.trim() || undefined }), onSuccess: () => { toast.success('Request sent to the management.'); setMessage(''); refresh() }, onError: fail })
  const withdraw = useMutation({ mutationFn: (id) => residentApi.withdrawSecurityAdjust(id), onSuccess: () => { toast.success('Request taken back.'); refresh() }, onError: fail })
  const data = query.data
  if (!data || (!data.canAsk && !data.request)) return null
  const { request, preview } = data
  const waiting = request?.status === 'WAITING'
  return (
    <Card className="mt-5 p-6">
      <h2 className="font-display text-xl text-ink-950">My security</h2>
      {preview ? (
        <div className="mt-3 divide-y divide-line rounded-xl border border-line px-4 text-sm">
          <div className="flex justify-between py-2"><span className="text-ink-600">Security paid</span><span>{formatINR(preview.security)}</span></div>
          {preview.unpaidRent > 0 ? <div className="flex justify-between py-2"><span className="text-ink-600">Unpaid rent adjusted</span><span>− {formatINR(preview.rentAdjusted)}</span></div> : null}
          {preview.forfeit
            ? <div className="flex justify-between py-2"><span className="text-danger">Not refundable (short notice)</span><span className="text-danger">{formatINR(preview.forfeited)}</span></div>
            : <div className="flex justify-between py-2 font-semibold"><span>You get back</span><span>{formatINR(preview.refund)}</span></div>}
        </div>
      ) : null}
      {waiting ? (
        <>
          <p className="mt-3 text-sm text-ink-600">Your request is with the management. They will answer soon.</p>
          <Button className="mt-3" variant="secondary" loading={withdraw.isPending} onClick={() => withdraw.mutate(request._id)}>Take back request</Button>
        </>
      ) : request?.status === 'DECLINED' ? (
        <p className="mt-3 text-sm text-danger">The management said no: {request.reason}</p>
      ) : request?.status === 'APPROVED' ? (
        <p className="mt-3 text-sm text-success">Your security has been settled.</p>
      ) : null}
      {data.canAsk ? (
        <div className="mt-4 grid gap-3">
          <Field label="Message (optional)"><Textarea rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
          <div><Button loading={ask.isPending} onClick={() => ask.mutate()}>Apply to adjust my security</Button></div>
        </div>
      ) : data.why && !request ? <p className="mt-3 text-sm text-ink-600">{data.why}</p> : null}
    </Card>
  )
}
