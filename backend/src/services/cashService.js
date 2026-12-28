// The cash each manager holds: what they took, less what they spent, gave back or handed to the owner.
// Nothing is entered twice: it is read from the payments, security, advances, bookings and expenses already recorded.
import AdvanceRent from '../models/AdvanceRent.js'
import Booking from '../models/Booking.js'
import CashHandover from '../models/CashHandover.js'
import CashStart from '../models/CashStart.js'
import Deposit from '../models/Deposit.js'
import Expense from '../models/Expense.js'
import Organization from '../models/Organization.js'
import Payment from '../models/Payment.js'
import User from '../models/User.js'
import '../models/Tenant.js'
import { dayRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { createError, isOwner } from './access.js'
import { DEPOSIT_NOTE } from './depositService.js'
import { createNotifications } from './notificationService.js'

const HOLDERS = ['PROPERTY_MANAGER', 'STAFF']
const LISTED = 200
const id = (value) => String(value?._id || value)
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const dayOf = (value) => todayInIndia(new Date(value))

// Every cash entry of these people from their first counted day on: Map(user id -> entries). An amount above
// zero came in, below zero went out.
const entriesFor = async (organization, starts) => {
  const result = new Map(starts.map((s) => [id(s.user), []]))
  if (!starts.length) return result
  const users = starts.map((s) => s.user)
  const from = new Map(starts.map((s) => [id(s.user), s.from]))
  const first = starts.map((s) => s.from).sort()[0]
  const since = { $gte: dayRange(first).start }
  const mine = { $in: users }

  const [payments, deposits, advances, bookings, expenses] = await Promise.all([
    // Rent "paid" out of the security is written as cash, but no cash changed hands.
    Payment.find({ organization, method: 'CASH', status: { $in: ['PENDING', 'VERIFIED'] }, paymentDate: since, notes: { $not: new RegExp(`^${DEPOSIT_NOTE}`) }, $or: [{ recordedBy: mine }, { verifiedBy: mine }] })
      .select('amount paymentDate recordedBy verifiedBy tenant property').populate('recordedBy', 'role').populate('tenant', 'name').lean(),
    Deposit.find({ organization, $or: [{ recordedBy: mine }, { 'receipts.recordedBy': mine }, { 'settlement.settledBy': mine }] })
      .select('amount method receivedOn recordedBy receipts settlement tenant property').populate('tenant', 'name').lean(),
    AdvanceRent.find({ organization, $or: [{ takenBy: mine }, { 'refunds.by': mine }] })
      .select('amount method receivedOn takenBy refunds status tenant property').populate('tenant', 'name').lean(),
    // After move-in the token is already part of the rent and the security.
    Booking.find({ organization, status: { $ne: 'COMPLETED' }, $or: [{ 'receipts.recordedBy': mine }, { cancelledBy: mine }] })
      .select('receipts refund cancelledBy guest tenant property').populate('tenant', 'name').lean(),
    // Cash leaves the manager who spent it, whoever entered it. When an employee spent it, or nobody was named,
    // it came out of the hands of whoever entered it. What the owner spent is no manager's cash.
    Expense.find({
      organization, paymentMethod: 'CASH', status: 'ACTIVE', expenseDate: since,
      $or: [{ paidByUser: mine }, { recordedBy: mine, paidByUser: null, $or: [{ paidByName: null }, { paidByEmployee: { $ne: null } }] }],
    })
      .select('amount expenseDate recordedBy paidByUser category paidTo description property').populate('recordedBy', 'name').lean(),
  ])

  const add = (user, day, kind, amount, about, property) => {
    const list = result.get(id(user))
    if (list && amount && day >= from.get(id(user))) list.push({ day, kind, amount, about: about || '', property })
  }
  for (const p of payments) {
    // A resident who says they paid cash gave it to whoever confirmed it.
    const holder = p.recordedBy?.role === 'TENANT' ? p.verifiedBy : p.recordedBy
    add(holder, dayOf(p.paymentDate), 'RENT', p.amount, p.tenant?.name, p.property)
  }
  for (const d of deposits) {
    const receipts = d.receipts?.length ? d.receipts : [{ amount: d.amount, method: d.method, receivedOn: d.receivedOn, recordedBy: d.recordedBy }]
    for (const r of receipts) if (r.method === 'CASH') add(r.recordedBy || d.recordedBy, r.receivedOn, 'SECURITY', r.amount, d.tenant?.name, d.property)
    const s = d.settlement
    if (s?.refundMethod === 'CASH') add(s.settledBy, s.settledOn, 'SECURITY_BACK', -s.refundAmount, d.tenant?.name, d.property)
  }
  for (const a of advances) {
    if (a.status === 'ACTIVE' && a.method === 'CASH') add(a.takenBy, dayOf(a.receivedOn), 'ADVANCE', a.amount, a.tenant?.name, a.property)
    for (const r of a.refunds) if (r.method === 'CASH') add(r.by, dayOf(r.at), 'ADVANCE_BACK', -r.amount, a.tenant?.name, a.property)
  }
  for (const b of bookings) {
    const name = b.tenant?.name || b.guest?.name
    for (const r of b.receipts) if (r.method === 'CASH') add(r.recordedBy, r.receivedOn, 'BOOKING', r.amount, name, b.property)
    if (b.refund?.method === 'CASH' && b.refund.amount) add(b.cancelledBy, b.refund.on, 'BOOKING_BACK', -b.refund.amount, name, b.property)
  }
  for (const e of expenses) {
    const spender = e.paidByUser || e.recordedBy
    const about = e.paidTo || e.description || e.category
    add(spender, dayOf(e.expenseDate), 'EXPENSE', -e.amount, id(spender) === id(e.recordedBy) ? about : `${about} · entered by ${e.recordedBy?.name || 'someone else'}`, e.property)
  }
  return result
}

const handoverView = (h) => ({ _id: h._id, user: h.user, amount: h.amount, day: h.day, note: h.note, status: h.status, byName: h.byName, answeredByName: h.answeredByName, answeredAt: h.answeredAt, reason: h.reason })

// The cash book of each of these people. Someone whose cash is not counted yet has `start: null`.
export const booksFor = async (organization, people) => {
  const users = people.map((p) => p._id)
  const starts = await CashStart.find({ organization, user: { $in: users } }).lean()
  const [entries, handovers] = await Promise.all([
    entriesFor(organization, starts),
    CashHandover.find({ organization, user: { $in: users } }).sort({ day: -1, _id: -1 }).lean(),
  ])
  const startOf = new Map(starts.map((s) => [id(s.user), s]))
  return people.map((person) => {
    const start = startOf.get(id(person))
    const book = { user: { _id: person._id, name: person.name, phone: person.phone, active: person.status === 'ACTIVE' }, start: null }
    if (!start) return book
    const given = handovers.filter((h) => id(h.user) === id(person) && h.day >= start.from)
    const list = [
      ...entries.get(id(person)),
      ...given.filter((h) => h.status === 'CONFIRMED').map((h) => ({ day: h.day, kind: 'HANDED_OVER', amount: -h.amount, about: h.note })),
    ].sort((a, b) => b.day.localeCompare(a.day))
    const total = (match) => list.filter(match).reduce((sum, e) => sum + e.amount, 0)
    const taken = total((e) => e.amount > 0)
    const handed = -total((e) => e.kind === 'HANDED_OVER')
    const spent = -total((e) => e.amount < 0) - handed
    const waiting = given.filter((h) => h.status === 'WAITING').reduce((sum, h) => sum + h.amount, 0)
    return { ...book, start: { from: start.from, amount: start.amount, byName: start.byName }, taken, spent, handed, inHand: start.amount + taken - spent - handed, waiting, entries: list, handovers: given.map(handoverView) }
  })
}

const holderFor = async (user, userId) => {
  const person = await User.findOne({ _id: userId, organization: user.organization, role: { $in: HOLDERS } }).select('name phone status').lean()
  if (!person) throw createError('Manager not found.', 404)
  return person
}
const onlyOwner = (user) => { if (!isOwner(user)) throw createError('Only the owner can do this.', 403) }
const mustSee = (user) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  if (!isOwner(user) && !HOLDERS.includes(user.role)) throw createError('You are not authorized to see this.', 403)
}

