// The end of a month: what came in, what went out and what is held, for each property. The accountant sends it,
// the owner approves it, and after that only the owner can open it again.
import '../models/Bed.js'
import AdvanceRent from '../models/AdvanceRent.js'
import Allocation from '../models/Allocation.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Employee from '../models/Employee.js'
import AccountQuestion from '../models/AccountQuestion.js'
import Expense from '../models/Expense.js'
import MonthClose from '../models/MonthClose.js'
import Payment from '../models/Payment.js'
import Payroll from '../models/Payroll.js'
import Property from '../models/Property.js'
import RentDue from '../models/RentDue.js'
import '../models/Room.js'
import '../models/Tenant.js'
import Accountant from '../models/Accountant.js'
import { accountsFrom } from '../utils/accountRules.js'
import { currentMonth, monthRange } from '../utils/moneyDates.js'
import { TOKEN_NOTE, advanceEvents, bookingEvents, changedSince, dayOf, daysOfMonth, figuresOf, paymentDay, securityEvents, wayOf } from '../utils/monthRules.js'
import { createError, isOwner } from './access.js'
import { listCashToCount, monthExpenses, narrowed, ownerOf, scopeOf, tell } from './accountsService.js'
import { bankSummary } from './bankService.js'
import { LOCKED } from './monthLock.js'

const id = (value) => String(value?._id || value)
const monthName = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const before = (month) => dayOf(new Date(monthRange(month).start.getTime() - 1)).slice(0, 7)
const groups = (rows, key = (r) => id(r.property)) => {
  const map = new Map()
  for (const r of rows) map.set(key(r), [...(map.get(key(r)) || []), r])
  return map
}

// Everything the month's figures are made of.
const load = async (organization, properties, month) => {
  const { start, end } = monthRange(month)
  const { first, last } = daysOfMonth(month)
  const where = { organization, property: { $in: properties } }
  const dates = { $gte: start, $lt: end }
  const [payments, dues, deposits, advances, bookings, expenses, payrolls, workers] = await Promise.all([
    Payment.find({ ...where, status: { $in: ['VERIFIED', 'PENDING'] }, $or: [{ paymentDate: dates }, { notes: TOKEN_NOTE, createdAt: dates }] })
      .select('property tenant rentDue amount method status paymentDate createdAt notes transactionReference receiptNumber').populate('tenant', 'name').populate('rentDue', 'billingMonth').lean(),
    RentDue.find({ ...where, billingMonth: month }).select('property tenant allocation amount paidAmount status dueDate').populate('tenant', 'name').lean(),
    Deposit.find(where).select('property tenant amount method receivedOn receipts adjusted adjustments status settlement').populate('tenant', 'name').lean(),
    AdvanceRent.find(where).select('property tenant amount method receivedOn applications refunds status').populate('tenant', 'name').lean(),
    Booking.find({ ...where, 'receipts.0': { $exists: true } }).select('property receipts refund status cancelledAt checkedInAt updatedAt guest tenant').populate('tenant', 'name').lean(),
    Expense.find({ ...where, status: 'ACTIVE', expenseDate: dates }).select('property category otherType salaryMonth amount paymentMethod expenseDate paidTo paidByName reference description hasBill').sort({ expenseDate: 1, createdAt: 1 }).lean(),
    Payroll.find({ ...where, month }).select('property employee netPay grossPay bonus deductions advanceRecovered status paidOn paymentMethod reference').populate('employee', 'name designation').lean(),
    Employee.find({ ...where, joinDate: { $lte: last }, $or: [{ leftDate: null }, { leftDate: { $gte: first } }] }).select('property name').lean(),
  ])
  const mine = payments.map((p) => ({ ...p, billingMonth: p.rentDue?.billingMonth || month })).filter((p) => paymentDay(p) >= first && paymentDay(p) <= last)
  return { month, payments: mine.filter((p) => p.status === 'VERIFIED'), waiting: mine.filter((p) => p.status === 'PENDING'), dues, deposits, advances, bookings, expenses, payrolls, workers }
}
const ofProperty = (data, property) =>
  Object.fromEntries(Object.entries(data).map(([key, value]) => [key, Array.isArray(value) ? value.filter((r) => id(r.property) === id(property)) : value]))

const amounts = (rows) => ({ count: rows.length, amount: rows.reduce((t, r) => t + r.amount, 0) })
// What has to be done before a month can be sent.
const mustDo = (data, expenses) => [
  { kind: 'EXPENSES', ...amounts(expenses.filter((e) => e.status === 'ACTIVE' && !e.checked)) },
  { kind: 'PAYMENTS', ...amounts(data.waiting) },
].filter((m) => m.count)

