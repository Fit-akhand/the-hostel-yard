import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { checklistApi } from '../../services/apis'
import { Button, Card, Input, PageHeader, Select } from '../../components/ui'
import { ChecklistItems, ChecklistPhoto, CONDITION } from '../../components/people/ChecklistView'
import { PhotoSource } from '../../components/people/PhotoSource'
import { compressImage } from '../../utils/imageCompress'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR } from '../../utils/format'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'
import { useAuthStore } from '../../store/authStore'

let keys = 0
const fresh = (name = '') => ({ key: `new-${keys++}`, name, count: 1, condition: '', note: '', cut: '' })
const rowsOf = (data, stage) =>
  data.checklist?.items.length
    ? data.checklist.items.map((i) => ({ key: i._id, _id: i._id, name: i.name, count: i.count, condition: i[stage].condition || '', note: i[stage].note, cut: i[stage].cut || '' }))
    : data.defaults.map(fresh)

// The list being filled in, for one of the two moments. A photo needs a saved item, so the list is saved first.
function ListForm({ data, stage, onSaved }) {
  const tenantId = data.tenant._id
  const list = data.checklist
  const moveIn = stage === 'moveIn'
  const [rows, setRows] = useState(() => rowsOf(data, stage))
  const [dirty, setDirty] = useState(false)
  const set = (key, change) => { setDirty(true); setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r))) }

  const store = (finish) => checklistApi.save(tenantId, stage, {
    finish,
    items: rows.map(({ _id, name, count, condition, note, cut }) => ({
      ...(_id ? { _id } : {}), condition: condition || null, note: note.trim(),
      ...(moveIn ? { name: name.trim(), count: Number(count) || 1 } : { cut: Math.round(Number(cut) || 0) }),
    })),
  })
  const took = (saved) => { setRows(rowsOf(saved, stage)); setDirty(false); onSaved(saved) }
  const save = useMutation({ mutationFn: store, onSuccess: (saved, finish) => { toast.success(finish ? 'List finished.' : 'Saved.'); took(saved) }, onError: (e) => toast.error(e.message) })
  const photo = useMutation({
    mutationFn: async ({ index, file }) => {
      const now = dirty || !rows[index]._id ? await store(false) : data
      took(now)
      return checklistApi.addPhoto(tenantId, stage, now.checklist.items[index]._id, await compressImage(file))
    },
    onSuccess: took, onError: (e) => toast.error(e.message),
  })
  const busy = save.isPending || photo.isPending
  const unnamed = rows.some((r) => r.name.trim().length < 2)
  const unchecked = rows.filter((r) => !r.condition).length
  const cuts = rows.reduce((sum, r) => sum + (Number(r.cut) || 0), 0)
  const done = Boolean(list?.[`${stage}Done`].at)

  return (
    <Card className="p-4 sm:p-6">
      <ul className="divide-y divide-line">
        {rows.map((r, index) => {
          const item = list?.items.find((i) => i._id === r._id)
          return (
            <li key={r.key} className="grid gap-3 py-4 first:pt-0">
              {moveIn ? (
                <div className="grid grid-cols-[1fr_4.5rem_auto] gap-2">
                  <Input aria-label="Item" placeholder="Item" maxLength={60} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} />
                  <Input aria-label={`How many: ${r.name}`} type="number" min="1" max="50" value={r.count} onChange={(e) => set(r.key, { count: e.target.value })} />
                  <Button variant="ghost" aria-label={`Remove ${r.name || 'item'}`} disabled={busy} onClick={() => { setDirty(true); setRows(rows.filter((x) => x.key !== r.key)) }}><Trash2 size={16} /></Button>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-ink-950">{r.name}{r.count > 1 ? ` × ${r.count}` : ''}</p>
                    <p className="text-sm text-ink-600">At move-in: {CONDITION[item.moveIn.condition]?.[0]}{item.moveIn.note ? `, ${item.moveIn.note}` : ''}</p>
                  </div>
                  <ChecklistPhoto tenantId={tenantId} stage="moveIn" item={item} version={list.moveInDone.at} />
                </div>
              )}
              <div className="flex flex-wrap gap-2" role="group" aria-label={`Condition of ${r.name}`}>
                {Object.entries(CONDITION).map(([key, [label]]) => (
                  <Button key={key} size="sm" variant={r.condition === key ? 'primary' : 'secondary'} aria-pressed={r.condition === key} onClick={() => set(r.key, { condition: key })}>{label}</Button>
                ))}
              </div>
              <div className={moveIn ? '' : 'grid gap-2 sm:grid-cols-[1fr_11rem]'}>
                <Input aria-label={`Note about ${r.name}`} placeholder="Note (optional)" maxLength={300} value={r.note} onChange={(e) => set(r.key, { note: e.target.value })} />
                {moveIn ? null : <Input aria-label={`Take from security for ${r.name}`} type="number" min="0" placeholder="₹ from security" value={r.cut} onChange={(e) => set(r.key, { cut: e.target.value })} />}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {item ? <ChecklistPhoto tenantId={tenantId} stage={stage} item={item} version={`${list[`${stage}Done`].at || ''}${photo.submittedAt || ''}`} /> : null}
                <PhotoSource title={`Photo of ${r.name || 'the item'}`} disabled={busy || unnamed} onPhoto={(file) => photo.mutate({ index, file })} />
                {photo.isPending && photo.variables?.index === index ? <span className="text-sm text-ink-600">Adding…</span> : null}
              </div>
            </li>
          )
        })}
      </ul>
      {moveIn ? <Button size="sm" variant="secondary" className="mt-2" disabled={rows.length >= 40} onClick={() => { setDirty(true); setRows([...rows, fresh()]) }}><Plus size={15} /> Add item</Button> : null}
      <div className="mt-5 grid gap-3 border-t border-line pt-4">
        {moveIn ? null : <p className="text-sm font-medium text-ink-950">From the security: {formatINR(cuts)}</p>}
        {unchecked ? <p className="text-sm text-ink-600">Choose the condition of {unchecked} more item{unchecked === 1 ? '' : 's'} to finish.</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button loading={save.isPending && save.variables} disabled={busy || unnamed || unchecked > 0 || !rows.length || (done && !dirty)} onClick={() => save.mutate(true)}>{done ? 'Save changes' : moveIn ? 'Finish and show the resident' : 'Finish the move-out list'}</Button>
          {done ? null : <Button variant="secondary" loading={save.isPending && !save.variables} disabled={busy || unnamed || !dirty} onClick={() => save.mutate(false)}>Save for later</Button>}
        </div>
      </div>
    </Card>
  )
}

