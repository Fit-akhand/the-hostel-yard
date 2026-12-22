import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { residentApi } from '../../services/apis'
import { Button, Card, Field, Textarea } from '../ui'
import { Modal } from '../modals/Modal'
import { toast } from '../../store/toastStore'
import { formatDate } from '../../utils/format'

// A resident asks the owner to delete their account.
export function DeleteAccountCard() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['my-deletion-request'], queryFn: residentApi.deletionRequest, retry: false })
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const saved = (text) => (data) => { toast.success(text); setOpen(false); qc.setQueryData(['my-deletion-request'], data) }
  const fail = (e) => toast.error(e.errors?.[0]?.message || e.message)
  const ask = useMutation({ mutationFn: () => residentApi.askDeletion({ message: message.trim() || undefined }), onSuccess: saved('Request sent.'), onError: fail })
  const withdraw = useMutation({ mutationFn: (id) => residentApi.withdrawDeletion(id), onSuccess: saved('Request taken back.'), onError: fail })

  if (!query.data) return null
  const { request, movedOut } = query.data
  const waiting = request?.status === 'WAITING'
  return (
    <Card className="p-6">
      <h2 className="font-display text-xl text-ink-950">Delete my account</h2>
      {waiting ? (
        <>
          <p className="mt-2 text-sm text-ink-600">You asked on {formatDate(request.createdAt)}. {movedOut ? 'The owner will answer.' : 'It will be done after you move out.'}</p>
          <Button className="mt-4" variant="secondary" loading={withdraw.isPending} onClick={() => withdraw.mutate(request._id)}>Take back my request</Button>
        </>
      ) : (
        <>
          {request?.status === 'DECLINED' ? <p className="mt-2 text-sm text-warning">Your last request was declined: {request.reason}</p> : null}
          <p className="mt-2 text-sm text-ink-600">Removes your sign-in and profile picture after you move out. Rent, payment and agreement records stay. <Link to="/privacy" className="text-brand hover:underline">Privacy policy</Link></p>
          <Button className="mt-4" variant="secondary" onClick={() => setOpen(true)}>Ask to delete my account</Button>
        </>
      )}
      <Modal open={open} title="Delete my account?" onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" loading={ask.isPending} onClick={() => ask.mutate()}>Send request</Button></>}>
        <div className="grid gap-4">
          <p className="text-sm leading-6 text-ink-600">The owner gets your request. Once your account is deleted you can no longer sign in or see your receipts, so save the ones you need first.</p>
          <Field label="Message (optional)" hint="For example, if you also want your ID papers deleted."><Textarea rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        </div>
      </Modal>
    </Card>
  )
}
