// Matching the bank statement with the app, both ways. The file is read in the browser; only the day, amount and
// transaction numbers of each line come here. No payment or expense is changed.
import AccountQuestion from '../models/AccountQuestion.js'
import AdvanceRent from '../models/AdvanceRent.js'
import BankAccount from '../models/BankAccount.js'
import BankLine from '../models/BankLine.js'
import BankStatement from '../models/BankStatement.js'
import Booking from '../models/Booking.js'
import Deposit from '../models/Deposit.js'
import Expense from '../models/Expense.js'
import Payment from '../models/Payment.js'
import Property from '../models/Property.js'
import '../models/Tenant.js'
import { accountsFrom } from '../utils/accountRules.js'
import { REASONS, freeFor, matchBank, refsIn, sameAmount, sortNewLines } from '../utils/bankRules.js'
import { currentMonth, dayRange, monthRange } from '../utils/moneyDates.js'
import { addDays, todayInIndia } from '../utils/passRules.js'
import { createError, isOwner } from './access.js'
import { scopeOf } from './accountsService.js'

const id = (value) => String(value?._id || value)
const dayOf = (value) => todayInIndia(new Date(value))
// Razorpay ('ONLINE') pays out many payments in one sum, so those are not looked for one by one.
const BANK = ['UPI', 'BANK_TRANSFER', 'CARD']
// How far around a month to look, for an entry that was written down late.
const AROUND_DAYS = 45

const monthDays = (month) => {
  const { start, end } = monthRange(month)
  return { first: dayOf(start), last: addDays(dayOf(end), -1) }
}

// Everything the app says went through a bank from one day to another.
const entriesBetween = async (organization, from, to) => {
  const dates = { $gte: dayRange(from).start, $lt: dayRange(to).end }
  const days = { $gte: from, $lte: to }
  const [payments, deposits, advances, bookings, expenses] = await Promise.all([
    Payment.find({ organization, method: { $in: BANK }, status: { $in: ['PENDING', 'VERIFIED'] }, paymentDate: dates }).select('amount paymentDate transactionReference status tenant property').populate('tenant', 'name').lean(),
    Deposit.find({ organization, $or: [{ receivedOn: days }, { 'receipts.receivedOn': days }, { 'settlement.settledOn': days }] }).select('amount method receivedOn receipts settlement tenant property').populate('tenant', 'name').lean(),
    AdvanceRent.find({ organization, $or: [{ receivedOn: dates }, { 'refunds.at': dates }] }).select('amount method receivedOn reference status refunds tenant property').populate('tenant', 'name').lean(),
    // After move-in the token is already part of the rent and the security.
    Booking.find({ organization, status: { $ne: 'COMPLETED' }, $or: [{ 'receipts.receivedOn': days }, { 'refund.on': days }] }).select('receipts refund guest tenant property').populate('tenant', 'name').lean(),
    Expense.find({ organization, paymentMethod: { $in: BANK }, status: 'ACTIVE', expenseDate: dates }).select('amount paymentMethod expenseDate reference category otherType paidTo property').lean(),
  ])
  const list = []
  const add = (key, kind, direction, method, day, amount, reference, about, property, more) => {
    if (BANK.includes(method) && amount > 0 && day >= from && day <= to) {
      list.push({ key, kind, direction, day, amount, reference: reference || null, refs: refsIn(reference), about: about || '', property: id(property), ...more })
    }
  }
  for (const p of payments) add(`PAYMENT:${id(p)}`, 'RENT', 'IN', 'UPI', dayOf(p.paymentDate), p.amount, p.transactionReference, p.tenant?.name, p.property, { waiting: p.status === 'PENDING' })
  for (const d of deposits) {
    const receipts = d.receipts?.length ? d.receipts : [{ _id: 'first', amount: d.amount, method: d.method, receivedOn: d.receivedOn }]
    receipts.forEach((r, i) => add(`SECURITY:${id(d)}:${r._id || i}`, 'SECURITY', 'IN', r.method, r.receivedOn, r.amount, r.reference, d.tenant?.name, d.property))
    const s = d.settlement
    if (s?.settledOn) add(`SECURITY_BACK:${id(d)}`, 'SECURITY_BACK', 'OUT', s.refundMethod, s.settledOn, s.refundAmount, null, d.tenant?.name, d.property)
  }
  for (const a of advances) {
    if (a.status === 'ACTIVE') add(`ADVANCE:${id(a)}`, 'ADVANCE', 'IN', a.method, dayOf(a.receivedOn), a.amount, a.reference, a.tenant?.name, a.property)
    a.refunds?.forEach((r, i) => add(`ADVANCE_BACK:${id(a)}:${i}`, 'ADVANCE_BACK', 'OUT', r.method, dayOf(r.at), r.amount, r.reference, a.tenant?.name, a.property))
  }
  for (const b of bookings) {
    const name = b.tenant?.name || b.guest?.name
    b.receipts?.forEach((r, i) => add(`BOOKING:${id(b)}:${r._id || i}`, 'BOOKING', 'IN', r.method, r.receivedOn, r.amount, r.reference, name, b.property))
    if (b.refund?.on) add(`BOOKING_BACK:${id(b)}`, 'BOOKING_BACK', 'OUT', b.refund.method, b.refund.on, b.refund.amount, null, name, b.property)
  }
  for (const e of expenses) {
    const type = e.category === 'OTHER' && e.otherType ? e.otherType : e.category
    add(`EXPENSE:${id(e)}`, 'EXPENSE', 'OUT', e.paymentMethod, dayOf(e.expenseDate), e.amount, e.reference, [type, e.paidTo].filter(Boolean).join(' · '), e.property, { type, expense: id(e) })
  }
  return list
}