export function ChecklistPage() {
  const { tenantId } = useParams()
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const query = useQuery({ queryKey: ['checklist', tenantId], queryFn: () => checklistApi.get(tenantId), refetchOnWindowFocus: false })
  const [editing, setEditing] = useState(null)
  const data = query.data
  const list = data?.checklist
  const mayEdit = can(user, PERMISSIONS.EDIT_TENANTS)
  const leaving = data && data.tenant.status !== 'ACTIVE'

  // Opens what is left to do; a finished list is shown, and changed only when asked.
  const next = !data || !mayEdit ? null : !list?.moveInDone.at ? 'moveIn' : leaving && !list.moveOutDone.at ? 'moveOut' : null
  useEffect(() => { setEditing(next) }, [next])

  if (query.isLoading) return <p className="text-sm text-ink-600">Loading…</p>
  if (!data) return <p className="text-sm text-danger">{query.error?.message}</p>
  const saved = (fresh) => { qc.setQueryData(['checklist', tenantId], fresh); if (editing && fresh.checklist[`${editing}Done`].at) setEditing(null) }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={`Room list: ${data.tenant.name}`}
        description={editing === 'moveOut' ? 'Check the same things again. What you enter as “from security” is carried to the settlement.' : 'What is in the room when the resident comes, with photos. It is checked again when they leave.'}
        breadcrumb={<Link to={`/tenants/${tenantId}`} className="hover:text-brand">{data.tenant.name}</Link>}
      />
      {list?.residentNote ? <p className="mb-4 rounded-xl border border-warning/40 bg-warning-bg p-3.5 text-sm text-ink-950">The resident says: “{list.residentNote}”</p> : null}
      {editing ? <ListForm key={editing} data={data} stage={editing} onSaved={saved} /> : list?.moveInDone.at ? (
        <Card className="p-5 sm:p-6">
          <p className="text-sm text-ink-600">
            Move-in list finished on {formatDate(list.moveInDone.at)} by {list.moveInDone.byName}. {list.agreedAt ? `The resident agreed on ${formatDate(list.agreedAt)}.` : 'The resident has not agreed yet.'}
            {list.moveOutDone.at ? ` Checked again on ${formatDate(list.moveOutDone.at)} by ${list.moveOutDone.byName}.` : ''}
          </p>
          <div className="mt-2"><ChecklistItems tenantId={tenantId} checklist={list} /></div>
          {list.moveOutDone.at ? <p className="mt-2 font-medium text-ink-950">From the security: {formatINR(list.cuts)}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {mayEdit && !list.agreedAt && !list.moveOutDone.at ? <Button variant="secondary" onClick={() => setEditing('moveIn')}>Change the move-in list</Button> : null}
            {mayEdit && list.moveOutDone.at ? <Button variant="secondary" onClick={() => setEditing('moveOut')}>Change the move-out list</Button> : null}
            {mayEdit && list.moveOutDone.at ? <Link to={`/tenants/${tenantId}/settlement`}><Button>Settle the security</Button></Link> : null}
          </div>
          {!leaving ? <p className="mt-3 text-sm text-ink-600">The move-out list opens once the notice period starts.</p> : null}
        </Card>
      ) : <Card className="p-6 text-sm text-ink-600">No list has been made for this resident.</Card>}
      {editing && list?.[`${editing}Done`].at ? <Button className="mt-3" variant="ghost" onClick={() => setEditing(null)}>Back without saving</Button> : null}
    </div>
  )
}
