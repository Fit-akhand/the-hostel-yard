// When an agreement runs out. Dates are calendar days ("YYYY-MM-DD") in India.
import { addDays } from './passRules.js'

export const DEFAULT_AGREEMENT_MONTHS = 11

// The same day some months later; the 31st becomes the last day of a shorter month.
export const addMonthsToDay = (day, months) => {
  const [year, month, date] = day.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(date, lastDay))
  return first.toISOString().slice(0, 10)
}

// The rent cycle follows the day someone moves in, in every property:
//   moved in on the 1st to 14th  -> rent cycle starts on the 1st (rent due 1st, pay by the 7th)
//   moved in on the 15th to 31st -> rent cycle starts on the 15th (rent due 15th, pay by the 20th)
export const cycleDayFor = (day) => (Number(String(day).slice(8, 10)) <= 14 ? 1 : 15)
export const rentCycleFor = (day) => (cycleDayFor(day) === 1 ? { cycle: '1-7', dueDay: 1 } : { cycle: '15-20', dueDay: 15 })
export const cycleStartOf = (day) => `${String(day).slice(0, 7)}-${cycleDayFor(day) === 1 ? '01' : '15'}`

// An agreement of N months runs whole rent cycles: from the cycle start of the move-in month to the day before that
// cycle starts again N months later. Moved in on the 1st to 14th of December for 3 months: ends 28 February.
// Moved in on the 15th to 31st of December for 3 months: ends 14 March.
export const agreementEndDay = (startDay, months = DEFAULT_AGREEMENT_MONTHS) => addDays(addMonthsToDay(cycleStartOf(startDay), months), -1)

const nextMonthOf = (day) => addMonthsToDay(`${day.slice(0, 7)}-01`, 1).slice(0, 7)

// Where an end date stands today.
//   ENDED       the date has passed
//   NEXT_MONTH  ends in the coming calendar month
//   THIS_MONTH  ends in the rest of this month
//   LATER
export const endingGroup = (endDay, today) => {
  if (endDay < today) return 'ENDED'
  if (endDay.slice(0, 7) === today.slice(0, 7)) return 'THIS_MONTH'
  return endDay.slice(0, 7) === nextMonthOf(today) ? 'NEXT_MONTH' : 'LATER'
}

// The resident is told once, from one month before the end until the end.
export const reminderDue = (endDay, today) => endDay >= today && today >= addMonthsToDay(endDay, -1)