// An entry of a property this person does not check: that it is there, not whose it is.
const viewer = async (user) => {
  const scope = await scopeOf(user)
  if (!scope.length && !isOwner(user)) throw createError('Ask the owner to choose the properties you should check.', 403)
  const names = new Map((await Property.find({ _id: { $in: scope } }).select('name').lean()).map((p) => [id(p), p.name]))
  return {
    scope,
    entry: (e) => (names.has(e.property)
      ? { key: e.key, kind: e.kind, day: e.day, amount: e.amount, reference: e.reference, about: e.about, property: names.get(e.property), waiting: Boolean(e.waiting), type: e.type, expense: e.expense }
      : { key: e.key, kind: e.kind, day: e.day, amount: e.amount, about: '', property: 'Another property' }),
  }
}

// Lines and entries around these days, put together.
const around = async (organization, first, last) => {
  const from = addDays(first, -AROUND_DAYS)
  const to = addDays(last, AROUND_DAYS)
  const [lines, entries] = await Promise.all([BankLine.find({ organization, day: { $gte: from, $lte: to } }).lean(), entriesBetween(organization, from, to)])
  return { lines, entries, ...matchBank({ lines, entries }) }
}

const questionsOf = async (lines) =>
  new Map((await AccountQuestion.find({ kind: 'BANK', entry: { $in: lines.map((l) => l._id) }, status: { $ne: 'CLOSED' } }).select('entry status').lean()).map((q) => [id(q.entry), q.status]))

const lineView = (line, state, see, question = null) => ({
  _id: line._id, account: line.account, day: line.day, direction: line.direction, amount: line.amount, refs: line.refs,
  reason: line.reason, note: line.note, byName: line.byName, at: line.at, question,
  state: state.state, chosen: Boolean(state.chosen), changed: Boolean(state.changed), entries: state.entries.map(see.entry), maybe: state.maybe.map(see.entry),
})

const openState = (s) => s === 'MISSING' || s === 'DIFFERENT'
const SHOW = {
  LEFT: (l) => openState(l.state), IN: (l) => l.direction === 'IN', OUT: (l) => l.direction === 'OUT', ALL: () => true,
  MATCHED: (l) => l.state === 'MATCHED', EXPLAINED: (l) => l.state === 'EXPLAINED', QUESTION: (l) => Boolean(l.question),
}
export const SHOWS = Object.keys(SHOW)

const coveredBy = (accounts, statements) => {
  const active = accounts.filter((a) => a.active)
  return (day) => active.length > 0 && active.every((a) => statements.some((s) => id(s.account) === id(a) && s.from <= day && s.to >= day))
}

