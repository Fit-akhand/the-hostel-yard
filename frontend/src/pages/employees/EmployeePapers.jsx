import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileText, UserRound } from 'lucide-react'
import { employeeApi } from '../../services/apis'
import { Button, Card, Field, Input, Select } from '../../components/ui'
import { Modal } from '../../components/modals/Modal'
import { PhotoButton } from '../../components/camera/PhotoButton'
import { PrivateFileLink, PrivateImage } from '../../components/docs/PrivateFile'
import { compressImage } from '../../utils/imageCompress'
import { formatDate } from '../../utils/format'
import { toast } from '../../store/toastStore'

const KINDS = [['AADHAAR_FRONT', 'Aadhaar card, front'], ['AADHAAR_BACK', 'Aadhaar card, back'], ['PAN', 'PAN card'], ['POLICE', 'Police verification']]

export function EmployeePhoto({ employee, className = 'h-20 w-20' }) {
  const look = `${className} shrink-0 rounded-2xl border border-line`
  return employee.hasPhoto
    ? <PrivateImage src={employeeApi.photoUrl(employee._id, employee.updatedAt)} alt={`Photo of ${employee.name}`} className={`${look} object-cover`} />
    : <span className={`${look} grid place-items-center bg-ink-50 text-ink-400`}><UserRound size={30} aria-hidden="true" /></span>
}

// Click a photo now or choose a file from the phone.
function Choose({ label, title, accept = 'image/*,application/pdf', busy, disabled, onFile }) {
  const input = useRef(null)
  return (
    <div className="flex flex-wrap gap-2">
      <PhotoButton label="Click photo" title={title} variant="secondary" disabled={busy || disabled} onPhoto={onFile} />
      <input ref={input} type="file" accept={accept} className="sr-only" aria-label={`Choose: ${title}`} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(file) }} />
      <Button type="button" size="sm" variant="secondary" loading={busy} disabled={disabled} onClick={() => input.current?.click()}>{label}</Button>
    </div>
  )
}

