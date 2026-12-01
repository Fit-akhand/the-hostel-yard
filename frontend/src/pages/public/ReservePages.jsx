import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { publicApi } from '../../services/apis'
import { Badge, Button, Card, Field, Input, Select, Skeleton } from '../../components/ui'
import { PhotoAttach } from '../../components/money/PaymentPhoto'
import { toast } from '../../store/toastStore'
import { compressImage } from '../../utils/imageCompress'
import { formatDate, formatINR } from '../../utils/format'
import { todayIndia, plusDays } from '../../utils/dates'
import { ROOM_LABELS } from '../leads/ListingPage'
import { PublicMessage, PublicShell } from './PublicShell'
import { publicOrigin } from '../../native/platform'

// Reserve a bed: your details, pay the token by UPI, type the transaction number, then follow the status link.
export function ReservePage() {
  const { orgSlug, slug } = useParams()
  const navigate = useNavigate()
  const query = useQuery({ queryKey: ['stay', orgSlug, slug], queryFn: () => publicApi.property(orgSlug, slug), retry: false })
  const [form, setForm] = useState({ name: '', phone: '', email: '', gender: '', sharing: '', moveInDate: '', utr: '', accept: false, website: '' })
  const [photo, setPhoto] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const offer = query.data?.reservation
  const send = useMutation({
    mutationFn: async () => {
      const body = new FormData()
      const { accept: _accept, ...fields } = form
      Object.entries({ ...fields, amount: offer.tokenAmount, acceptRules: 'yes' }).forEach(([key, value]) => body.append(key, value))
      if (photo) body.append('file', await compressImage(photo))
      return publicApi.reserve(orgSlug, slug, body)
    },
    onSuccess: (data) => {
      if (!data?.token) return
      if (!data.photoSaved) toast.error('Your reservation was sent, but the photo could not be saved.')
      navigate(`/reservation/${data.token}`, { replace: true })
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  if (query.isLoading) return <PublicShell><Skeleton className="h-64 w-full" /></PublicShell>
  if (query.isError) return <PublicShell><PublicMessage title="Page not found">{query.error.message}</PublicMessage></PublicShell>
  const { property, vacancy } = query.data
  if (!offer) return <PublicShell><PublicMessage title="Online reservation is closed">Please call the property, or <Link className="text-brand underline" to={`/stays/${orgSlug}/${slug}`}>send an enquiry</Link>.</PublicMessage></PublicShell>
  const upi = `upi://pay?${new URLSearchParams({ pa: offer.upiId, pn: offer.accountName || property.name, am: String(offer.tokenAmount), cu: 'INR', tn: `Reserve ${property.name}`.slice(0, 60) })}`

  return (
    <PublicShell subtitle={property.name}>
      <h1 className="font-display text-3xl text-ink-950">Reserve online</h1>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate() }}>
        <Card className="grid gap-4 p-5">
          <h2 className="font-display text-xl text-ink-950">1. Your details</h2>
          <Field label="Full name" required><Input value={form.name} onChange={set('name')} autoComplete="name" required minLength={2} maxLength={100} /></Field>
          <Field label="Mobile number" required><Input type="tel" inputMode="numeric" value={form.phone} onChange={set('phone')} autoComplete="tel" required maxLength={16} placeholder="10 digits" /></Field>
          <Field label="Email (optional)"><Input type="email" value={form.email} onChange={set('email')} maxLength={120} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Gender" required><Select value={form.gender} onChange={set('gender')} required><option value="">Choose</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></Select></Field>
            <Field label="Room type"><Select value={form.sharing} onChange={set('sharing')}><option value="">Any</option>{vacancy.types.map((t) => <option key={t.type} value={t.type}>{ROOM_LABELS[t.type]}</option>)}</Select></Field>
          </div>
          <Field label="Move-in date" required hint={`Within ${offer.maxDays} days`}><Input type="date" min={todayIndia()} max={plusDays(todayIndia(), offer.maxDays)} value={form.moveInDate} onChange={set('moveInDate')} required /></Field>
        </Card>

        <Card className="grid gap-3 p-5">
          <h2 className="font-display text-xl text-ink-950">2. Pay {formatINR(offer.tokenAmount)} by UPI</h2>
          <div className="mx-auto rounded-xl bg-white p-3"><QRCodeSVG value={upi} size={176} title={`UPI QR code for ${formatINR(offer.tokenAmount)}`} /></div>
          <p className="break-all text-center text-sm text-ink-700">UPI ID: <strong className="text-ink-950">{offer.upiId}</strong>{offer.accountName ? ` · ${offer.accountName}` : ''}</p>
          <a href={upi} className="md:hidden"><Button type="button" variant="secondary" className="w-full">Open my UPI app</Button></a>
          <div className="rounded-xl border border-line p-3 text-sm">
            <p className="font-semibold text-ink-950">Refund rules</p>
            <p className="whitespace-pre-line text-ink-700">{offer.refundRules}</p>
          </div>
        </Card>

        <Card className="grid gap-3 p-5">
          <h2 className="font-display text-xl text-ink-950">3. Tell us you paid</h2>
          <Field label="12 digit UPI reference number (UTR)" required hint="Open the payment in your UPI app and look for “UPI Ref No.” or “UTR”.">
            <Input value={form.utr} inputMode="numeric" maxLength={12} onChange={(e) => setForm({ ...form, utr: e.target.value.replace(/\D/g, '').slice(0, 12) })} required pattern="\d{12}" autoComplete="off" />
          </Field>
          <PhotoAttach file={photo} onChange={setPhoto} />
          <label className="flex items-start gap-2 text-sm text-ink-800">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={form.accept} onChange={(e) => setForm({ ...form, accept: e.target.checked })} required />
            I have paid {formatINR(offer.tokenAmount)} and I accept the refund rules.
          </label>
          {/* Bots fill every field; people never see this one. */}
          <input type="text" name="website" value={form.website} onChange={set('website')} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
          <Button type="submit" size="lg" loading={send.isPending} disabled={form.utr.length !== 12 || !form.accept}>Send my reservation</Button>
          <p className="text-xs text-ink-500">Your bed is held only after we have checked your payment.</p>
        </Card>
      </form>
    </PublicShell>
  )
}

const STATUS = {
  CHECKING: ['Checking', 'warning', 'We are checking your payment. Keep this link to see the answer.'],
  CONFIRMED: ['Confirmed', 'success', 'Your payment is received and your bed is held.'],
  NOT_ACCEPTED: ['Not accepted', 'danger', 'We could not accept this reservation.'],
}

export function ReservationStatusPage() {
  const { token } = useParams()
  const query = useQuery({ queryKey: ['reservation', token], queryFn: () => publicApi.reservation(token), retry: false, refetchInterval: (q) => (q.state.data?.status === 'CHECKING' ? 30000 : false) })
  if (query.isLoading) return <PublicShell><Skeleton className="h-64 w-full" /></PublicShell>
  if (query.isError) return <PublicShell><PublicMessage title="Link not valid">{query.error.message}</PublicMessage></PublicShell>
  const r = query.data
  const [label, tone, text] = STATUS[r.status]
  const link = `${publicOrigin()}/reservation/${token}`
  return (
    <PublicShell subtitle={r.property.name}>
      <Card className="grid gap-3 p-5">
        <div className="flex items-center justify-between gap-3"><h1 className="font-display text-2xl text-ink-950">Your reservation</h1><Badge tone={tone}>{label}</Badge></div>
        <p className="text-sm text-ink-700" role="status">{r.bookingCancelled ? 'This booking was cancelled. Please call the property.' : text}</p>
        {r.reason ? <p className="rounded-xl border border-danger/40 p-3 text-sm text-danger">{r.reason}</p> : null}
        <dl className="grid gap-1 text-sm">
          {[['Name', r.name], ['Property', [r.property.name, r.property.address, r.property.city].filter(Boolean).join(', ')], ['Move-in date', formatDate(r.moveInDate)],
            ['Token paid', formatINR(r.amount)], ['Transaction number', `ending ${r.utrEnding}`], r.room ? ['Your bed', `Room ${r.room} · Bed ${r.bed || '—'}`] : null].filter(Boolean).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-line py-1.5 last:border-0"><dt className="text-ink-600">{k}</dt><dd className="text-right font-semibold text-ink-950">{v}</dd></div>
          ))}
        </dl>
        {r.hasPhoto ? <a href={publicApi.reservationPhotoUrl(token)} target="_blank" rel="noreferrer" className="text-sm font-semibold text-brand hover:underline">View your payment photo</a> : null}
        <div className="rounded-xl border border-line p-3 text-sm"><p className="font-semibold text-ink-950">Refund rules</p><p className="whitespace-pre-line text-ink-700">{r.refundRules}</p></div>
        <Button variant="secondary" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copied. Save it somewhere safe.'), () => window.prompt('Copy this link', link))}>Copy my status link</Button>
      </Card>
    </PublicShell>
  )
}