const monthBank = async ({ user, month = currentMonth(), propertyId }) => {
  const see = await viewer(user)
  if (propertyId && !see.scope.includes(String(propertyId))) throw createError('This property is not in your list.', 403)
  const { organization } = user
  const { first, last } = monthDays(month)
  const [accounts, statements, found] = await Promise.all([
    BankAccount.find({ organization }).select('name active').sort({ active: -1, name: 1 }).lean(),
    BankStatement.find({ organization, from: { $lte: last }, to: { $gte: first } }).select('account from to lines byName createdAt').sort({ createdAt: -1 }).lean(),
    around(organization, first, last),
  ])
  const inMonth = (x) => x.day >= first && x.day <= last
  const rows = found.lines.filter(inMonth)
  const questions = await questionsOf(rows)
  const lines = rows.map((l) => lineView(l, found.states.get(id(l)), see, questions.get(id(l)))).sort((a, b) => b.day.localeCompare(a.day) || b.amount - a.amount)
  const covered = coveredBy(accounts, statements)
  const notInBank = found.entries
    .filter((e) => inMonth(e) && e.day >= accountsFrom() && !found.used.has(e.key) && see.scope.includes(e.property) && (!propertyId || e.property === String(propertyId)) && covered(e.day))
    .sort((a, b) => b.day.localeCompare(a.day)).map((e) => ({ ...see.entry(e), direction: e.direction }))
  return { month, accounts, statements, lines, notInBank }
}

const count = (rows) => ({ count: rows.length, amount: rows.reduce((t, l) => t + l.amount, 0) })
const totals = ({ lines, notInBank }) => ({
  in: count(lines.filter(SHOW.IN)), out: count(lines.filter(SHOW.OUT)), left: count(lines.filter(SHOW.LEFT)), matched: count(lines.filter(SHOW.MATCHED)),
  explained: count(lines.filter(SHOW.EXPLAINED)), notInBank: count(notInBank),
})

export const getBank = async ({ user, month, accountId, propertyId, show = 'LEFT' }) => {
  const data = await monthBank({ user, month, propertyId })
  const lines = accountId ? data.lines.filter((l) => id(l.account) === String(accountId)) : data.lines
  return { month: data.month, startsOn: accountsFrom(), accounts: data.accounts, statements: data.statements, notInBank: data.notInBank, totals: totals({ ...data, lines }), lines: lines.filter(SHOW[show]) }
}

// For the first screen.
export const bankSummary = async ({ user, month, propertyId }) => {
  if (!(await BankAccount.exists({ organization: user.organization, active: true })) || !(await scopeOf(user)).length) return null
  const data = await monthBank({ user, month, propertyId })
  return { ...totals(data), uploaded: data.statements.length > 0 }
}

// ── Accounts ──
const onlyOwner = (user) => { if (!isOwner(user)) throw createError('Only the owner can do this.', 403) }
export const addAccount = async ({ user, name }) => {
  onlyOwner(user)
  if (await BankAccount.exists({ organization: user.organization, name })) throw createError('There is already an account with this name.', 409)
  const { _id, active } = await BankAccount.create({ organization: user.organization, name, createdBy: user._id })
  return { _id, name, active }
}
export const updateAccount = async ({ user, accountId, name, active }) => {
  onlyOwner(user)
  if (name && (await BankAccount.exists({ organization: user.organization, name, _id: { $ne: accountId } }))) throw createError('There is already an account with this name.', 409)
  const saved = await BankAccount.findOneAndUpdate({ _id: accountId, organization: user.organization }, { $set: { ...(name ? { name } : {}), ...(active === undefined ? {} : { active }) } }, { returnDocument: 'after' }).select('name active').lean()
  if (!saved) throw createError('Bank account not found.', 404)
  return saved
}

// ── Statements ──
export const saveStatement = async ({ user, accountId, lines }) => {
  await viewer(user)
  const { organization } = user
  const account = await BankAccount.findOne({ _id: accountId, organization, active: true }).select('name').lean()
  if (!account) throw createError('Bank account not found.', 404)
  if (lines.some((l) => l.day > todayInIndia())) throw createError('This file has days that are still to come. Check that it is the right file.', 400)
  const wanted = lines.filter((l) => l.day >= accountsFrom()).map((l) => ({ ...l, refs: refsIn(l.refs.join(' ')).slice(0, 8) }))
  const older = lines.length - wanted.length
  if (!wanted.length) throw createError(`Matching starts on ${accountsFrom().split('-').reverse().join('/')}. Every line in this file is older.`, 400)

  const days = wanted.map((l) => l.day).sort()
  const [from, to] = [days[0], days.at(-1)]
  const saved = await BankLine.find({ account: accountId, day: { $gte: from, $lte: to } }).select('day direction amount refs n').lean()
  const { known, fresh } = sortNewLines(wanted, saved)
  const statement = new BankStatement({ organization, account: accountId, from, to, lines: wanted.length, by: user._id, byName: user.name || '' })
  // Each line is written with its place among equal lines, so the same file sent twice at once cannot double it.
  const written = await BankLine.bulkWrite([
    ...known.map((l) => ({ updateOne: { filter: { _id: l._id }, update: { $addToSet: { statements: statement._id } } } })),
    ...fresh.map(({ day, direction, amount, n, refs }) => ({
      updateOne: { filter: { account: account._id, day, direction, amount, n }, update: { $setOnInsert: { organization, refs }, $addToSet: { statements: statement._id } }, upsert: true },
    })),
  ], { ordered: false }).catch(async (error) => {
    await BankLine.updateMany({ account: account._id, statements: statement._id }, { $pull: { statements: statement._id } })
    throw error.code === 11000 ? createError('This statement is being read already. Wait a moment and look again.', 409) : error
  })
  await statement.save()
  return { statementId: statement._id, from, to, added: written.upsertedCount, already: wanted.length - written.upsertedCount, older }
}