// Photo, Aadhaar and other documents. Each is saved as soon as it is chosen.
export function EmployeePapers({ employee }) {
  const id = employee._id
  const qc = useQueryClient()
  const [other, setOther] = useState('')
  const [removing, setRemoving] = useState(null)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['employee', id] }); qc.invalidateQueries({ queryKey: ['employees'] }) }
  const act = useMutation({
    mutationFn: async ({ kind, file, label, remove }) => {
      if (remove) return remove === 'PHOTO' ? employeeApi.removePhoto(id) : employeeApi.removeDocument(id, remove)
      const small = await compressImage(file)
      return kind === 'PHOTO' ? employeeApi.setPhoto(id, small) : employeeApi.addDocument(id, small, kind, label)
    },
    onSuccess: (_, v) => { toast.success(v.remove ? 'Removed.' : 'Saved.'); setRemoving(null); if (v.kind === 'OTHER') setOther(''); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const busy = (kind) => act.isPending && act.variables?.kind === kind
  const saved = (kind) => employee.documents.find((d) => d.kind === kind)
  const row = (doc) => (
    <span className="flex flex-wrap items-center gap-3 text-sm">
      <PrivateFileLink href={employeeApi.documentUrl(id, doc._id)} className="inline-flex min-h-11 items-center font-semibold text-brand hover:underline">Open</PrivateFileLink>
      <button type="button" className="min-h-11 cursor-pointer font-medium text-danger hover:underline" onClick={() => setRemoving({ id: doc._id, name: doc.name })}>Remove</button>
      {doc.uploadedAt ? <span className="text-xs text-ink-600">Added {formatDate(doc.uploadedAt)}</span> : null}
    </span>
  )
  return (
    <Card className="grid gap-5 p-5 sm:p-6">
      <div>
        <h2 className="mb-3 font-display text-xl text-ink-950">Photo</h2>
        <div className="flex flex-wrap items-center gap-4">
          <EmployeePhoto employee={employee} className="h-24 w-24" />
          <div className="grid gap-2">
            <Choose title="Photo of the employee" label={employee.hasPhoto ? 'Change photo' : 'Choose photo'} accept="image/*" busy={busy('PHOTO')} disabled={act.isPending} onFile={(file) => act.mutate({ kind: 'PHOTO', file })} />
            {employee.hasPhoto ? <button type="button" className="min-h-11 w-fit cursor-pointer text-sm font-medium text-danger hover:underline" onClick={() => setRemoving({ id: 'PHOTO', name: 'the photo' })}>Remove photo</button> : null}
          </div>
        </div>
      </div>
      <div>
        <h2 className="font-display text-xl text-ink-950">Aadhaar card and documents</h2>
        <p className="mb-2 text-xs text-ink-600">Photo or PDF, up to 4 MB. Only the owner and managers who manage the team can open them.</p>
        <ul className="divide-y divide-line">
          {KINDS.map(([kind, name]) => {
            const doc = saved(kind)
            return (
              <li key={kind} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <div><p className="font-medium text-ink-950">{name}</p>{doc ? row(doc) : <p className="text-sm text-ink-600">Not added</p>}</div>
                <Choose title={name} label={doc ? 'Replace' : 'Choose file'} busy={busy(kind)} disabled={act.isPending} onFile={(file) => act.mutate({ kind, file })} />
              </li>
            )
          })}
          {employee.documents.filter((d) => d.kind === 'OTHER').map((doc) => <li key={doc._id} className="py-3"><p className="font-medium text-ink-950">{doc.name}</p>{row(doc)}</li>)}
          <li className="grid gap-2 py-3">
            <Field label="Another document" hint="Write its name, then add the file."><Input value={other} onChange={(e) => setOther(e.target.value)} maxLength={60} placeholder="e.g. Bank passbook, Joining letter" /></Field>
            <Choose title={other || 'Another document'} label="Choose file" busy={busy('OTHER')} disabled={act.isPending || !other.trim()} onFile={(file) => act.mutate({ kind: 'OTHER', file, label: other.trim() })} />
          </li>
        </ul>
      </div>
      <Modal open={Boolean(removing)} title="Remove?" onClose={() => setRemoving(null)} footer={<><Button variant="secondary" onClick={() => setRemoving(null)}>Keep</Button><Button variant="danger" loading={act.isPending} onClick={() => act.mutate({ remove: removing.id })}>Remove</Button></>}>
        <p className="text-sm text-ink-700">{removing?.name} of {employee.name} will be deleted. It cannot be brought back.</p>
      </Modal>
    </Card>
  )
}

const Fact = ({ label, value }) => <div><p className="text-xs text-ink-600">{label}</p><p className="break-words text-sm font-medium text-ink-950">{value || '—'}</p></div>

// The same details to read, on the employee's own page.
export function EmployeeDetails({ employee: e, idTypes }) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 font-display text-xl text-ink-950">Details and documents</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <Fact label="Mobile number" value={e.phone} />
        <Fact label="Date of birth" value={e.dateOfBirth ? formatDate(e.dateOfBirth) : ''} />
        <Fact label="ID" value={e.idType ? `${idTypes[e.idType]}${e.idLast4 ? `, ending ${e.idLast4}` : ''}` : ''} />
        <Fact label="Family contact" value={[e.emergencyName, e.emergencyPhone].filter(Boolean).join(', ')} />
        <Fact label="Address" value={e.address} />
        <Fact label="Notes" value={e.notes} />
      </div>
      <div className="mt-4 flex flex-wrap gap-x-5 border-t border-line pt-2">
        {e.documents.length ? e.documents.map((d) => <PrivateFileLink key={d._id} href={employeeApi.documentUrl(e._id, d._id)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand hover:underline"><FileText size={15} aria-hidden="true" /> {d.name}</PrivateFileLink>) : <p className="py-2 text-sm text-ink-600">No documents added yet. Press Edit to add them.</p>}
      </div>
    </Card>
  )
}

export function IdFields({ form, set, last4, idTypes }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="ID type"><Select value={form.idType} onChange={set('idType')}><option value="">Choose…</option>{Object.entries(idTypes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <Field label={form.idType === 'AADHAAR' ? 'Aadhaar number' : 'ID number'} hint={last4 ? `Saved: ending ${last4}. Type again only to change it.` : 'Only the last 4 characters are stored.'}><Input value={form.idNumber} onChange={set('idNumber')} disabled={!form.idType} minLength={4} maxLength={30} autoComplete="off" inputMode={form.idType === 'AADHAAR' ? 'numeric' : undefined} /></Field>
    </div>
  )
}
