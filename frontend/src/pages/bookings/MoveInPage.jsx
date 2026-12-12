import { rentCycleFor } from '../../utils/agreement'
import { useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { bookingApi } from '../../services/apis'
import { Button, ErrorState, Field, Input, PageHeader, Select, Skeleton } from '../../components/ui'
import { papersBody, PapersFields, papersForm } from '../../components/booking/BookingPapers'
import { missingPersonDetails } from '../../utils/licence'
import { IdCheck } from '../../components/booking/IdCheck'
import { AgreementTerms, termsBody, termsFrom } from '../../components/booking/AgreementTerms'
import { BedPicker } from '../../components/money/BedPicker'
import { MoneyFields, moneyBody, noMoney } from '../../components/money/MoneyFields'
import { UpiQr } from '../../components/money/PaymentSummary'
import { toast } from '../../store/toastStore'
import { formatDate, formatINR, nameOf, toInputDate } from '../../utils/format'
import { todayIndia } from '../../utils/dates'

const Line = ({ label, value, strong }) => (
  <div className={`flex justify-between gap-3 py-1.5 ${strong ? 'font-semibold text-ink-950' : 'text-ink-700'}`}><span>{label}</span><span>{value}</span></div>
)

function MoveInForm({ booking }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const today = todayIndia()
  const planned = toInputDate(booking.expectedMoveInDate)
  const [form, setForm] = useState({
    roomId: booking.room?._id || '',
    bedId: booking.bed?.status === 'AVAILABLE' ? booking.bed._id : '',
    moveInDate: planned < today ? planned : today,
    name: booking.person.name || '',
    phone: booking.person.phone || '',
    email: booking.guest?.email || '',
    gender: booking.guest?.gender || '',
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelation: '',
    monthlyRent: booking.monthlyRent || '',
    firstMonthRent: '',
    depositAmount: booking.depositAmount || '',
  })
  const [depositNow, setDepositNow] = useState(noMoney)
  const savedPapers = booking.kyc?.details || {}
  const [terms, setTerms] = useState(() => termsFrom(booking, planned, toInputDate))
  const [papers, setPapers] = useState(() => papersForm(savedPapers))
  const [rentNow, setRentNow] = useState(noMoney)
  const mayVerify = booking.can.verify
  const [markVerified, setMarkVerified] = useState(mayVerify)
  // Move in now; the ID, licence details and agreement are completed later from the checklist.
  const [skip, setSkip] = useState(false)
  const [step, setStep] = useState(1)
  const formRef = useRef(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const collects = booking.can.collect

  const rent = Number(form.monthlyRent || 0)
  const firstRent = form.firstMonthRent === '' ? rent : Number(form.firstMonthRent)
  const deposit = Number(form.depositAmount || 0)
  const token = booking.tokenPaid
  // The token comes off the first month's rent; anything above it counts towards the deposit.
  const tokenToRent = Math.min(token, firstRent)
  const depositGot = token - tokenToRent + Number(depositNow.amount || 0)
  const rentPaid = tokenToRent + Number(rentNow.amount || 0)
  // Paid more than the first month? The first month is paid first; the rest is kept as advance rent for the coming months.
  const advance = Math.max(0, rentPaid - firstRent)
  const rentGot = Math.min(rentPaid, firstRent)
  const problem = deposit > 0 && depositGot > deposit ? 'The deposit received is more than the agreed deposit.'
    : advance > rent * 12 ? 'That is more than a year of rent ahead. Check the amount.'
      : advance > 0 && rentNow.method !== 'CASH' && !rentNow.reference.trim() ? 'Enter the transaction number: the extra rent is kept as advance rent, which needs it.' : ''

  const missing = booking.tenant || skip ? [] : missingPersonDetails({ name: form.name, gender: form.gender, details: papers, idLast4: savedPapers.idLast4 })

  const save = useMutation({
    mutationFn: async () => {
      // The licence details are saved first; the server will not move anyone in without them.
      if (!booking.tenant && !skip) await bookingApi.saveDetails(booking._id, papersBody(papers))
      const emergency = { name: form.emergencyName.trim(), phone: form.emergencyPhone.trim(), relationship: form.emergencyRelation.trim() }
      return bookingApi.moveIn(booking._id, {
        bedId: form.bedId,
        moveInDate: form.moveInDate,
        name: form.name,
        phone: form.phone,
        email: form.email,
        ...(form.gender ? { gender: form.gender } : {}),
        ...(emergency.name || emergency.phone ? { emergencyContact: emergency } : {}),
        monthlyRent: rent,
        firstMonthRent: firstRent,
        depositAmount: deposit,
        ...termsBody(terms),
        tokenAppliesTo: 'RENT',
        ...(moneyBody(depositNow) ? { depositNow: moneyBody(depositNow) } : {}),
        ...(moneyBody(rentNow) ? { rentNow: moneyBody(rentNow) } : {}),
        markVerified: mayVerify && markVerified,
        ...(skip ? { skipDetails: true } : {}),
      })

    },
    onSuccess: (data) => {
      if (data.advanceNote) toast.error(data.advanceNote)
      toast.success(skip ? 'Moved in. Add the ID and agreement later from the checklist.' : 'Moved in. Now sign the agreement.')
      // Mark everything stale without refetching now: a fresh copy of this booking would send this page back to
      // the booking before the checklist could open.
      qc.invalidateQueries({ refetchType: 'none' })
      navigate(`/tenants/${data.tenantId}/${skip ? 'onboarding' : 'sign'}`, { replace: true })
    },
    onError: (e) => toast.error(e.errors?.[0]?.message || e.message),
  })

  const hasLicence = !booking.tenant && !skip
  const names = ['Bed and resident', ...(hasLicence ? ['Licence details'] : []), 'Rent and deposit', 'Money']
  const lastStep = names.length + 1
  const onLast = step === lastStep
  const current = onLast ? 'Last check' : names[step - 1]
  const back = () => { if (step === 1) navigate(`/bookings/${booking._id}`); else setStep(step - 1) }
  const next = () => {
    if (!formRef.current.reportValidity()) return
    if (current === 'Bed and resident' && !form.bedId) { toast.error('Choose a bed.'); return }
    if (current === 'Licence details' && missing.length) { toast.error(`Still needed: ${missing.join(', ')}.`); return }
    if (current === 'Money' && problem) { toast.error(problem); return }
    setStep(step + 1)
  }

  const bedPart = (
    <>
      <Section title="Bed">
        <BedPicker propertyId={booking.property?._id} moveInDate={form.moveInDate} bookingId={booking._id} roomId={form.roomId} bedId={form.bedId} show={['FREE', 'FREES_ON', 'MAINTENANCE']} allow={['FREE']} bedRequired onChange={(v) => setForm({ ...form, ...v })} />
        <p className="text-xs text-ink-500">A bed marked “vacant from” opens here once the leaving resident has been moved out.</p>
        <Field label="Moved in on" required><Input type="date" max={today} value={form.moveInDate} onChange={set('moveInDate')} required /></Field>
      </Section>
      <Section title="Resident">
        <div className="grid gap-3">
          <Field label="Full name" required hint="First and last name, as on the ID"><Input value={form.name} onChange={set('name')} required minLength={2} maxLength={100} /></Field>
          <Field label="Mobile number" required><Input type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} required maxLength={16} /></Field>
          <Field label="Gender" required={!skip}><Select value={form.gender} onChange={set('gender')} required={!skip}><option value="">Choose</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></Select></Field>
          <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} maxLength={120} /></Field>
          <Field label="Emergency contact"><Input value={form.emergencyName} onChange={set('emergencyName')} maxLength={100} /></Field>
          <Field label="Their number"><Input type="tel" inputMode="tel" value={form.emergencyPhone} onChange={set('emergencyPhone')} maxLength={16} /></Field>
          <Field label="Relation"><Input value={form.emergencyRelation} onChange={set('emergencyRelation')} maxLength={50} /></Field>
        </div>
      </Section>
      {!booking.tenant ? (
        <label className="flex items-start gap-3 rounded-2xl border border-line p-4 text-sm text-ink-800">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
          <span><strong className="text-ink-950">Skip ID and agreement for now</strong><span className="block text-ink-600">Move them in with only the name and number. Add the ID, photo and agreement later from the move-in checklist.</span></span>
        </label>
      ) : null}
    </>
  )

  const licencePart = (
    <Section title="Licence details" hint="Everything marked * goes into the agreement.">
      <IdCheck propertyId={booking.property?._id} onFill={({ name, gender, papers: found }) => {
        setForm((f) => ({ ...f, ...(name ? { name } : {}), ...(gender ? { gender } : {}) }))
        setPapers((p) => ({ ...p, ...found }))
      }} />
      <PapersFields value={papers} onChange={setPapers} idLast4={savedPapers.idLast4} required />
      {missing.length ? <p className="text-sm text-warning" role="status">Still needed: {missing.join(', ')}.</p> : null}
    </Section>
  )

  const rentPart = (
    <Section title="Rent and deposit">
      <div className="grid gap-3">
        <Field label="Monthly rent (₹)" required><Input type="number" inputMode="numeric" min="1" value={form.monthlyRent} onChange={set('monthlyRent')} required /></Field>
        <Field label="Rent for this first month (₹)" hint="Change it if the person joins in the middle of a month."><Input type="number" inputMode="numeric" min="0" value={form.firstMonthRent} placeholder={String(rent || '')} onChange={set('firstMonthRent')} /></Field>
        <Field label="Rent cycle" hint="Set from the move-in date: 1st to 14th is 1 to 7, 15th to 31st is 15 to 20."><Input value={`${rentCycleFor(form.moveInDate).label} of every month`} readOnly /></Field>
        <Field label="Security deposit agreed (₹)"><Input type="number" inputMode="numeric" min="0" value={form.depositAmount} onChange={set('depositAmount')} /></Field>
      </div>
      <AgreementTerms moveInDate={form.moveInDate} value={terms} onChange={setTerms} />
    </Section>
  )

  const moneyPart = (
    <Section title="Money">
      {token > 0 ? (
        <p className="rounded-xl border border-line p-3 text-sm text-ink-700">Token amount <strong>{formatINR(token)}</strong> is taken off the first month’s rent{token > tokenToRent ? `; the extra ${formatINR(token - tokenToRent)} goes to the deposit` : ''}. Rent left to pay: <strong>{formatINR(Math.max(0, firstRent - tokenToRent))}</strong>.</p>
      ) : null}
      {collects ? (
        <>
          <MoneyFields label="Deposit received now (₹)" value={depositNow} onChange={setDepositNow} />
          <MoneyFields label="Rent received now (₹)" value={rentNow} onChange={setRentNow} />
        </>
      ) : <p className="text-sm text-ink-600">You are not allowed to record money. A manager can add it afterwards.</p>}
      {mayVerify ? (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={markVerified} onChange={(e) => setMarkVerified(e.target.checked)} /> I have received the rent money; mark it verified and issue the receipt</label>
      ) : <p className="text-xs text-ink-500">Rent you collect stays “pending” until a manager or the owner verifies it.</p>}
      {problem ? <p className="text-sm text-danger" role="alert">{problem}</p> : null}
    </Section>
  )

  const review = (
    <>
      <Section title="Everything you entered">
        <div className="text-sm">
          <Line label="Resident" value={form.name} />
          <Line label="Mobile" value={form.phone} />
          <Line label="Moved in on" value={formatDate(form.moveInDate)} />
          <Line label="Bed" value={form.bedId ? 'Chosen' : 'Not chosen'} />
          <Line label="ID and agreement" value={skip ? 'Later, from the checklist' : 'Filled in'} />
          <Line label="Monthly rent" value={formatINR(rent)} />
          <Line label="Security deposit agreed" value={formatINR(deposit)} />
          <div className="mt-2 border-t border-line pt-2">
            <Line label="Deposit received" value={formatINR(depositGot)} />
            <Line label="Deposit still pending" value={formatINR(Math.max(0, deposit - depositGot))} strong />
            <Line label="First rent received" value={formatINR(rentGot)} />
            <Line label="First rent still pending" value={formatINR(Math.max(0, firstRent - rentGot))} strong />
            {advance > 0 ? <Line label="Advance rent for the next months" value={formatINR(advance)} /> : null}
          </div>
        </div>
        {problem ? <p className="text-sm text-danger" role="alert">{problem}</p> : null}
      </Section>
      {collects ? <UpiQr propertyId={booking.property?._id} note={`Move-in ${form.name}`.trim()} options={[{ label: 'Everything pending', amount: Math.max(0, deposit - depositGot) + Math.max(0, firstRent - rentGot) }, { label: 'Rent pending', amount: Math.max(0, firstRent - rentGot) }, { label: 'Deposit pending', amount: Math.max(0, deposit - depositGot) }]} /> : null}
    </>
  )

  return (
    <form ref={formRef} className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (onLast) save.mutate(); else next() }}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-ink-950">{onLast ? 'Last check' : `Step ${step} of ${names.length}: ${current}`}</p>
        <div className="flex gap-1.5" aria-hidden="true">{Array.from({ length: lastStep }, (_, i) => <span key={i} className={`h-1.5 w-6 rounded-full ${i + 1 <= step ? 'bg-brand' : 'bg-ink-200'}`} />)}</div>
      </div>
      {onLast ? review : current === 'Bed and resident' ? bedPart : current === 'Licence details' ? licencePart : current === 'Rent and deposit' ? rentPart : moneyPart}
      <div className="sticky bottom-0 -mx-1 flex gap-3 bg-surface/95 px-1 py-3 backdrop-blur">
        <Button type="button" variant="secondary" size="lg" onClick={back}>Back</Button>
        <Button type="submit" size="lg" className="flex-1" loading={save.isPending} disabled={onLast && (Boolean(problem) || !form.bedId || missing.length > 0)}>{onLast ? 'Allocate bed & move in' : 'Next'}</Button>
      </div>
    </form>
  )
}

// A plain block on the page (no card box), so the screen stays light on a phone.
function Section({ title, hint, children }) {
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="font-display text-xl text-ink-950">{title}</h2>
        {hint ? <p className="text-sm text-ink-600">{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

export function MoveInPage() {
  const { bookingId } = useParams()
  const query = useQuery({ queryKey: ['booking', bookingId], queryFn: () => bookingApi.get(bookingId), refetchOnWindowFocus: false })

  if (query.isLoading) return <Skeleton className="h-96 w-full" />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={query.refetch} />
  const booking = query.data
  if (!['PENDING', 'CONFIRMED'].includes(booking.status) || !booking.can.moveIn) return <Navigate to={`/bookings/${bookingId}`} replace />

  return (
    <div className="mx-auto max-w-2xl">
      <Link to={`/bookings/${bookingId}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-950"><ArrowLeft size={16} /> Booking</Link>
      <PageHeader title={`Move in ${booking.person.name || ''}`} description={nameOf(booking.property)} />
      <MoveInForm booking={booking} />
    </div>
  )
}