// What is worth a look. It does not stop the month from being sent, but the owner sees it.
const worthALook = async (user, property, data, figures) => {
  const { last } = daysOfMonth(data.month)
  const [cash, bank, questions] = await Promise.all([
    listCashToCount({ user, propertyId: id(property) }),
    bankSummary({ user, month: data.month, propertyId: id(property) }),
    AccountQuestion.countDocuments({ organization: user.organization, property, kind: 'OTHER', status: { $ne: 'CLOSED' } }),
  ])
  return [
    { kind: 'CASH', count: cash.filter((c) => c.start && !(c.last?.day >= last)).length },
    ...(bank && !bank.uploaded ? [{ kind: 'NO_STATEMENT', count: 1 }] : []),
    { kind: 'BANK', count: bank?.left.count || 0, amount: bank?.left.amount },
    { kind: 'NOT_IN_BANK', count: bank?.notInBank.count || 0, amount: bank?.notInBank.amount },
    { kind: 'SALARY', count: figures.salaries.waiting, amount: figures.salaries.toPay },
    { kind: 'SALARY_NOT_MADE', count: figures.salaries.notMade },
    { kind: 'NO_RENT', count: figures.bills.count ? 0 : 1 },
    { kind: 'QUESTIONS', count: questions },
  ].filter((m) => m.count)
}

const startMonth = () => accountsFrom().slice(0, 7)
const phaseOf = (month) => (month < startMonth() ? 'BEFORE' : month >= currentMonth() ? 'RUNNING' : 'ENDED')

const view = ({ property, close, figures, must }) => {
  const status = close?.status || 'OPEN'
  const saved = LOCKED.includes(status) ? close.figures : null
  return {
    property: { _id: property._id, name: property.name }, status, figures: saved || figures, now: figures,
    changed: saved ? changedSince(saved, figures) : [],
    must: LOCKED.includes(status) ? [] : must, open: saved ? close.open : [], history: (close?.history || []).map(({ what, byName, note, at }) => ({ what, byName, note, at })),
  }
}

const gather = async (user, month, propertyId) => {
  const scope = narrowed(await scopeOf(user), propertyId)
  const [properties, closes, data, expenses] = await Promise.all([
    Property.find({ _id: { $in: scope } }).select('name').sort({ name: 1 }).lean(),
    MonthClose.find({ property: { $in: scope }, month }).lean(),
    load(user.organization, scope, month),
    monthExpenses(user, { month, propertyId }),
  ])
  const closeOf = new Map(closes.map((c) => [id(c.property), c]))
  const spentAt = groups(expenses)
  return {
    data,
    rows: properties.map((property) => {
      const own = ofProperty(data, property)
      return { property, own, close: closeOf.get(id(property)), figures: figuresOf(own), must: mustDo(own, spentAt.get(id(property)) || []) }
    }),
  }
}

// Without a month: the one that ended last, which is the one to close.
const usual = () => (phaseOf(before(currentMonth())) === 'ENDED' ? before(currentMonth()) : currentMonth())
export const listMonth = async ({ user, month = usual(), propertyId }) => {
  const { rows } = await gather(user, month, propertyId)
  return { month, startsOn: accountsFrom(), phase: phaseOf(month), properties: rows.map(view) }
}

export const getMonth = async ({ user, month, propertyId }) => {
  const { rows: [row] } = await gather(user, month, propertyId)
  if (!row) throw createError('Property not found.', 404)
  const shown = view(row)
  return { month, startsOn: accountsFrom(), phase: phaseOf(month), ...shown, look: LOCKED.includes(shown.status) ? shown.open : await worthALook(user, row.property, row.own, row.figures) }
}

// ── Sending, approving and opening again ──
const onlyAccountant = (user) => { if (user.role !== 'ACCOUNTANT') throw createError('Only the accountant can do this.', 403) }
const onlyOwner = (user) => { if (!isOwner(user)) throw createError('Only the owner can do this.', 403) }
const within = async (user, propertyIds) => {
  const scope = await scopeOf(user)
  const wanted = [...new Set(propertyIds.map(String))]
  if (wanted.some((p) => !scope.includes(p))) throw createError('This property is not in your list.', 403)
  return Property.find({ _id: { $in: wanted } }).select('name').sort({ name: 1 }).lean()
}
const entry = (user, what, note) => ({ what, by: user._id, byName: user.name || '', note: note || '', at: new Date() })
const pageOf = (month) => `/accounts/month?month=${month}`
const names = (properties) => properties.map((p) => p.name).join(', ')
const accountantsOf = async (organization, properties) =>
  Accountant.distinct('user', { organization, status: 'ACTIVE', properties: { $in: properties.map((p) => p._id) } })

