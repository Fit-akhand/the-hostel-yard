import { Field, Select } from '../ui'
import { monthLabel, monthsAround } from '../../utils/dates'

// The month a salary or an advance is for. A month already saved stays in the list even when it is an old one.
export function MonthField({ label, day, back, ahead, value, onChange, required = true, hint }) {
  const months = monthsAround(day, back, ahead)
  return (
    <Field label={label} required={required} hint={hint}>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} required={required}>
        <option value="">Choose the month</option>
        {value && !months.includes(value) ? <option value={value}>{monthLabel(value)}</option> : null}
        {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
      </Select>
    </Field>
  )
}
