import { plusDays } from './dates'

// The same day some months later; the 31st becomes the last day of a shorter month.
export const addMonthsToDay = (day, months) => {
  const [year, month, date] = day.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(date, lastDay))
  return first.toISOString().slice(0, 10)
}

// The rent cycle follows the move-in day: the 1st to 14th start on the 1st (pay 1 to 7), the 15th to 31st start on the 15th (pay 15 to 20).
export const rentCycleFor = (day) => (Number(String(day).slice(8, 10)) <= 14 ? { cycle: '1-7', dueDay: 1, label: '1 to 7' } : { cycle: '15-20', dueDay: 15, label: '15 to 20' })
const cycleStartOf = (day) => `${String(day).slice(0, 7)}-${rentCycleFor(day).dueDay === 1 ? '01' : '15'}`

// An agreement of N months runs whole rent cycles: it ends the day before the cycle starts again N months later
// (moved in 1st-14th: month end, 15th-31st: the 14th). The server works it out the same way.
export const agreementEndDay = (startDay, months) => (startDay && Number(months) > 0 ? plusDays(addMonthsToDay(cycleStartOf(startDay), Number(months)), -1) : '')
