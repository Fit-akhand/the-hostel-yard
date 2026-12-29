// End of day: what came in, what was spent and what was booked at each property, read from what is already entered.
// The manager looks it over, counts the cash and closes the day; the owner sees it.
import '../models/Allocation.js'
import '../models/RentDue.js'
import '../models/Tenant.js'
import AdvanceRent from '../models/AdvanceRent.js'
import Booking from '../models/Booking.js'
import DayClose from '../models/DayClose.js'
import Deposit from '../models/Deposit.js'
import Enquiry from '../models/Enquiry.js'
import Expense from '../models/Expense.js'
import Payment from '../models/Payment.js'
import Property from '../models/Property.js'
import '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { cashAtEnd, dayChanges, dayMoney } from '../utils/dayRules.js'
import { dayRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, createError, isOwner } from './access.js'
import { ownerOf, tell } from './accountsService.js'
import { booksFor } from './cashService.js'

const id = (value) => String(value?._id || value)
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const dmy = (day) => day.split('-').reverse().join('/')
const inDay = (value, { start, end }) => Boolean(value) && value >= start && value < end

const mustSee = (user) => {
  if (!isOwner(user) && user.role !== 'PROPERTY_MANAGER') throw createError('You are not authorized to see this.', 403)
}
const checkDay = (day) => {
  if (day > todayInIndia()) throw createError('This day has not come yet.', 400)
}

// The properties this person sees, and which parts of each.
const scopeOf = async (user, propertyId) => {
  mustSee(user)
  const [all, payments, expenses, bookings] = await Promise.all(
    [null, PERMISSIONS.VIEW_PAYMENTS, PERMISSIONS.VIEW_EXPENSES, PERMISSIONS.VIEW_BOOKINGS].map(async (p) => (await accessiblePropertyIds(user, p)).map(id)))
  const ids = propertyId ? all.filter((p) => p === String(propertyId)) : all
  if (propertyId && !ids.length) throw createError('This property is not in your list.', 403)
  return { ids, may: (p) => ({ payments: payments.includes(id(p)), expenses: expenses.includes(id(p)), bookings: bookings.includes(id(p)) }) }
}

const load = async (organization, properties, day) => {
  const range = dayRange(day)
  const dates = { $gte: range.start, $lt: range.end }
  const where = { organization, property: { $in: properties } }
  const [payments, deposits, advances, bookings, expenses, enquiries] = await Promise.all([
    Payment.find({ ...where, status: { $in: ['VERIFIED', 'PENDING'] }, paymentDate: dates })
      .select('property tenant rentDue amount method status paymentDate createdAt notes transactionReference recordedBy').sort({ createdAt: 1 })
      .populate('tenant', 'name').populate('recordedBy', 'name')
      .populate({ path: 'rentDue', select: 'billingMonth allocation', populate: { path: 'allocation', model: 'Allocation', select: 'room', populate: { path: 'room', select: 'roomNumber' } } }).lean(),
    Deposit.find({ ...where, $or: [{ receivedOn: day }, { 'receipts.receivedOn': day }, { 'settlement.settledOn': day }] })
      .select('property tenant amount method receivedOn receipts adjusted adjustments status settlement').populate('tenant', 'name').lean(),
    AdvanceRent.find({ ...where, $or: [{ receivedOn: dates }, { 'refunds.at': dates }] })
      .select('property tenant amount method receivedOn applications refunds status').populate('tenant', 'name').lean(),
    Booking.find({ ...where, $or: [{ 'receipts.receivedOn': day }, { 'refund.on': day }, { createdAt: dates }, { confirmedAt: dates }, { cancelledAt: dates }] })
      .select('property tenant guest room receipts refund status amount monthlyRent expectedMoveInDate createdAt updatedAt confirmedAt cancelledAt cancellationReason checkedInAt createdBy')
      .sort({ createdAt: 1 }).populate('tenant', 'name').populate('room', 'roomNumber').populate('createdBy', 'name').lean(),
    Expense.find({ ...where, status: 'ACTIVE', expenseDate: dates })
      .select('property category otherType salaryMonth amount paymentMethod expenseDate paidTo paidByName reference description hasBill').sort({ createdAt: 1 }).lean(),
    Enquiry.find({ ...where, deletedAt: null, $or: [{ createdAt: dates }, { 'visits.on': dates }] }).select('property name source status visits createdAt').sort({ createdAt: 1 }).lean(),
  ])
  return { day, range, payments, deposits, advances, bookings, expenses, enquiries }
}

const deskOf = ({ range, bookings, enquiries }) => {
  const rows = bookings.map((b) => ({
    _id: b._id, name: b.tenant?.name || b.guest?.name || '', room: b.room?.roomNumber || '', moveIn: b.expectedMoveInDate, rent: b.monthlyRent, status: b.status,
    paid: (b.receipts || []).reduce((t, r) => t + r.amount, 0), by: b.createdBy?.name || '', reason: b.cancellationReason || '',
    what: [inDay(b.createdAt, range) && 'NEW', inDay(b.confirmedAt, range) && 'CONFIRMED', inDay(b.cancelledAt, range) && 'CANCELLED'].filter(Boolean),
  })).filter((b) => b.what.length)
  const count = (what) => rows.filter((b) => b.what.includes(what)).length
  const asked = enquiries.filter((e) => inDay(e.createdAt, range)).map((e) => ({ _id: e._id, name: e.name, source: e.source, status: e.status }))
  const visits = enquiries.flatMap((e) => e.visits.filter((v) => inDay(v.on, range)).map((v) => ({ enquiry: e._id, name: e.name, room: v.roomNumber || '', outcome: v.outcome })))
  return { rows, enquiries: asked, visits, counts: { made: count('NEW'), confirmed: count('CONFIRMED'), cancelled: count('CANCELLED'), enquiries: asked.length, visits: visits.length } }
}

