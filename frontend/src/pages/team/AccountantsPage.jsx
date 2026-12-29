import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { accountantApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, TableSkeleton } from '../../components/ui'
import { InviteShare } from '../../components/ui/InviteShare'
import { ConfirmDialog, Modal } from '../../components/modals/Modal'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { formatDate, formatDateTime } from '../../utils/format'
import { asArray } from '../../utils/collections'

const STATUS = { INVITED: ['Not joined yet', 'warning'], ACTIVE: ['Active', 'success'], SUSPENDED: ['Switched off', 'danger'] }
const problem = (e) => toast.error(e.errors?.[0]?.message || e.message)

function PropertyChoice({ value, onChange }) {
  const query = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-[13px] font-semibold text-ink-800">Properties they check</legend>
      {asArray(query.data).filter((p) => p.status !== 'INACTIVE').map((p) => (
        <label key={p._id} className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line px-3.5 py-3 text-sm text-ink-950">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={value.includes(p._id)} onChange={(e) => onChange(e.target.checked ? [...value, p._id] : value.filter((x) => x !== p._id))} />
          {p.name}
        </label>
      ))}
    </fieldset>
  )
}

function AddForm({ onClose, onMade }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', propertyIds: [] })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const save = useMutation({ mutationFn: () => accountantApi.add(form), onSuccess: onMade, onError: problem })
  return (
    <Modal open title="Add accountant" onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Name" htmlFor="acc-name" required><Input id="acc-name" value={form.name} onChange={set('name')} minLength={2} maxLength={100} required /></Field>
        <Field label="Mobile number" htmlFor="acc-phone" required hint="They sign in with this number."><Input id="acc-phone" type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} maxLength={16} required /></Field>
        <Field label="E-mail (optional)" htmlFor="acc-email" hint="Needed only if they want to reset the password themselves."><Input id="acc-email" type="email" value={form.email} onChange={set('email')} /></Field>
        <PropertyChoice value={form.propertyIds} onChange={(propertyIds) => setForm({ ...form, propertyIds })} />
        <Button type="submit" loading={save.isPending} disabled={!form.propertyIds.length}>Make the invite link</Button>
      </form>
    </Modal>
  )
}

function EditProperties({ person, onClose, onSaved }) {
  const [propertyIds, setPropertyIds] = useState(person.properties.map((p) => p._id))
  const save = useMutation({ mutationFn: () => accountantApi.setProperties(person._id, propertyIds), onSuccess: () => { toast.success('Saved.'); onSaved(); onClose() }, onError: problem })
  return (
    <Modal open title={person.name} onClose={onClose}>
      <div className="grid gap-4">
        <PropertyChoice value={propertyIds} onChange={setPropertyIds} />
        <Button loading={save.isPending} disabled={!propertyIds.length} onClick={() => save.mutate()}>Save</Button>
      </div>
    </Modal>
  )
}

export function AccountantsPage() {
  const user = useAuthStore((s) => s.user)
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['accountants'], queryFn: accountantApi.list })
  const [open, setOpen] = useState(null) // { kind, person }
  const [shared, setShared] = useState(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['accountants'] })
  const made = (data) => { setOpen(null); setShared(data); refresh() }
  const link = useMutation({ mutationFn: accountantApi.link, onSuccess: made, onError: problem })
  const act = useMutation({
    mutationFn: ({ kind, person }) => (kind === 'remove' ? accountantApi.remove(person._id) : accountantApi.setActive(person._id, kind === 'on')),
    onSuccess: (_d, { kind }) => { toast.success(kind === 'remove' ? 'Invitation removed.' : kind === 'on' ? 'Login switched on.' : 'Login switched off.'); setOpen(null); refresh() },
    onError: problem,
  })
  const people = asArray(query.data)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Accountants" description="They check expenses and cash and ask questions. They cannot change an amount, and do not see residents’ IDs, agreements or settings." actions={<Button onClick={() => setOpen({ kind: 'add' })}><Plus size={16} aria-hidden="true" /> Add accountant</Button>} />
      {query.isLoading ? <TableSkeleton rows={2} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {query.data && !people.length ? <EmptyState title="No accountant yet" description="Add one with their name, mobile number and the properties they should check." /> : null}
      <div className="grid gap-3">
        {people.map((p) => (
          <Card key={p._id} className="grid gap-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-ink-950">{p.name}</p>
                <p className="text-sm text-ink-600">{p.phone}{p.email ? ` · ${p.email}` : ''}</p>
              </div>
              <Badge tone={STATUS[p.status][1]}>{STATUS[p.status][0]}</Badge>
            </div>
            <p className="text-sm text-ink-800">{p.properties.map((x) => x.name).join(', ')}</p>
            <p className="text-xs text-ink-600">{p.joined ? (p.lastLoginAt ? `Last signed in ${formatDateTime(p.lastLoginAt)}` : 'Has not signed in yet') : p.linkExpiresAt ? `The link works until ${formatDate(p.linkExpiresAt)}` : ''}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setOpen({ kind: 'properties', person: p })}>Properties</Button>
              {p.status !== 'SUSPENDED' ? <Button size="sm" variant="secondary" loading={link.isPending && link.variables === p._id} onClick={() => link.mutate(p._id)}>{p.joined ? 'New password link' : 'Send link again'}</Button> : null}
              {p.joined
                ? <Button size="sm" variant="ghost" onClick={() => setOpen({ kind: p.status === 'ACTIVE' ? 'off' : 'on', person: p })}>{p.status === 'ACTIVE' ? 'Switch off' : 'Switch on'}</Button>
                : <Button size="sm" variant="ghost" onClick={() => setOpen({ kind: 'remove', person: p })}>Remove</Button>}
            </div>
          </Card>
        ))}
      </div>
      {open?.kind === 'add' ? <AddForm onClose={() => setOpen(null)} onMade={made} /> : null}
      {open?.kind === 'properties' ? <EditProperties person={open.person} onClose={() => setOpen(null)} onSaved={refresh} /> : null}
      <ConfirmDialog
        open={['off', 'on', 'remove'].includes(open?.kind)}
        title={open?.kind === 'off' ? `Switch off ${open.person.name}’s login?` : open?.kind === 'on' ? `Switch on ${open.person.name}’s login?` : `Remove the invitation for ${open?.person?.name || ''}?`}
        description={open?.kind === 'off' ? 'They are signed out everywhere at once. What they checked stays.' : open?.kind === 'on' ? 'They can sign in again with their old password.' : 'The link stops working.'}
        onClose={() => setOpen(null)} onConfirm={() => act.mutate(open)} loading={act.isPending}
      />
      <Modal open={Boolean(shared)} onClose={() => setShared(null)} title={shared?.accountant.joined ? `New password for ${shared.accountant.name}` : `Invite ${shared?.accountant.name || ''}`}>
        {shared ? <InviteShare link={shared.invitationLink} name={shared.accountant.name} phone={shared.accountant.phone} role="an accountant" property={shared.propertyNames} inviter={user?.name} /> : null}
      </Modal>
    </div>
  )
}
