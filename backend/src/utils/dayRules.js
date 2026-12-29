// What one day at one property is made of. No database here, so it can be tested on its own.
// Money is counted the way the month end counts it: by the day it really came in or went out.
import { advanceEvents, bookingEvents, dayOf, paymentDay, securityEvents, wayOf } from './monthRules.js'

const WAYS = ['CASH', 'ONLINE', 'OTHER']
const ONLINE = ['BANK', 'RAZORPAY']
// Rent taken from an advance, the security or a booking token was already with the hostel: nothing came in that day.
const HELD_BEFORE = ['ADVANCE', 'SECURITY', 'TOKEN']
const group = (way) => (ONLINE.includes(way) ? 'ONLINE' : way === 'CASH' ? 'CASH' : 'OTHER')
const nameOf = (x) => x.tenant?.name || x.guest?.name || ''

const totals = (rows) => {
  const out = { total: 0, CASH: 0, ONLINE: 0, OTHER: 0 }
  for (const r of rows) { out[r.way] += r.amount; out.total += r.amount }
  for (const key of Object.keys(out)) out[key] = Math.round(out[key] * 100) / 100
  return out
}

const rentRow = (p) => ({
  kind: 'RENT', name: nameOf(p), room: p.rentDue?.allocation?.room?.roomNumber || '', billingMonth: p.rentDue?.billingMonth || null,
  way: group(wayOf(p)), method: p.method, reference: p.transactionReference || '', by: p.recordedBy?.name || '', amount: p.amount,
})
const expenseRow = (e) => ({
  _id: e._id, category: e.category, type: e.otherType || '', salaryMonth: e.salaryMonth || '', paidTo: e.paidTo || '', description: e.description || '', way: group(e.paymentMethod === 'CASH' ? 'CASH' : e.paymentMethod === 'OTHER' ? 'OTHER' : 'BANK'),
  method: e.paymentMethod, reference: e.reference || '', paidBy: e.paidByName || '', bill: Boolean(e.hasBill), amount: e.amount,
})

// Every entry of the day. `payments` are verified or still waiting; `expenses` are the active ones.
export const dayMoney = ({ day, payments = [], deposits = [], advances = [], bookings = [], expenses = [] }) => {
  const rent = payments.filter((p) => paymentDay(p) === day && !HELD_BEFORE.includes(wayOf(p)))
  const held = [['SECURITY', deposits, securityEvents], ['ADVANCE', advances, advanceEvents], ['BOOKING', bookings, bookingEvents]]
    .flatMap(([kind, list, eventsOf]) => list.flatMap((x) => eventsOf(x).filter((e) => e.day === day && e.way !== 'TOKEN').map((e) => ({ kind, what: e.kind, name: nameOf(x), room: '', way: group(e.way), amount: e.amount }))))
  const of = (what) => held.filter((h) => h.what === what).map(({ what: _what, ...row }) => row)
  const collection = [...rent.filter((p) => p.status === 'VERIFIED').map(rentRow), ...of('IN')]
  const back = of('BACK')
  const spent = expenses.filter((e) => dayOf(e.expenseDate) === day).map(expenseRow)
  return { collection, waiting: rent.filter((p) => p.status === 'PENDING').map(rentRow), back, spent, figures: { in: totals(collection), back: totals(back), spent: totals(spent) } }
}

// What is different now from when the day was closed.
export const dayChanges = (saved, now) =>
  ['in', 'back', 'spent'].flatMap((side) => WAYS.filter((way) => saved[side][way] !== now[side][way]).map((way) => ({ side, way, before: saved[side][way], now: now[side][way] })))

// The cash someone should have when the day ends. Cash given to the owner is gone from their hand, confirmed or not.
export const cashAtEnd = (book, day) => {
  if (!book?.start || day < book.start.from) return null
  const sum = (rows) => rows.reduce((t, r) => t + r.amount, 0)
  const today = book.entries.filter((e) => e.day === day)
  const given = book.handovers.filter((h) => h.status === 'WAITING' && h.day <= day)
  const before = book.start.amount + sum(book.entries.filter((e) => e.day < day)) - sum(given.filter((h) => h.day < day))
  const taken = sum(today.filter((e) => e.amount > 0))
  const handed = -sum(today.filter((e) => e.kind === 'HANDED_OVER')) + sum(given.filter((h) => h.day === day))
  const spent = -sum(today.filter((e) => e.amount < 0 && e.kind !== 'HANDED_OVER'))
  return { before, taken, spent, handed, waiting: sum(given), expected: before + taken - spent - handed }
}