// Only the parts this person may see.
const only = (figures, may) => ({ in: may.payments ? figures.in : null, back: may.payments ? figures.back : null, spent: may.expenses ? figures.spent : null })
const closeView = (user, close, figures, may) => close && {
  byName: close.byName, at: close.at, note: close.note, times: close.times, mine: id(close.by) === id(user),
  waiting: may.payments ? close.waiting : null,
  // The cash is the closing manager's own: for them and the owner.
  cash: close.cash && (isOwner(user) || id(close.by) === id(user)) ? { ...close.cash, difference: close.cash.counted - close.cash.expected } : null,
  changed: dayChanges(close.figures, figures).filter((c) => (c.side === 'spent' ? may.expenses : may.payments)),
}

const gather = async (user, day, propertyId) => {
  checkDay(day)
  const { ids, may } = await scopeOf(user, propertyId)
  const [properties, closes, data] = await Promise.all([
    Property.find({ _id: { $in: ids } }).select('name').sort({ name: 1 }).lean(),
    DayClose.find({ property: { $in: ids }, day }).lean(),
    load(user.organization, ids, day),
  ])
  return properties.map((property) => {
    const own = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, Array.isArray(value) ? value.filter((r) => id(r.property) === id(property)) : value]))
    return { property: { _id: property._id, name: property.name }, may: may(property), money: dayMoney(own), desk: deskOf(own), close: closes.find((c) => id(c.property) === id(property)) || null }
  })
}

export const listDay = async ({ user, day = todayInIndia(), propertyId }) => ({
  day, today: todayInIndia(),
  properties: (await gather(user, day, propertyId)).map(({ property, may, money, desk, close }) => ({
    property, figures: only(money.figures, may), counts: may.bookings ? desk.counts : null,
    waiting: may.payments ? money.waiting.length : 0, close: closeView(user, close, money.figures, may),
  })),
})

const myCash = async (user, day) => (user.role === 'PROPERTY_MANAGER' ? cashAtEnd((await booksFor(user.organization, [user]))[0], day) : null)

export const getDay = async ({ user, day, propertyId }) => {
  const [[row], cash] = await Promise.all([gather(user, day, propertyId), myCash(user, day)])
  if (!row) throw createError('Property not found.', 404)
  const { property, may, money, desk, close } = row
  // Someone with two properties counts their cash once: the count of the other one is offered again.
  const other = cash && !close ? await DayClose.findOne({ organization: user.organization, by: user._id, day, cash: { $ne: null } }).sort({ at: -1 }).select('cash').lean() : null
  return {
    day, today: todayInIndia(), property, canClose: user.role === 'PROPERTY_MANAGER', figures: only(money.figures, may),
    collection: may.payments ? money.collection : null, waiting: may.payments ? money.waiting : [], back: may.payments ? money.back : [],
    expenses: may.expenses ? money.spent : null, bookings: may.bookings ? desk : null,
    cash: cash && { ...cash, counted: other?.cash.counted ?? null },
    close: closeView(user, close, money.figures, may), history: isOwner(user) ? close?.history || [] : [],
  }
}

export const closeDay = async ({ user, day, propertyId, counted, reason = '', note = '', times = 0 }) => {
  if (user.role !== 'PROPERTY_MANAGER') throw createError('The manager of the property closes the day.', 403)
  const [[row], cash] = await Promise.all([gather(user, day, propertyId), myCash(user, day)])
  if (!row) throw createError('Property not found.', 404)
  if (cash && counted === undefined) throw createError('Count your cash and enter it.', 400)
  if (cash && counted !== cash.expected && reason.length < 3) throw createError(`The app says ${rupees(cash.expected)}. Write why your cash is different.`, 400)
  const { property, money, close } = row
  const CHANGED = 'This day was closed or changed just now. Look again.'
  if ((close?.times || 0) !== times) throw createError(CHANGED, 409)

  const set = {
    figures: money.figures, waiting: { count: money.waiting.length, amount: money.waiting.reduce((t, p) => t + p.amount, 0) },
    cash: cash ? { expected: cash.expected, counted, reason: counted === cash.expected ? '' : reason } : null,
    note, by: user._id, byName: user.name || '', at: new Date(),
  }
  if (close) {
    const old = { byName: close.byName, at: close.at, in: close.figures.in.total, spent: close.figures.spent.total, expected: close.cash?.expected, counted: close.cash?.counted, reason: close.cash?.reason, note: close.note }
    if (!(await DayClose.findOneAndUpdate({ _id: close._id, times }, { $set: set, $inc: { times: 1 }, $push: { history: old } }))) throw createError(CHANGED, 409)
  } else {
    await DayClose.create({ organization: user.organization, property: property._id, day, ...set }).catch((error) => { throw error.code === 11000 ? createError(CHANGED, 409) : error })
  }

  const gap = cash ? counted - cash.expected : 0
  const words = [`${user.name} closed ${dmy(day)}${close ? ' again' : ''}. Collection ${rupees(money.figures.in.total)}, expenses ${rupees(money.figures.spent.total)}.`]
  if (gap) words.push(`Cash is ${rupees(Math.abs(gap))} ${gap < 0 ? 'short' : 'over'}: ${reason}`)
  await tell([await ownerOf(user.organization)], user, `Day closed: ${property.name}`, words.join(' '), `/end-of-day/${property._id}?day=${day}`, property._id)
  return getDay({ user, day, propertyId })
}