export const sendMonth = async ({ user, month, propertyIds, note }) => {
  onlyAccountant(user)
  const phase = phaseOf(month)
  if (phase === 'BEFORE') throw createError(`Months are closed from ${monthName(startMonth())} on.`, 409)
  if (phase === 'RUNNING') throw createError(`${monthName(month)} is still running. It can be sent once it is over.`, 409)
  const properties = await within(user, propertyIds)
  const { rows } = await gather(user, month)
  const wanted = rows.filter((r) => properties.some((p) => id(p) === id(r.property)))
  for (const row of wanted) {
    if (LOCKED.includes(row.close?.status)) throw createError(`${monthName(month)} is already sent for ${row.property.name}.`, 409)
    if (row.must.length) throw createError(`${row.property.name}: finish what is left first.`, 409)
    // Once a property has started, no month is left out in between.
    const earlier = await MonthClose.findOne({ property: row.property._id, month: { $lt: month }, status: { $in: LOCKED } }).select('_id').lean()
    if (earlier && !(await MonthClose.exists({ property: row.property._id, month: before(month), status: { $in: LOCKED } }))) throw createError(`${row.property.name}: send ${monthName(before(month))} first.`, 409)
  }
  const sent = []
  for (const row of wanted) {
    const look = await worthALook(user, row.property, row.own, row.figures)
    // Closed to changes first, then counted, so nothing slips in between.
    await MonthClose.updateOne({ property: row.property._id, month }, { $setOnInsert: { organization: user.organization, status: 'OPEN' } }, { upsert: true }).catch((error) => { if (error.code !== 11000) throw error })
    const mine = await MonthClose.findOneAndUpdate({ property: row.property._id, month, status: 'OPEN' }, { $set: { status: 'SENT', open: look } }, { returnDocument: 'after' })
    if (!mine) continue
    try {
      const again = (await gather(user, month, id(row.property))).rows[0]
      if (again.must.length) throw createError(`${row.property.name}: something was added just now. Look again.`, 409)
      await MonthClose.updateOne({ _id: mine._id, status: 'SENT' }, { $set: { figures: again.figures }, $push: { history: entry(user, 'SENT', note) } })
    } catch (error) {
      await MonthClose.updateOne({ _id: mine._id, status: 'SENT' }, { $set: { status: 'OPEN', open: [] } })
      throw error
    }
    sent.push(row.property)
  }
  if (!sent.length) throw createError('This was sent just now.', 409)
  await tell([await ownerOf(user.organization)], user, `${monthName(month)} is ready to approve`, `${user.name} sent the accounts of ${names(sent)}.${note ? ` ${note}` : ''}`, pageOf(month))
  return { sent: sent.length }
}

const move = async ({ user, month, propertyIds, from, set, what, note }) => {
  const properties = await within(user, propertyIds)
  const done = []
  for (const p of properties) {
    // Months follow each other: a later one that is sent or closed starts from this one.
    if (set.status === 'OPEN') {
      const next = await MonthClose.findOne({ property: p._id, month: { $gt: month }, status: { $in: LOCKED } }).sort({ month: -1 }).select('month').lean()
      if (next) throw createError(`${p.name}: open ${monthName(next.month)} first.`, 409)
    }
    const saved = await MonthClose.findOneAndUpdate({ organization: user.organization, property: p._id, month, status: from, figures: { $ne: null } }, { $set: set, $push: { history: entry(user, what, note) } }, { returnDocument: 'after' })
    if (saved) done.push(p)
  }
  if (!done.length) throw createError('This month was changed just now. Look again.', 409)
  return done
}
const OPENED = { status: 'OPEN', figures: null, open: [] }

export const takeBackMonth = async ({ user, month, propertyIds }) => {
  onlyAccountant(user)
  return { opened: (await move({ user, month, propertyIds, from: 'SENT', set: OPENED, what: 'TAKEN_BACK' })).length }
}
export const approveMonth = async ({ user, month, propertyIds, note }) => {
  onlyOwner(user)
  const done = await move({ user, month, propertyIds, from: 'SENT', set: { status: 'CLOSED' }, what: 'APPROVED', note })
  await tell(await accountantsOf(user.organization, done), user, `${monthName(month)} is closed`, `The owner approved the accounts of ${names(done)}.`, pageOf(month))
  return { closed: done.length }
}
export const sendBackMonth = async ({ user, month, propertyIds, note }) => {
  onlyOwner(user)
  const done = await move({ user, month, propertyIds, from: 'SENT', set: OPENED, what: 'SENT_BACK', note })
  await tell(await accountantsOf(user.organization, done), user, `${monthName(month)} was sent back`, `${names(done)}: ${note}`, pageOf(month))
  return { opened: done.length }
}
export const reopenMonth = async ({ user, month, propertyIds, note }) => {
  onlyOwner(user)
  const done = await move({ user, month, propertyIds, from: 'CLOSED', set: OPENED, what: 'REOPENED', note })
  await tell(await accountantsOf(user.organization, done), user, `${monthName(month)} is open again`, `${names(done)}: ${note}`, pageOf(month))
  return { opened: done.length }
}

