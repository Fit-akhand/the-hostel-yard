import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileSpreadsheet } from 'lucide-react'
import { allocationApi, bedApi, propertyApi } from '../../services/apis'
import { Badge, Button, Card, Field, PageHeader, Select } from '../../components/ui'
import { DataTable } from '../../components/tables/DataTable'
import { readResidentSheet, residentTemplate } from '../../utils/residentSheet'
import { downloadXlsx } from '../../utils/xlsx'
import { toast } from '../../store/toastStore'
import { formatINR } from '../../utils/format'
import { asArray } from '../../utils/collections'
import { usePropertyStore } from '../../store/propertyStore'

const AT_ONCE = 10
const people = (n) => `${n} resident${n === 1 ? '' : 's'}`

export function ImportPage() {
  const qc = useQueryClient()
  const input = useRef(null)
  const current = usePropertyStore((s) => s.currentPropertyId)
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const list = asArray(properties.data)
  const [chosen, setChosen] = useState(current || '')
  const propertyId = chosen || (list.length === 1 ? list[0]._id : '')
  const property = list.find((p) => p._id === propertyId)
  const [sheet, setSheet] = useState(null) // { name, rows }
  const [checked, setChecked] = useState(null)
  const [saved, setSaved] = useState(null) // what became of each row, by its line
  const [finished, setFinished] = useState(false)

  const template = useMutation({
    mutationFn: () => bedApi.listByProperty({ propertyId, status: 'AVAILABLE' }),
    onSuccess: (beds) => {
      const vacant = asArray(beds).map((b) => ({ room: b.room?.roomNumber, bed: b.bedNumber })).filter((b) => b.room)
        .sort((a, b) => String(a.room).localeCompare(String(b.room), 'en', { numeric: true }) || String(a.bed).localeCompare(String(b.bed), 'en', { numeric: true }))
      if (!vacant.length) { toast.error('This property has no vacant bed. Add its rooms and beds first.'); return }
      downloadXlsx(`Residents ${property?.name || ''}`.trim(), residentTemplate(vacant))
    },
    onError: (e) => toast.error(e.message),
  })
  const clear = () => { setChecked(null); setSaved(null); setFinished(false) }
  const check = useMutation({
    mutationFn: async (file) => {
      clear()
      const rows = await readResidentSheet(file)
      setSheet({ name: file.name, rows })
      return allocationApi.checkImport({ propertyId, rows })
    },
    onSuccess: (data) => setChecked(data.rows),
    onError: () => setSheet(null),
  })
  // A few at a time, so that a lost connection never leaves the page without an answer for long.
  const save = useMutation({
    mutationFn: async () => {
      const good = new Set(checked.filter((r) => r.ok).map((r) => r.line))
      const rows = sheet.rows.filter((r) => good.has(r.line) && !saved?.[r.line]?.ok)
      let all = { ...saved }
      for (let i = 0; i < rows.length; i += AT_ONCE) {
        const answer = await allocationApi.saveImport({ propertyId, rows: rows.slice(i, i + AT_ONCE) })
        all = { ...all, ...Object.fromEntries(answer.rows.map((r) => [r.line, r])) }
        setSaved(all)
      }
    },
    onSuccess: () => setFinished(true),
    onSettled: () => { for (const key of ['room-map', 'rooms', 'beds', 'bed-options', 'properties', 'tenants', 'rent-dues', 'collectable', 'payments', 'dashboard', 'deposits', 'report']) qc.invalidateQueries({ queryKey: [key] }) },
  })

  const rows = asArray(checked).map((r) => ({ ...r, _id: r.line, ...(saved?.[r.line] || {}), saved: Boolean(saved?.[r.line]?.ok) }))
  const good = asArray(checked).filter((r) => r.ok)
  const added = rows.filter((r) => r.saved).length
  const total = (key) => good.reduce((sum, r) => sum + (r[key] || 0), 0)

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Add residents from Excel" description="For people who already live here. Nothing is saved until you have seen the mistakes and pressed Add." />
      <Card className="grid gap-5 p-5 sm:p-6">
        <Field label="Property" htmlFor="import-property">
          <Select id="import-property" value={propertyId} disabled={check.isPending || save.isPending} onChange={(e) => { setChosen(e.target.value); setSheet(null); clear() }}>
            <option value="">Select</option>
            {list.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <p className="font-medium text-ink-950">1. Get the sheet</p>
            <p className="text-sm text-ink-600">It already lists the vacant beds of this property. Its second page explains each column.</p>
            <div><Button variant="secondary" disabled={!propertyId} loading={template.isPending} onClick={() => template.mutate()}><Download size={16} /> Download sheet</Button></div>
          </div>
          <div className="grid content-start gap-2">
            <p className="font-medium text-ink-950">2. Fill it in and choose it</p>
            <p className="text-sm text-ink-600">Excel (.xlsx) or CSV, up to 300 residents.</p>
            <div>
              <input ref={input} type="file" accept=".xlsx,.csv" className="sr-only" aria-label="Choose the filled sheet" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) check.mutate(file) }} />
              <Button variant={sheet ? 'secondary' : 'primary'} disabled={!propertyId || save.isPending} loading={check.isPending} onClick={() => input.current?.click()}><FileSpreadsheet size={16} /> {sheet ? 'Choose another file' : 'Choose file'}</Button>
            </div>
          </div>
        </div>
        {check.error ? <p className="text-sm text-danger" role="alert">{check.error.message}</p> : null}
      </Card>

      {checked ? (
        <>
          <Card className="my-4 grid gap-3 p-5 sm:p-6">
            {finished ? (
              <>
                <p className="font-display text-lg text-ink-950">{people(added)} added</p>
                <p className="text-sm text-ink-600">{rows.length > added ? `${rows.length - added} not added: the reasons are below. Correct them in the sheet and choose it again; those already added are not added twice.` : 'Rent they have already paid is entered with Collect rent.'}</p>
                <div><Link to="/tenants"><Button>See the residents</Button></Link></div>
              </>
            ) : (
              <>
                <p className="font-display text-lg text-ink-950">{people(good.length)} can be added{rows.length > good.length ? `, ${rows.length - good.length} with mistakes` : ''}</p>
                {good.length ? <p className="text-sm text-ink-600">Rent bills to be made: {formatINR(total('due'))}. Security received: {formatINR(total('security'))}.</p> : null}
                {rows.length > good.length ? <p className="text-sm text-ink-600">Rows with a mistake are left out. To add them too, correct the sheet and choose it again.</p> : null}
                {save.error ? <p className="text-sm text-danger" role="alert">{save.error.message} {added} added so far. Press the button to go on.</p> : null}
                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled={!good.length} loading={save.isPending} onClick={() => save.mutate()}>Add {people(good.length - added)}</Button>
                  {save.isPending ? <span className="text-sm text-ink-600" role="status">{added} of {good.length} added. Keep this page open.</span> : null}
                </div>
              </>
            )}
          </Card>
          <DataTable
            rows={[...rows].sort((a, b) => Number(!a.problems.length) - Number(!b.problems.length) || a.line - b.line)}
            emptyTitle="No rows"
            columns={[
              { key: 'name', header: 'Name', render: (r) => r.name || '—' },
              { key: 'line', header: 'Row', render: (r) => r.line },
              { key: 'room', header: 'Room and bed', render: (r) => `${r.room || '—'} · ${r.bed || '—'}` },
              { key: 'due', header: 'Bills', render: (r) => (r.months ? `${r.months} month${r.months === 1 ? '' : 's'}, ${formatINR(r.due)}` : '—') },
              { key: 'ok', header: 'Result', phone: 'line', render: (r) => (r.problems.length ? <span className="text-sm text-danger">{r.problems.join(' ')}</span> : <Badge tone={r.saved ? 'success' : 'neutral'}>{r.saved ? 'Added' : 'Ready'}</Badge>) },
            ]}
          />
        </>
      ) : null}
    </div>
  )
}