const tell = (recipients, user, title, message) =>
  createNotifications({ recipients, organization: user.organization, type: 'GENERAL', title, message, data: { page: '/cash' }, createdBy: user._id })
    .catch((error) => console.error('[cash] could not notify:', error.message))

// Everyone's cash, for the owner.
export const listCash = async (user) => {
  mustSee(user)
  onlyOwner(user)
  const people = await User.find({ organization: user.organization, role: { $in: HOLDERS } }).select('name phone status').sort({ name: 1 }).lean()
  const books = await booksFor(user.organization, people)
  return books
    .filter((b) => b.user.active || b.start) // someone who left may still hold cash
    .map(({ entries, handovers, ...book }) => ({ ...book, toConfirm: (handovers || []).filter((h) => h.status === 'WAITING') }))
}

// One person's cash book. A manager sees only their own.
export const getCashBook = async ({ user, userId }) => {
  mustSee(user)
  if (!isOwner(user) && id(user) !== String(userId)) throw createError('You can see only your own cash.', 403)
  const [book] = await booksFor(user.organization, [await holderFor(user, userId)])
  return book.start ? { ...book, more: Math.max(0, book.entries.length - LISTED), entries: book.entries.slice(0, LISTED) } : book
}

export const startCash = async ({ user, userId, from, amount }) => {
  mustSee(user)
  onlyOwner(user)
  const person = await holderFor(user, userId)
  if (from > todayInIndia()) throw createError('The day cannot be after today.', 400)
  if (await CashHandover.exists({ organization: user.organization, user: person._id, status: 'WAITING' })) throw createError('First confirm or refuse the cash that is waiting.', 409)
  await CashStart.findOneAndUpdate({ user: person._id }, { $set: { organization: user.organization, from, amount, by: user._id, byName: user.name || '' } }, { upsert: true })
  await tell([person._id], user, 'Your cash is now counted', `From ${from.split('-').reverse().join('/')}, starting with ${rupees(amount)}.`)
  return getCashBook({ user, userId })
}