// ── First screen ── the month that ended last, and anything waiting for the owner.
export const closingSummary = async ({ user, propertyId }) => {
  const properties = narrowed(await scopeOf(user), propertyId)
  const month = before(currentMonth())
  const [waiting, closes] = await Promise.all([
    MonthClose.find({ property: { $in: properties }, status: 'SENT' }).select('month').sort({ month: 1 }).lean(),
    MonthClose.find({ property: { $in: properties }, month }).select('status').lean(),
  ])
  if (month < startMonth() && !waiting.length) return null
  const of = (status) => closes.filter((c) => c.status === status).length
  return { month, properties: properties.length, sent: of('SENT'), closed: of('CLOSED'), waiting: waiting.length, waitingMonth: waiting[0]?.month || null }
}

// ── The file for the CA ── the rows behind the figures. No phone numbers or ID numbers.
const nameOf = (x) => x.tenant?.name || x.guest?.name || ''
export const exportMonth = async ({ user, month, propertyId }) => {
  const { data, rows } = await gather(user, month, propertyId)
  const { first, last } = daysOfMonth(month)
  const place = new Map(rows.map((r) => [id(r.property), r.property.name]))
  const at = (x) => place.get(id(x.property))
  const stays = await Allocation.find({ _id: { $in: data.dues.map((d) => d.allocation).filter(Boolean) } }).select('room').populate('room', 'roomNumber').lean()
  const room = new Map(stays.map((s) => [id(s), s.room?.roomNumber || '']))
  const pots = [['SECURITY', data.deposits, securityEvents], ['ADVANCE', data.advances, advanceEvents], ['BOOKING', data.bookings, bookingEvents]]
  const byDay = (a, b) => a.day.localeCompare(b.day)
  return {
    month, phase: phaseOf(month),
    properties: rows.map((r) => { const { property, status, figures } = view(r); return { name: property.name, status, figures } }),
    rent: data.payments.map((p) => ({ day: paymentDay(p), property: at(p), name: nameOf(p), billingMonth: p.billingMonth, way: wayOf(p), reference: p.transactionReference || '', receipt: p.receiptNumber || '', amount: p.amount })).sort(byDay),
    bills: data.dues.filter((d) => d.status !== 'CANCELLED').map((d) => ({ property: at(d), room: room.get(id(d.allocation)) || '', name: nameOf(d), asked: d.amount, received: d.paidAmount, left: Math.max(0, d.amount - d.paidAmount) }))
      .sort((a, b) => a.property.localeCompare(b.property) || a.room.localeCompare(b.room, 'en', { numeric: true })),
    expenses: data.expenses.map((e) => ({ day: dayOf(e.expenseDate), property: at(e), category: e.category, type: e.otherType || '', salaryMonth: e.salaryMonth || '', paidTo: e.paidTo || '', description: e.description || '', method: e.paymentMethod, reference: e.reference || '', paidBy: e.paidByName || '', bill: Boolean(e.hasBill), amount: e.amount })),
    salaries: data.payrolls.map((p) => ({ property: at(p), name: p.employee?.name || '', work: p.employee?.designation || '', gross: p.grossPay, bonus: p.bonus, deductions: p.deductions, advance: p.advanceRecovered, net: p.netPay, paidOn: p.paidOn, method: p.paymentMethod || '', reference: p.reference || '' })),
    held: pots.flatMap(([pot, list, eventsOf]) => list.flatMap((x) => eventsOf(x).filter((e) => e.day >= first && e.day <= last).map((e) => ({ day: e.day, property: at(x), name: nameOf(x), pot, kind: e.kind, way: e.way || '', amount: e.amount })))).sort(byDay),
    balances: pots.flatMap(([pot, list, eventsOf]) => {
      const left = new Map()
      for (const x of list) {
        const amount = eventsOf(x).filter((e) => e.day <= last).reduce((t, e) => t + (e.kind === 'IN' ? e.amount : -e.amount), 0)
        const key = `${id(x.property)}|${id(x.tenant || x)}`
        left.set(key, { property: at(x), name: nameOf(x), pot, amount: (left.get(key)?.amount || 0) + amount })
      }
      return [...left.values()].filter((b) => b.amount)
    }).sort((a, b) => a.property.localeCompare(b.property) || a.name.localeCompare(b.name)),
  }
}
