import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { paymentSettingsApi, propertyApi } from '../../services/apis'
import { Button, Card, ErrorState, Field, Input, PageHeader, Select, TableSkeleton, Textarea } from '../../components/ui'
import { BankDetails } from '../../components/money/BankDetails'
import { toast } from '../../store/toastStore'
import { useAuthStore } from '../../store/authStore'
import { usePropertyStore } from '../../store/propertyStore'
import { isOwnerRole } from '../../config/authz'
import { asArray } from '../../utils/collections'
import { compressImage } from '../../utils/imageCompress'
import { formatDateTime } from '../../utils/format'

const BANK = { holder: '', accountNumber: '', ifsc: '', bankName: '' }
const blank = { upiId: '', accountName: '', qrImageUrl: '', paymentInstructions: '', isEnabled: true, bank: BANK, repeat: '' }
const fromSettings = (s) => ({
  upiId: s.upiId || '', accountName: s.accountName || '', qrImageUrl: s.qrImageUrl || '', paymentInstructions: s.paymentInstructions || '', isEnabled: s.isEnabled !== false,
  bank: Object.fromEntries(Object.keys(BANK).map((k) => [k, s.bank?.[k] || ''])), repeat: s.bank?.accountNumber || '',
})
const FIELD_NAMES = {
  upiId: 'UPI ID', accountName: 'account name', qrImageUrl: 'QR link', qrImageData: 'QR picture', paymentInstructions: 'instructions', isEnabled: 'on or off',
  'bank.holder': 'account holder', 'bank.accountNumber': 'account number', 'bank.ifsc': 'IFSC', 'bank.bankName': 'bank name',
}

