// A month that is sent or closed: no money entry dated in it may be added, changed or removed.
import MonthClose from '../models/MonthClose.js'
import Property from '../models/Property.js'
import { dayOf } from '../utils/monthRules.js'

export const LOCKED = ['SENT', 'CLOSED']
const monthName = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export const lockedMonth = (property, days) =>
  MonthClose.findOne({ property, month: { $in: [...new Set(days.filter(Boolean).map((d) => dayOf(d).slice(0, 7)))] }, status: { $in: LOCKED } }).select('month status').lean()

// Give the day an entry has now and the day it would get.
export const assertOpenDays = async (property, days, { resident = false } = {}) => {
  const found = await lockedMonth(property, days)
  if (!found) return
  const month = monthName(found.month)
  const name = (await Property.findById(property).select('name').lean())?.name
  throw Object.assign(new Error(
    resident ? `The accounts of ${month} are closed. Please give this payment to your manager.`
      : found.status === 'SENT' ? `The accounts of ${month}${name ? ` at ${name}` : ''} are waiting for the owner’s approval, so nothing dated in that month can be added or changed.`
        : `The accounts of ${month}${name ? ` at ${name}` : ''} are closed. Only the owner can open that month again.`
  ), { statusCode: 409 })
}
