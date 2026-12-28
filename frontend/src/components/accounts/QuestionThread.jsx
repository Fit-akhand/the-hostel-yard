import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { accountsApi } from '../../services/apis'
import { Badge, Button, Field, Textarea } from '../ui'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { isOwnerRole } from '../../config/authz'
import { ROLES } from '../../config/permissions'
import { formatDateTime } from '../../utils/format'

const STATE = { OPEN: ['Waiting for an answer', 'warning'], ANSWERED: ['Answered', 'info'], CLOSED: ['Settled', 'success'] }

export const useAccountsRefresh = () => {
  const qc = useQueryClient()
  return () => ['accounts', 'expense', 'cash'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
}

// Writing a question or an answer.
export function WriteBox({ id, label, button, onSend, onDone }) {
  const [text, setText] = useState('')
  const refresh = useAccountsRefresh()
  const send = useMutation({
    mutationFn: () => onSend(text.trim()),
    onSuccess: () => { toast.success('Sent.'); setText(''); refresh(); onDone?.() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); send.mutate() }}>
      <Field label={label} htmlFor={id}><Textarea id={id} rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={send.isPending} disabled={text.trim().length < 3}>{button}</Button>
        {onDone ? <Button size="sm" variant="secondary" onClick={onDone}>Cancel</Button> : null}
      </div>
    </form>
  )
}

// One question with everything said about it. The accountant or the owner settles it.
export function QuestionThread({ question: q }) {
  const user = useAuthStore((s) => s.user)
  const refresh = useAccountsRefresh()
  const accountant = user?.role === ROLES.ACCOUNTANT
  const close = useMutation({
    mutationFn: () => accountsApi.closeQuestion(q._id),
    onSuccess: () => { toast.success('Settled.'); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const [label, tone] = STATE[q.status]
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-ink-600"><Badge tone={tone}>{label}</Badge><span>For {q.toName || 'the owner'}</span></div>
      <ul className="grid gap-2">
        {q.messages.map((m, i) => (
          <li key={i} className="rounded-xl bg-ink-50 px-3.5 py-2.5">
            <p className="whitespace-pre-wrap break-words text-sm text-ink-950">{m.text}</p>
            <p className="mt-1 text-xs text-ink-600">{m.byName} · {formatDateTime(m.at)}</p>
          </li>
        ))}
      </ul>
      {q.status === 'CLOSED' ? <p className="text-sm text-ink-600">Settled by {q.closedByName} · {formatDateTime(q.closedAt)}</p> : (
        <>
          <WriteBox id={`answer-${q._id}`} label={accountant ? 'Ask more' : 'Your answer'} button="Send" onSend={(text) => accountsApi.answer(q._id, { text })} />
          {accountant || isOwnerRole(user?.role) ? <div><Button size="sm" variant="secondary" loading={close.isPending} onClick={() => close.mutate()}>Mark as settled</Button></div> : null}
        </>
      )}
    </div>
  )
}

// On an expense, for the manager and the owner: what the accountant said about it.
export function AccountNote({ account }) {
  if (!account || (!account.checked && !account.changedAfterCheck && !account.questions.length)) return null
  return (
    <div className="grid gap-4">
      {account.checked ? <p className="text-sm text-success">✓ Checked by {account.checked.byName} · {formatDateTime(account.checked.at)}</p> : null}
      {account.changedAfterCheck ? <p className="text-sm text-warning">Changed after the accountant checked it. It will be checked again.</p> : null}
      {account.questions.map((q) => <QuestionThread key={q._id} question={q} />)}
    </div>
  )
}
