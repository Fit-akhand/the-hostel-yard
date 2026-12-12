import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { advanceApi, allocationApi, depositApi, paymentApi } from '../../services/apis'
import { Button, Field, Input, Select } from '../ui'
import { Modal } from '../modals/Modal'
import { PhotoPicker } from '../money/PaymentPhoto'
import { toast } from '../../store/toastStore'
import { compressImage } from '../../utils/imageCompress'
import { monthLabel, todayIndia } from '../../utils/dates'
import { formatINR } from '../../utils/format'
import { rentCycleFor } from '../../utils/agreement'
import { can } from '../../config/authz'
import { PERMISSIONS } from '../../config/permissions'

export const mayAddResident = (user) => [PERMISSIONS.ADD_TENANTS, PERMISSIONS.ADD_ALLOCATIONS, PERMISSIONS.ADD_DUES].every((p) => can(user, p))

// The only two rent cycles: rent falls due on the 1st (pay by the 7th) or on the 15th (pay by the 20th).
const CYCLES = [{ id: '1-7', label: '1 to 7', hint: 'Rent due on the 1st, pay by the 7th' }, { id: '15-20', label: '15 to 20', hint: 'Rent due on the 15th, pay by the 20th' }]

const Choice = ({ value, onChange, options }) => (
  <div className="grid grid-cols-2 gap-2">
    {options.map((o) => (
      <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={value === o.id}
        className={`rounded-xl border p-3 text-left text-sm transition ${value === o.id ? 'border-brand bg-brand-soft font-semibold text-brand' : 'border-line text-ink-800'}`}>
        <span className="block font-semibold">{o.label}</span>
        {o.hint ? <span className="block text-xs font-normal text-ink-600">{o.hint}</span> : null}
      </button>
    ))}
  </div>
)

const fail = (e) => e.errors?.[0]?.message || e.message