export function PaymentSettingsPage() {
  const user = useAuthStore((s) => s.user)
  const owner = isOwnerRole(user?.role)
  const qc = useQueryClient()
  const properties = useQuery({ queryKey: ['properties'], queryFn: propertyApi.list })
  const current = usePropertyStore((s) => s.currentPropertyId)
  const [chosen, setChosen] = useState('')
  useEffect(() => setChosen(''), [current])
  const propertyId = chosen || current || ''
  const settings = useQuery({ queryKey: ['payment-settings', propertyId], queryFn: () => paymentSettingsApi.get(propertyId), enabled: Boolean(propertyId), retry: false })
  const history = useQuery({ queryKey: ['payment-history', propertyId], queryFn: () => paymentSettingsApi.history(propertyId), enabled: owner && Boolean(propertyId) })
  const [form, setForm] = useState(blank)
  const saved = settings.isError ? null : settings.data
  useEffect(() => { setForm(saved ? fromSettings(saved) : blank) }, [saved, propertyId])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['payment-settings'] })
    qc.invalidateQueries({ queryKey: ['payment-history'] })
    qc.invalidateQueries({ queryKey: ['booking-upi'] })
  }
  const hasBank = Object.values(form.bank).some((v) => v.trim())
  const mismatch = hasBank && form.repeat && form.repeat.replace(/\s/g, '') !== form.bank.accountNumber.replace(/\s/g, '')
  const save = useMutation({
    mutationFn: () => {
      const { repeat: _repeat, bank, ...rest } = form
      const body = { ...rest, bank: hasBank ? bank : null }
      return saved ? paymentSettingsApi.update(propertyId, body) : paymentSettingsApi.create(propertyId, body)
    },
    onSuccess: () => { toast.success('Payment details saved.'); refresh() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const useForAll = useMutation({
    mutationFn: () => paymentSettingsApi.applyToAll(propertyId),
    onSuccess: (r) => { toast.success(`Copied to ${r.updated} other ${r.updated === 1 ? 'property' : 'properties'}.`); refresh() },
    onError: (e) => toast.error(e.message),
  })

  // The owner's own QR picture. It needs the details saved first, because it belongs to them.
  const qrFile = useRef(null)
  const uploadQr = useMutation({
    mutationFn: async (file) => paymentSettingsApi.uploadQr(propertyId, await compressImage(file, { maxSide: 700, quality: 0.9 })),
    onSuccess: () => { toast.success('QR picture saved.'); refresh() },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })
  const removeQr = useMutation({
    mutationFn: () => paymentSettingsApi.removeQr(propertyId),
    onSuccess: () => { toast.success('QR picture removed.'); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const setBank = (key) => (e) => setForm({ ...form, bank: { ...form.bank, [key]: e.target.value } })
  const names = asArray(properties.data)
  const others = names.length - 1

  return (
    <div className="max-w-2xl">
      <PageHeader title="Payment settings" description="Where each property is paid. Money goes straight to your account." />
      <Field label="Property">
        <Select value={propertyId} onChange={(e) => setChosen(e.target.value)}>
          <option value="">Select</option>
          {names.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </Select>
      </Field>
      {propertyId && settings.isLoading ? <div className="mt-4"><TableSkeleton rows={4} /></div> : null}
      {propertyId && !settings.isLoading && settings.isError && settings.error.status !== 404 ? <div className="mt-4"><ErrorState message={settings.error.message} onRetry={settings.refetch} /></div> : null}
      {propertyId && !owner && saved ? (
        <Card className="mt-4 grid gap-3 p-5 text-sm">
          <p className="text-ink-600">Only the owner can change these.</p>
          <p>UPI ID: <strong className="break-all">{saved.upiId || '—'}</strong>{saved.accountName ? ` · ${saved.accountName}` : ''}</p>
          <BankDetails bank={saved.bank} />
          <p className="text-ink-600">{saved.isEnabled ? 'Payments are on.' : 'Payments are off.'}</p>
        </Card>
      ) : null}
      {propertyId && !owner && settings.isError && settings.error.status === 404 ? <Card className="mt-4 p-5 text-sm text-ink-600">The owner has not added payment details for this property.</Card> : null}
      {propertyId && owner && !settings.isLoading ? (
        <form className="mt-4 grid gap-4" onSubmit={(e) => { e.preventDefault(); if (mismatch) { toast.error('The two account numbers are different.'); return } save.mutate() }}>
          <Card className="grid gap-4 p-5">
            <h2 className="font-display text-lg text-ink-950">UPI</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="UPI ID" hint="Like name@bank"><Input value={form.upiId} onChange={set('upiId')} autoComplete="off" /></Field>
              <Field label="Name shown on UPI"><Input value={form.accountName} onChange={set('accountName')} /></Field>
            </div>
            <div className="grid gap-3 rounded-2xl border border-line p-4">
              <div>
                <p className="text-sm font-semibold text-ink-950">QR picture</p>
                <p className="text-xs text-ink-500">Your official QR. Residents and your team are shown it. PNG, JPG or WEBP.</p>
              </div>
              {saved?.qrImageData ? <img src={saved.qrImageData} alt="Your QR picture" className="mx-auto w-48 rounded-xl border border-line bg-white p-2" /> : null}
              {saved ? (
                <div className="flex flex-wrap gap-2">
                  <input ref={qrFile} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose the QR picture" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) uploadQr.mutate(file) }} />
                  <Button type="button" size="sm" variant="secondary" loading={uploadQr.isPending} onClick={() => qrFile.current?.click()}>{saved.qrImageData ? 'Change QR picture' : 'Upload QR picture'}</Button>
                  {saved.qrImageData ? <Button type="button" size="sm" variant="ghost" className="text-danger" loading={removeQr.isPending} onClick={() => removeQr.mutate()}>Remove</Button> : null}
                </div>
              ) : <p className="text-sm text-ink-600">Save the details first, then add the QR picture here.</p>}
            </div>
            <Field label="QR picture link (optional)" hint="Only if the QR is already on a website. Must start with https://"><Input type="url" value={form.qrImageUrl} onChange={set('qrImageUrl')} /></Field>
          </Card>
          <Card className="grid gap-4 p-5">
            <h2 className="font-display text-lg text-ink-950">Bank account (optional)</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Account holder" required={hasBank}><Input value={form.bank.holder} onChange={setBank('holder')} required={hasBank} maxLength={100} autoComplete="off" /></Field>
              <Field label="Bank name" required={hasBank}><Input value={form.bank.bankName} onChange={setBank('bankName')} required={hasBank} maxLength={100} /></Field>
              <Field label="Account number" required={hasBank}><Input value={form.bank.accountNumber} onChange={setBank('accountNumber')} required={hasBank} inputMode="numeric" maxLength={22} autoComplete="off" /></Field>
              <Field label="Account number again" required={hasBank} error={mismatch ? 'This does not match.' : undefined}><Input value={form.repeat} onChange={set('repeat')} required={hasBank} inputMode="numeric" maxLength={22} autoComplete="off" /></Field>
              <Field label="IFSC" required={hasBank} hint="11 characters"><Input value={form.bank.ifsc} onChange={(e) => setForm({ ...form, bank: { ...form.bank, ifsc: e.target.value.toUpperCase() } })} required={hasBank} maxLength={11} autoComplete="off" /></Field>
            </div>
            {hasBank ? <div><button type="button" className="min-h-11 text-sm text-brand underline" onClick={() => setForm({ ...form, bank: BANK, repeat: '' })}>Remove the bank account</button></div> : null}
          </Card>
          <Card className="grid gap-4 p-5">
            <Field label="Instructions for residents"><Textarea value={form.paymentInstructions} onChange={set('paymentInstructions')} maxLength={500} /></Field>
            <label className="flex items-center gap-2 text-sm text-ink-800">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
              Residents can pay to these details
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={save.isPending}>Save</Button>
              {saved && others > 0 ? (
                <Button type="button" variant="secondary" loading={useForAll.isPending} onClick={() => { if (window.confirm(`Copy the saved details to your ${others} other ${others === 1 ? 'property' : 'properties'}? Their current payment details will be replaced.`)) useForAll.mutate() }}>Use for all properties</Button>
              ) : null}
            </div>
          </Card>
        </form>
      ) : null}
      {owner && history.data?.changes?.length ? (
        <Card className="mt-4 p-5">
          <h2 className="mb-2 font-display text-lg text-ink-950">Change record</h2>
          <ul className="grid gap-2 text-sm">
            {history.data.changes.map((c) => (
              <li key={c._id} className="border-b border-line pb-2 last:border-0">
                <p className="text-ink-950">{c.action}: {c.fields.map((f) => FIELD_NAMES[f] || f).join(', ')}</p>
                <p className="text-xs text-ink-500">{c.byName} · {formatDateTime(c.createdAt)}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}