// A manager writes what they gave; it waits for the owner. The owner's own entry is confirmed at once.
export const handOver = async ({ user, userId, amount, day, note }) => {
  mustSee(user)
  const owner = isOwner(user)
  if (owner && !userId) throw createError('Choose who gave the cash.', 400)
  const book = await getCashBook({ user, userId: userId || user._id })
  if (!book.start) throw createError(owner ? 'First set the day from which this cash is counted.' : 'The owner has not started counting your cash yet.', 409)
  if (day > todayInIndia()) throw createError('The day cannot be after today.', 400)
  if (day < book.start.from) throw createError(`Cash is counted from ${book.start.from.split('-').reverse().join('/')}.`, 400)
  const free = book.inHand - book.waiting
  if (amount > free) throw createError(`Only ${rupees(Math.max(0, free))} is in hand${book.waiting ? ` besides the ${rupees(book.waiting)} waiting` : ''}. If there is more, a cash payment has not been entered yet.`, 400)
  const same = { organization: user.organization, user: book.user._id, amount, day, status: { $in: ['WAITING', 'CONFIRMED'] }, createdAt: { $gte: new Date(Date.now() - 60 * 1000) } }
  if (await CashHandover.exists(same)) throw createError('This was just saved. Check the list before saving it again.', 409)

  await CashHandover.create({
    organization: user.organization, user: book.user._id, amount, day, note: note || '', by: user._id, byName: user.name || '',
    ...(owner ? { status: 'CONFIRMED', answeredBy: user._id, answeredByName: user.name || '', answeredAt: new Date() } : {}),
  })
  if (owner) await tell([book.user._id], user, 'Cash received', `${user.name} wrote that you handed over ${rupees(amount)}.`)
  else {
    const org = await Organization.findById(user.organization).select('owner').lean()
    if (org?.owner) await tell([org.owner], user, 'Cash to confirm', `${user.name} says they handed over ${rupees(amount)}. Confirm it once you have it.`)
  }
  return getCashBook({ user, userId: book.user._id })
}

const answer = async (user, filter, set) => {
  const saved = await CashHandover.findOneAndUpdate(
    { organization: user.organization, status: 'WAITING', ...filter },
    { $set: { ...set, answeredBy: user._id, answeredByName: user.name || '', answeredAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('This entry is no longer waiting. Reload the page.', 409)
  return saved
}

export const answerHandover = async ({ user, handoverId, received, reason }) => {
  mustSee(user)
  onlyOwner(user)
  const saved = await answer(user, { _id: handoverId }, received ? { status: 'CONFIRMED' } : { status: 'REFUSED', reason })
  await tell([saved.user], user, received ? 'Cash confirmed' : 'Cash not received', received ? `${user.name} received your ${rupees(saved.amount)}.` : `${user.name} did not receive ${rupees(saved.amount)}: ${reason}. It is still counted with you.`)
  return handoverView(saved)
}

// A manager takes back their own entry while the owner has not answered.
export const cancelHandover = async ({ user, handoverId }) => {
  mustSee(user)
  return handoverView(await answer(user, { _id: handoverId, user: user._id }, { status: 'CANCELLED' }))
}
