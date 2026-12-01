import { Field, Input } from '../ui'
import { formatDate } from '../../utils/format'
import { addMonthsToDay, agreementEndDay } from '../../utils/agreement'
import { plusDays } from '../../utils/dates'

// Agreement length, lock-in and the move-out date that follows from them. `value.moveOutDate` is empty while
// the date is worked out automatically, and `value.lockInMonths` is null while the lock-in is the same as the
// agreement; each holds a value only when someone set it by hand.
export function AgreementTerms({ moveInDate, value, onChange }) {
  const auto = agreementEndDay(moveInDate, value.agreementMonths)
  const moveOut = value.moveOutDate || auto
  const lockIn = value.lockInMonths ?? value.agreementMonths
  const lockInEnds = moveInDate && Number(lockIn) > 0 ? plusDays(addMonthsToDay(moveInDate, Number(lockIn)), -1) : ''
  const tooLong = Number(lockIn) > Number(value.agreementMonths)

  return (
    <div className="grid gap-3">
      <div className="grid items-start gap-3 sm:grid-cols-3">
        <Field label="Agreement length (months)" required><Input type="number" min="1" max="60" value={value.agreementMonths} onChange={(e) => onChange({ ...value, agreementMonths: e.target.value, moveOutDate: '' })} required /></Field>
        <Field label="Lock-in period (months)" required error={tooLong ? 'Cannot be longer than the agreement.' : undefined} hint={value.lockInMonths == null ? 'Same as the agreement. Change it if needed.' : undefined}><Input type="number" min="0" max="60" value={lockIn} onChange={(e) => onChange({ ...value, lockInMonths: e.target.value === String(value.agreementMonths) ? null : e.target.value })} required /></Field>
        <Field label="Expected move-out date" required hint={value.moveOutDate && value.moveOutDate !== auto ? undefined : 'Worked out automatically'}>
          <Input type="date" min={moveInDate ? plusDays(moveInDate, 1) : undefined} value={moveOut} onChange={(e) => onChange({ ...value, moveOutDate: e.target.value === auto ? '' : e.target.value })} required />
        </Field>
      </div>
      {value.moveOutDate && value.moveOutDate !== auto ? <p className="text-xs text-ink-600">You set this date. <button type="button" className="text-brand hover:underline" onClick={() => onChange({ ...value, moveOutDate: '' })}>Use the automatic date ({formatDate(auto)})</button></p> : null}
      {moveOut ? <p className="text-xs text-ink-500">{lockInEnds ? `Lock-in until ${formatDate(lockInEnds)}. ` : ''}The agreement ends {formatDate(moveOut)}; the resident is reminded one month before.</p> : null}
    </div>
  )
}

export const termsBody = (value) => ({
  agreementMonths: Number(value.agreementMonths),
  lockInMonths: Number(value.lockInMonths ?? value.agreementMonths),
  expectedMoveOutDate: value.moveOutDate || null,
})

// The terms as a booking holds them: a stored date that differs from the automatic one was set by hand.
export const termsFrom = (booking, moveInDate, toDay) => {
  const agreementMonths = booking?.agreementMonths ?? 11
  const stored = booking?.expectedMoveOutDate ? toDay(booking.expectedMoveOutDate) : ''
  const lockInMonths = booking?.lockInMonths == null || booking.lockInMonths === agreementMonths ? null : booking.lockInMonths
  return { agreementMonths, lockInMonths, moveOutDate: stored && stored !== agreementEndDay(moveInDate, agreementMonths) ? stored : '' }
}
