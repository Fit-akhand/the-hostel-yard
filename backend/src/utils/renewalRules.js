const CURRENT = ['monthlyRent', 'deposit', 'dueDay', 'roomNumber', 'bedNumber', 'roomType']
const LABELS = { monthlyRent: 'Monthly rent', deposit: 'Security deposit', dueDay: 'Rent day', roomNumber: 'Room', bedNumber: 'Bed', roomType: 'Room type' }
const empty = (value) => value === null || value === undefined || value === ''

// The new agreement: the old one, starting the day after it ends, with today's room, bed, rent and rent day.
export const renewalTerms = ({ old, current, months, startDate }) => {
  const now = Object.fromEntries(CURRENT.filter((key) => !empty(current[key]) && !(['monthlyRent'].includes(key) && !current[key])).map((key) => [key, current[key]]))
  // A lock-in that covered the whole old agreement covers the whole new one.
  const lockInMonths = old.lockInMonths == null || old.lockInMonths >= old.durationMonths ? months : Math.min(old.lockInMonths, months)
  return { ...old, ...now, startDate, durationMonths: months, lockInMonths }
}

// What differs from the old agreement, to show before both sign.
export const termDifferences = (old, next) =>
  CURRENT.filter((key) => String(old[key] ?? '') !== String(next[key] ?? '')).map((key) => ({ key, label: LABELS[key], before: old[key] ?? null, after: next[key] ?? null }))