// Puts a person who already lives in the property on a bed: when they shifted in, their rent cycle, rent,
// security, and the rent they have paid (with a photo of a UPI payment). Everything else can be added later.
export function AddResidentModal({ bed, room, property, onClose }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const today = todayIndia()
  const thisMonth = today.slice(0, 7)
  const [f, setF] = useState({
    name: '', phone: '', gender: '', moveInDate: today, cycle: '', rent: '',
    agreement: 'NO', father: '', mother: '', address: '', idType: 'AADHAAR', idLast4: '', agMonths: '11', lockMonths: '11',
    security: 'NO', secAmount: '', secAgreed: '', secDate: today, secMethod: 'CASH', secRef: '', secPhoto: null,
    paid: 'NO', paidMonth: thisMonth, paidAmount: '', paidDate: today, paidMethod: 'CASH', paidRef: '', paidPhoto: null, pendingFrom: thisMonth,
  })
  const set = (patch) => setF((v) => ({ ...v, ...patch }))
  const input = (k) => ({ value: f[k], onChange: (e) => set({ [k]: e.target.value }) })
  const monthMin = f.moveInDate.slice(0, 7)
  // The rent cycle follows the date of shifting (1st-14th: 1 to 7, 15th-31st: 15 to 20). It can still be changed by hand.
  const cycle = f.cycle || rentCycleFor(f.moveInDate).cycle
  const rentNumber = Number(f.rent)
  const paidAmount = Number(f.paidAmount || f.rent)
  // Rent paid in one go can cover every month from the month chosen up to this one.
  const monthsPaying = f.paidMonth && f.paidMonth <= thisMonth ? (Number(thisMonth.slice(0, 4)) - Number(f.paidMonth.slice(0, 4))) * 12 + Number(thisMonth.slice(5)) - Number(f.paidMonth.slice(5)) + 1 : 1
  // Paid more than every month up to this one? The rest is kept as advance rent for the coming months (up to a year).
  const capNow = rentNumber * monthsPaying
  const extra = f.paid === 'YES' && paidAmount > capNow ? paidAmount - capNow : 0
  const advanceOk = extra === 0 || (paidAmount <= capNow + rentNumber * 12 && (f.paidMethod === 'CASH' || f.paidRef.trim().length >= 4))
  const agreementReady = f.agreement === 'NO' || (f.gender && [f.father, f.mother, f.address].every((v) => v.trim().length >= 2) && f.idLast4.trim() && Number(f.agMonths) >= 1 && Number(f.lockMonths) <= Number(f.agMonths))
  const ready = agreementReady && f.name.trim().length >= 2 && f.phone.replace(/\D/g, '').length >= 10 && cycle && rentNumber >= 1 && f.moveInDate &&
    (f.security === 'NO' || (Number(f.secAmount) >= 1 && (f.secAgreed === '' || Number(f.secAgreed) >= Number(f.secAmount)))) && (f.paid === 'NO' || (paidAmount >= 1 && advanceOk && f.paidMonth >= monthMin && f.paidMonth <= thisMonth))

  const save = useMutation({
    mutationFn: async () => {
      const billsFrom = f.paid === 'YES' ? f.paidMonth : f.pendingFrom < monthMin ? monthMin : f.pendingFrom
      const made = await allocationApi.addExisting({
        bedId: bed._id, name: f.name.trim(), phone: f.phone.replace(/\D/g, '').slice(-10), ...(f.gender ? { gender: f.gender } : {}),
        moveInDate: f.moveInDate, cycle, monthlyRent: rentNumber, billsFrom,
        agreement: f.agreement === 'YES' ? { fatherName: f.father.trim(), motherName: f.mother.trim(), permanentAddress: f.address.trim(), idType: f.idType, idLast4: f.idLast4.trim(), agreementMonths: Number(f.agMonths), lockInMonths: Number(f.lockMonths) } : null,
        security: f.security === 'YES' ? { amount: Number(f.secAmount), receivedOn: f.secDate, method: f.secMethod, ...(f.secAgreed !== '' && Number(f.secAgreed) > Number(f.secAmount) ? { agreed: Number(f.secAgreed) } : {}), ...(f.secRef.trim() ? { reference: f.secRef.trim() } : {}) } : null,
      })
      const notes = []
      if (f.security === 'YES' && f.secPhoto) {
        try { await depositApi.addProof(made.tenantId, await compressImage(f.secPhoto)) } catch (e) { notes.push(`security photo not attached (${e.message})`) }
      }
      if (f.paid === 'YES') {
        const bill = made.bills.find((b) => b.billingMonth === f.paidMonth)
        try {
          if (paidAmount > rentNumber) {
            // More than one month: shared over the oldest months from the one chosen, all with the same UTR.
            // Anything beyond this month is saved as advance rent with the same UTR, so it pays the months as they come.
            const lump = await paymentApi.collectMany({ tenantId: made.tenantId, amount: Math.min(paidAmount, capNow), method: f.paidMethod, ...(f.paidMethod === 'UPI' && f.paidRef.trim() ? { transactionReference: f.paidRef.trim() } : {}), paymentDate: f.paidDate, verify: true })
            if (f.paidPhoto) for (const p of lump.payments) await paymentApi.addProof(p._id, await compressImage(f.paidPhoto)).catch((e) => notes.push(`rent photo not attached (${e.message})`))
            if (extra > 0) {
              await advanceApi.record(made.tenantId, { amount: extra, method: f.paidMethod, receivedOn: f.paidDate, ...(f.paidMethod === 'UPI' ? { reference: f.paidRef.trim() } : {}), note: `Paid with the rent when added: ${formatINR(paidAmount)} in all` })
                .catch((e) => notes.push(`${formatINR(extra)} of advance rent not saved (${fail(e)}), add it from the resident's page`))
            }
            return { made, notes }
          }
          const payment = await paymentApi.create({ rentDueId: bill._id, amount: paidAmount, method: f.paidMethod, ...(f.paidMethod === 'UPI' && f.paidRef.trim() ? { transactionReference: f.paidRef.trim() } : {}), paymentDate: f.paidDate })
          if (f.paidPhoto) await paymentApi.addProof(payment._id, await compressImage(f.paidPhoto)).catch((e) => notes.push(`rent photo not attached (${e.message})`))
          await paymentApi.verify(payment._id).catch(() => notes.push('rent payment saved but still to be verified'))
        } catch (e) { notes.push(`rent payment not saved (${fail(e)}), add it from the resident's page`) }
      }
      return { made, notes }
    },
    onSuccess: ({ made, notes }) => {
      toast.success(`${f.name.trim()} added to room ${room.roomNumber}, bed ${bed.bedNumber}.${notes.length ? ` Note: ${notes.join('; ')}.` : ''}`)
      for (const key of ['room-map', 'rooms', 'beds', 'bed-options', 'properties', 'tenants', 'rent-dues', 'collectable', 'payments', 'dashboard', 'deposits', 'report']) qc.invalidateQueries({ queryKey: [key] })
      onClose()
      // The same next step as a booking move-in: with an agreement, photo, ID and both signatures; without one, the checklist.
      navigate(`/tenants/${made.tenantId}/${f.agreement === 'YES' ? 'sign' : 'onboarding'}`)
    },
    onError: (e) => toast.error(fail(e)),
  })

  return (
    <Modal open wide title={`Add resident · Room ${room.roomNumber}, bed ${bed.bedNumber}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>Add resident</Button></>}>
      <div className="grid gap-5">
        <p className="text-sm text-ink-600">{property.name}. For a person who already lives here. After saving, you go on to their photo, ID card and agreement signing (or the checklist if there is no agreement).</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required><Input {...input('name')} autoFocus autoComplete="off" /></Field>
          <Field label="Mobile number" required><Input {...input('phone')} inputMode="tel" autoComplete="off" /></Field>
          <Field label="Gender"><Select {...input('gender')}><option value="">Not set</option><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></Select></Field>
          <Field label="Date of shifting" required><Input type="date" max={today} {...input('moveInDate')} /></Field>
        </div>

        <fieldset className="grid gap-3 rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-semibold text-ink-950">Agreement</legend>
          <Choice value={f.agreement} onChange={(agreement) => set({ agreement })} options={[{ id: 'YES', label: 'Make agreement', hint: 'Fill every detail the agreement needs' }, { id: 'NO', label: 'No agreement', hint: 'Nothing more is asked' }]} />
          {f.agreement === 'YES' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <p className="text-xs text-ink-600 sm:col-span-2">Gender is needed above. The resident's name must be the full name (first and last), as on the ID.</p>
              <Field label="Father's full name" required><Input {...input('father')} autoComplete="off" /></Field>
              <Field label="Mother's full name" required><Input {...input('mother')} autoComplete="off" /></Field>
              <div className="sm:col-span-2"><Field label="Permanent address" required><Input {...input('address')} autoComplete="off" /></Field></div>
              <Field label="ID type" required><Select {...input('idType')}><option value="AADHAAR">Aadhaar</option><option value="PAN">PAN</option><option value="DRIVING_LICENCE">Driving licence</option><option value="PASSPORT">Passport</option><option value="VOTER_ID">Voter ID</option><option value="OTHER">Other</option></Select></Field>
              <Field label="Last 4 digits of the ID" required><Input {...input('idLast4')} maxLength={4} inputMode="text" autoComplete="off" /></Field>
              <Field label="Agreement length (months)" required><Input type="number" inputMode="numeric" min="1" max="60" {...input('agMonths')} /></Field>
              <Field label="Lock-in (months)" required hint="Not more than the agreement"><Input type="number" inputMode="numeric" min="0" max="60" {...input('lockMonths')} /></Field>
            </div>
          ) : null}
        </fieldset>

        <Field label="Current rent cycle" required hint="Set from the date of shifting: 1st to 14th is 1 to 7, 15th to 31st is 15 to 20."><Choice value={cycle} onChange={(picked) => set({ cycle: picked })} options={CYCLES} /></Field>
        <Field label="Monthly rent (₹)" required><Input type="number" inputMode="numeric" min="1" step="any" {...input('rent')} /></Field>

        <fieldset className="grid gap-3 rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-semibold text-ink-950">Security</legend>
          <Choice value={f.security} onChange={(security) => set({ security })} options={[{ id: 'YES', label: 'Security taken' }, { id: 'NO', label: 'No security' }]} />
          {f.security === 'YES' ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Security amount (₹)" required><Input type="number" inputMode="numeric" min="1" {...input('secAmount')} /></Field>
                <Field label="Full security agreed (₹)" hint={Number(f.secAgreed) > Number(f.secAmount) ? `Still to receive: ${formatINR(Number(f.secAgreed) - Number(f.secAmount))}` : 'Only if part of it is paid now. Leave empty when all is paid.'}><Input type="number" inputMode="numeric" min="1" {...input('secAgreed')} /></Field>
                <Field label="Received on" required><Input type="date" max={today} {...input('secDate')} /></Field>
                <Field label="How"><Select {...input('secMethod')}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank transfer</option></Select></Field>
                {f.secMethod !== 'CASH' ? <Field label="Reference / UTR (optional)" hint="Paid security and rent in one transfer? Use the same UTR for both."><Input {...input('secRef')} autoComplete="off" /></Field> : null}
              </div>
              {f.secMethod === 'UPI' ? <PhotoPicker label="Photo of the UPI payment (optional)" file={f.secPhoto} onChange={(secPhoto) => set({ secPhoto })} /> : null}
            </>
          ) : null}
        </fieldset>

        <fieldset className="grid gap-3 rounded-xl border border-line p-3">
          <legend className="px-1 text-sm font-semibold text-ink-950">Rent</legend>
          <Choice value={f.paid} onChange={(paid) => set({ paid })} options={[{ id: 'YES', label: 'Rent paid' }, { id: 'NO', label: 'Rent not paid yet' }]} />
          {f.paid === 'YES' ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Rent paid for which month" required hint="Months after it, up to this month, are counted as due."><Input type="month" min={monthMin} max={thisMonth} {...input('paidMonth')} /></Field>
                <Field label="Amount paid (₹)" required hint={rentNumber ? `Rent is ${formatINR(rentNumber)} a month. Paid more than the months so far? The extra is kept as advance rent for the next months.` : undefined}><Input type="number" inputMode="numeric" min="1" step="any" placeholder={f.rent} {...input('paidAmount')} /></Field>
                <Field label="Paid on" required><Input type="date" max={today} {...input('paidDate')} /></Field>
                <Field label="How"><Select {...input('paidMethod')}><option value="CASH">Cash</option><option value="UPI">UPI</option></Select></Field>
                {f.paidMethod === 'UPI' ? <Field label={extra > 0 ? 'UPI reference (UTR)' : 'UPI reference (UTR, optional)'} required={extra > 0}><Input {...input('paidRef')} autoComplete="off" /></Field> : null}
              </div>
              {f.paidMethod === 'UPI' ? <PhotoPicker label="Photo of the UPI payment (optional)" file={f.paidPhoto} onChange={(paidPhoto) => set({ paidPhoto })} /> : null}
            </>
          ) : (
            <Field label="Count rent due from" hint="Every month from here up to this month is shown as due."><Input type="month" min={monthMin} max={thisMonth} {...input('pendingFrom')} /></Field>
          )}
          {extra > 0 ? <p className="text-sm text-ink-800">{formatINR(capNow)} pays {monthsPaying === 1 ? monthLabel(f.paidMonth) : `${monthLabel(f.paidMonth)} to ${monthLabel(thisMonth)}`}. The other {formatINR(extra)} is saved as advance rent for the next months.{paidAmount > capNow + rentNumber * 12 ? ' That is more than a year ahead. Please check the amount.' : ''}</p> : null}
          <p className="text-xs text-ink-600">{f.paid === 'YES' && f.paidMonth ? `${monthLabel(f.paidMonth)} will be marked paid.` : f.pendingFrom ? `Rent counts as due from ${monthLabel(f.pendingFrom < monthMin ? monthMin : f.pendingFrom)}.` : ''}</p>
        </fieldset>
      </div>
    </Modal>
  )
}