export const removeStatement = async ({ user, statementId }) => {
  await viewer(user)
  const statement = await BankStatement.findOneAndDelete({ _id: statementId, organization: user.organization })
  if (!statement) throw createError('Statement not found.', 404)
  await BankLine.updateMany({ account: statement.account, statements: statement._id }, { $pull: { statements: statement._id } })
  const gone = await BankLine.find({ account: statement.account, statements: { $size: 0 } }).distinct('_id')
  await BankLine.deleteMany({ _id: { $in: gone }, statements: { $size: 0 } })
  await closeQuestions(user, gone)
  return { removed: gone.length }
}

// ── One line ──
const closeQuestions = (user, lineIds) =>
  AccountQuestion.updateMany({ organization: user.organization, kind: 'BANK', entry: { $in: lineIds }, status: { $ne: 'CLOSED' } }, { $set: { status: 'CLOSED', closedByName: user.name || '', closedAt: new Date() } })

const lineOf = async (user, lineId) => {
  const see = await viewer(user)
  const line = await BankLine.findOne({ _id: lineId, organization: user.organization }).lean()
  if (!line) throw createError('This bank line was not found.', 404)
  return { see, line, found: await around(user.organization, line.day, line.day) }
}

export const getLine = async ({ user, lineId }) => {
  const { see, line, found } = await lineOf(user, lineId)
  const [account, questions] = await Promise.all([
    BankAccount.findById(line.account).select('name').lean(),
    AccountQuestion.find({ kind: 'BANK', entry: line._id }).sort({ createdAt: -1 }).lean(),
  ])
  const state = found.states.get(id(line))
  return { ...lineView(line, state, see), accountName: account?.name, reasons: REASONS[line.direction], choices: openState(state.state) ? freeFor(line, found.entries, found.used).slice(0, 40).map(see.entry) : [], questions }
}

const decide = async (user, line, change) => {
  await BankLine.updateOne({ _id: line._id }, { $set: { links: [], reason: null, note: '', byName: user.name || '', at: new Date(), ...change } })
  return getLine({ user, lineId: line._id })
}

export const linkLine = async ({ user, lineId, keys }) => {
  const { line, found } = await lineOf(user, lineId)
  // What this line holds now may be chosen again; what another line holds may not.
  const own = found.states.get(id(line)).entries.map((e) => e.key)
  const wanted = [...new Set(keys)]
  const chosen = found.entries.filter((e) => wanted.includes(e.key) && e.direction === line.direction && (!found.used.has(e.key) || own.includes(e.key)))
  if (chosen.length !== wanted.length) throw createError('One of these entries was changed or is already matched. Look again.', 409)
  if (!sameAmount(chosen.reduce((t, e) => t + e.amount, 0), line.amount)) throw createError('The entries do not add up to the bank amount.', 400)
  await closeQuestions(user, [line._id])
  return decide(user, line, { links: wanted })
}

export const explainLine = async ({ user, lineId, reason, note }) => {
  const { line } = await lineOf(user, lineId)
  if (!REASONS[line.direction].includes(reason)) throw createError('Choose a reason.', 400)
  await closeQuestions(user, [line._id])
  return decide(user, line, { reason, note: note || '' })
}

export const resetLine = async ({ user, lineId }) => decide(user, (await lineOf(user, lineId)).line, { byName: '', at: null })
