// The periods an expense summary can cover. Days are calendar days in India ("YYYY-MM-DD").
import { addDays, todayInIndia } from './passRules.js'

const midnight = (day) => new Date(`${day}T00:00:00+05:30`)
const monthStart = (year, month) => new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10)
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))

export const RANGES = ['THIS_MONTH', 'LAST_MONTH', 'FINANCIAL_YEAR', 'CUSTOM']

// Returns { from, to, start, end } where `end` is the first moment after the last day, or null if not valid.
export const expensePeriod = ({ range, from, to, today = todayInIndia() }) => {
  const [year, month] = today.split('-').map(Number)
  let first
  let last
  if (range === 'THIS_MONTH') [first, last] = [monthStart(year, month), addDays(monthStart(year, month + 1), -1)]
  else if (range === 'LAST_MONTH') [first, last] = [monthStart(year, month - 1), addDays(monthStart(year, month), -1)]
  else if (range === 'FINANCIAL_YEAR') {
    // India's financial year runs from 1 April to 31 March.
    const startYear = month >= 4 ? year : year - 1
    ;[first, last] = [`${startYear}-04-01`, `${startYear + 1}-03-31`]
  } else if (range === 'CUSTOM' && isDay(from) && isDay(to) && from <= to) [first, last] = [from, to]
  else return null
  return { from: first, to: last, start: midnight(first), end: midnight(addDays(last, 1)) }
}

// Totals per group, biggest first. `keyOf` decides which labels count as the same group.
export const totalsBy = (rows, labelOf, keyOf = (label) => label) => {
  const groups = new Map()
  for (const row of rows) {
    const label = labelOf(row)
    const key = keyOf(label)
    const group = groups.get(key) || { label, total: 0, count: 0 }
    group.total += row.amount
    group.count += 1
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.total - a.total)
}
