// What the accountant does: looks at the expenses and the managers' cash of the properties the owner chose,
// says what is right, and asks about the rest. No amount is ever changed here.
import AccountCheck from '../models/AccountCheck.js'
import AccountQuestion from '../models/AccountQuestion.js'
import Accountant from '../models/Accountant.js'
import BankLine from '../models/BankLine.js'
import CashCount from '../models/CashCount.js'
import Expense from '../models/Expense.js'
import Organization from '../models/Organization.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import User from '../models/User.js'
import { BILL_FROM, accountsFrom, flagsOf, isCountDue, maybeTwice, versionOf, viewOnly } from '../utils/accountRules.js'
import { currentMonth, monthRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { createError, isOwner } from './access.js'
import { bankSummary } from './bankService.js'
import { assertOpenDays } from './monthLock.js'
import { closingSummary } from './monthService.js'
import { booksFor } from './cashService.js'
import { createNotifications } from './notificationService.js'

const id = (value) => String(value?._id || value)
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const LISTED = 200

const BEFORE_START = () => `Checks start on ${accountsFrom().split('-').reverse().join('/')}. Older expenses are only for looking.`
const onlyAccountant = (user) => { if (user.role !== 'ACCOUNTANT') throw createError('Only the accountant can do this.', 403) }

// The properties this person may check: the chosen ones for an accountant, all of them for the owner.
export const scopeOf = async (user) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  if (isOwner(user)) return (await Property.find({ organization: user.organization }).select('_id').lean()).map((p) => id(p))
  if (user.role !== 'ACCOUNTANT') throw createError('You are not authorized to see this.', 403)
  const me = await Accountant.findOne({ user: user._id, organization: user.organization, status: 'ACTIVE' }).select('properties').lean()
  return (me?.properties || []).map(id)
}
export const narrowed = (scope, propertyId) => {
  if (!propertyId) return scope
  if (!scope.includes(String(propertyId))) throw createError('This property is not in your list.', 403)
  return [String(propertyId)]
}

export const ownerOf = async (organization) => (await Organization.findById(organization).select('owner').lean())?.owner || null
export const tell = (recipients, user, title, message, page, property = null) =>
  createNotifications({ recipients: [...new Set(recipients.filter(Boolean).map(id))].filter((r) => r !== id(user)), organization: user.organization, property, type: 'GENERAL', title, message, data: { page }, createdBy: user._id })
    .catch((error) => console.error('[accounts] could not notify:', error.message))

// ── Expenses ──
const FIELDS = 'property category otherType amount paymentMethod expenseDate paidTo paidByName description reference receiptUrl hasBill source status recordedBy createdAt history voidReason'

const checksFor = async (expenses) =>
  new Map((await AccountCheck.find({ kind: 'EXPENSE', entry: { $in: expenses.map((e) => e._id) } }).lean()).map((c) => [id(c.entry), c]))
const questionsFor = async (expenses) =>
  new Map((await AccountQuestion.find({ kind: 'EXPENSE', entry: { $in: expenses.map((e) => e._id) }, status: { $ne: 'CLOSED' } }).select('entry status').lean()).map((q) => [id(q.entry), q]))

const checkState = (expense, check) => {
  const good = check?.version === versionOf(expense)
  return {
    version: versionOf(expense),
    checked: good ? { byName: check.byName, at: check.at } : null,
    changedAfterCheck: Boolean(check && !good),
    viewOnly: viewOnly(expense),
  }
}

export const monthExpenses = async (user, { month = currentMonth(), propertyId }) => {
  const properties = narrowed(await scopeOf(user), propertyId)
  const { start, end } = monthRange(month)
  const all = await Expense.find({ organization: user.organization, property: { $in: properties }, expenseDate: { $gte: start, $lt: end } })
    .select(FIELDS).populate('property', 'name').populate('recordedBy', 'name').sort({ expenseDate: -1, createdAt: -1 }).lean()
  const [checks, questions] = await Promise.all([checksFor(all), questionsFor(all)])
  const twice = maybeTwice(all.filter((e) => e.status === 'ACTIVE'))
  return all.map(({ history, ...e }) => ({
    ...e,
    ...checkState(e, checks.get(id(e))),
    question: questions.get(id(e))?.status || null,
    flags: e.status === 'ACTIVE' ? [...flagsOf(e), ...(twice.has(id(e)) ? ['TWICE'] : [])] : [],
    edited: Boolean(history?.length),
  }))
}

const sum = (rows) => rows.reduce((total, e) => total + e.amount, 0)
const count = (rows) => ({ count: rows.length, amount: sum(rows) })
const totals = (rows) => {
  const active = rows.filter((e) => e.status === 'ACTIVE')
  const flagged = (flag) => active.filter((e) => e.flags.includes(flag)).length
  return {
    all: count(active),
    checked: count(active.filter((e) => e.checked)),
    left: count(active.filter((e) => !e.checked)),
    questions: active.filter((e) => e.question).length,
    noBill: flagged('NO_BILL'), noReference: flagged('NO_REFERENCE'), noPayer: flagged('NO_PAYER'), twice: flagged('TWICE'),
    voided: rows.length - active.length,
  }
}

const SHOW = {
  LEFT: (e) => e.status === 'ACTIVE' && !e.checked,
  ALL: (e) => e.status === 'ACTIVE',
  CHECKED: (e) => e.status === 'ACTIVE' && Boolean(e.checked),
  QUESTION: (e) => e.status === 'ACTIVE' && Boolean(e.question),
  NO_BILL: (e) => e.flags.includes('NO_BILL'),
  NO_REFERENCE: (e) => e.flags.includes('NO_REFERENCE'),
  NO_PAYER: (e) => e.flags.includes('NO_PAYER'),
  TWICE: (e) => e.flags.includes('TWICE'),
  VOIDED: (e) => e.status === 'VOIDED',
}
export const SHOWS = Object.keys(SHOW)

export const listExpenses = async ({ user, month, propertyId, show = 'LEFT' }) => {
  const rows = await monthExpenses(user, { month, propertyId })
  return { month: month || currentMonth(), billFrom: BILL_FROM, startsOn: accountsFrom(), totals: totals(rows), expenses: rows.filter(SHOW[show]) }
}

const oneExpense = async (user, expenseId, select = FIELDS) => {
  const scope = await scopeOf(user)
  const expense = await Expense.findOne({ _id: expenseId, organization: user.organization, property: { $in: scope } }).select(select).populate('property', 'name').populate('recordedBy', 'name role status')
  if (!expense) throw createError('Expense not found.', 404)
  return expense
}

const messageView = (m) => ({ byName: m.byName, text: m.text, at: m.at })
const questionView = (q) => ({
  _id: q._id, kind: q.kind, entry: q.entry, about: q.about, status: q.status, toName: q.toName, to: q.to, askedByName: q.askedByName,
  property: q.property, messages: q.messages.map(messageView), closedByName: q.closedByName, closedAt: q.closedAt, createdAt: q.createdAt, updatedAt: q.updatedAt,
})

// What the accountant said about one expense. Also shown to the manager and owner on the expense itself.
export const accountOf = async (expense) => {
  const [check, questions] = await Promise.all([
    AccountCheck.findOne({ kind: 'EXPENSE', entry: expense._id }).lean(),
    AccountQuestion.find({ kind: 'EXPENSE', entry: expense._id }).sort({ createdAt: -1 }).lean(),
  ])
  return { ...checkState(expense, check), questions: questions.map(questionView) }
}

export const getExpense = async ({ user, expenseId }) => {
  const expense = (await oneExpense(user, expenseId)).toObject()
  return { ...expense, recordedBy: { _id: expense.recordedBy?._id, name: expense.recordedBy?.name }, flags: expense.status === 'ACTIVE' ? flagsOf(expense) : [], ...(await accountOf(expense)) }
}

export const getExpenseBill = async ({ user, expenseId }) => {
  const expense = await oneExpense(user, expenseId, 'bill')
  if (!expense.bill) throw createError('No bill is attached to this expense.', 404)
  return expense.bill
}

const closeQuestions = (user, filter) =>
  AccountQuestion.updateMany({ organization: user.organization, status: { $ne: 'CLOSED' }, ...filter }, { $set: { status: 'CLOSED', closedByName: user.name || '', closedAt: new Date() } })

// "These are right." Each entry carries the version that was on the screen; one that changed meanwhile is left
// out, so nobody says yes to something they have not seen.
export const checkExpenses = async ({ user, entries }) => {
  onlyAccountant(user)
  const scope = await scopeOf(user)
  const seen = new Map(entries.map((e) => [e.id, e.version]))
  const expenses = await Expense.find({ _id: { $in: [...seen.keys()] }, organization: user.organization, property: { $in: scope }, status: 'ACTIVE' }).select(FIELDS).lean()
  if (expenses.some(viewOnly)) throw createError(BEFORE_START(), 409)
  const same = expenses.filter((e) => versionOf(e) === seen.get(id(e)))
  if (same.length) {
    await AccountCheck.bulkWrite(same.map((e) => ({
      updateOne: {
        filter: { kind: 'EXPENSE', entry: e._id },
        update: { $set: { organization: user.organization, property: e.property, version: versionOf(e), by: user._id, byName: user.name || '', at: new Date() } },
        upsert: true,
      },
    })))
    await closeQuestions(user, { kind: 'EXPENSE', entry: { $in: same.map((e) => e._id) } })
  }
  if (!same.length) throw createError('This entry was changed just now. Look at it again.', 409)
  return { checked: same.length, changed: seen.size - same.length }
}

export const uncheckExpense = async ({ user, expenseId }) => {
  onlyAccountant(user)
  const expense = await oneExpense(user, expenseId)
  await assertOpenDays(expense.property._id, [expense.expenseDate])
  await AccountCheck.deleteOne({ kind: 'EXPENSE', entry: expense._id })
  return { checked: false }
}

// ── Cash with managers ──
const managersIn = async (user, properties) => {
  const ids = await PropertyManagerAssignment.distinct('manager', { property: { $in: properties } })
  return User.find({ _id: { $in: ids }, organization: user.organization, role: 'PROPERTY_MANAGER' }).select('name phone status').sort({ name: 1 }).lean()
}
const countView = (c) => ({ _id: c._id, day: c.day, at: c.createdAt, expected: c.expected, waiting: c.waiting, counted: c.counted, difference: c.counted - c.expected, note: c.note, byName: c.byName })
const lastCounts = async (organization, people, limit = 1) => {
  const lists = await Promise.all(people.map((p) => CashCount.find({ organization, user: p._id }).sort({ createdAt: -1 }).limit(limit).lean()))
  return new Map(people.map((p, i) => [id(p), lists[i].map(countView)]))
}

export const listCashToCount = async ({ user, propertyId }) => {
  const people = await managersIn(user, narrowed(await scopeOf(user), propertyId))
  const [books, counts] = await Promise.all([booksFor(user.organization, people), lastCounts(user.organization, people)])
  return books.filter((b) => b.user.active || b.start).map((b) => {
    const last = counts.get(id(b.user))[0] || null
    return {
      user: { _id: b.user._id, name: b.user.name, active: b.user.active }, start: b.start,
      ...(b.start ? { taken: b.taken, spent: b.spent, handed: b.handed, inHand: b.inHand, waiting: b.waiting } : {}),
      last, due: Boolean(b.start) && isCountDue(last?.day, todayInIndia()),
    }
  })
}

const managerInScope = async (user, userId) => {
  const scope = await scopeOf(user)
  const person = (await managersIn(user, scope)).find((p) => id(p) === String(userId))
  if (!person) throw createError('Manager not found.', 404)
  return { person, scope }
}

export const getCashToCount = async ({ user, userId }) => {
  const { person, scope } = await managerInScope(user, userId)
  const [[book], counts, questions] = await Promise.all([
    booksFor(user.organization, [person]),
    lastCounts(user.organization, [person], 12),
    AccountQuestion.find({ organization: user.organization, kind: 'CASH', to: person._id }).sort({ createdAt: -1 }).limit(20).lean(),
  ])
  const entries = book.entries || []
  return {
    ...book, user: { _id: person._id, name: person.name, active: person.status === 'ACTIVE' },
    counts: counts.get(id(person)), questions: questions.map(questionView),
    // The cash is one pot, so every amount counts. Names from a property that is not theirs stay hidden.
    entries: entries.slice(0, LISTED).map(({ property, ...e }) => (!property || scope.includes(id(property)) ? e : { ...e, about: 'Another property' })),
    more: Math.max(0, entries.length - LISTED),
  }
}

export const countCash = async ({ user, userId, counted, note }) => {
  onlyAccountant(user)
  const { person } = await managerInScope(user, userId)
  const [book] = await booksFor(user.organization, [person])
  if (!book.start) throw createError('The owner has not started counting this cash yet.', 409)
  const day = todayInIndia()
  if (await CashCount.exists({ organization: user.organization, user: person._id, counted, createdAt: { $gte: new Date(Date.now() - 60 * 1000) } })) throw createError('This was just saved.', 409)
  await CashCount.create({ organization: user.organization, user: person._id, day, expected: book.inHand, waiting: book.waiting, counted, note: note || '', by: user._id, byName: user.name || '' })
  const difference = counted - book.inHand
  if (difference) {
    await tell([person._id, await ownerOf(user.organization)], user, 'Cash does not match',
      `${user.name} counted ${rupees(counted)} with ${person.name}. The app says ${rupees(book.inHand)}: ${rupees(Math.abs(difference))} ${difference < 0 ? 'less' : 'more'}.`, `/cash/${person._id}`)
  }
  return getCashToCount({ user, userId })
}

// For the manager's own cash page.
export const countsOf = async (organization, userId) => (await lastCounts(organization, [{ _id: userId }], 5)).get(id(userId))

// ── Questions ──
// Who may see which: the accountant those of their properties, the owner all, a manager those put to them.
const questionScope = async (user) => {
  if (user.role === 'PROPERTY_MANAGER') return { organization: user.organization, to: user._id }
  const scope = await scopeOf(user)
  if (isOwner(user)) return { organization: user.organization }
  const people = await managersIn(user, scope)
  return { organization: user.organization, $or: [{ property: { $in: scope } }, { kind: 'CASH', to: { $in: people.map((p) => p._id) } }, { kind: 'BANK', askedBy: user._id }] }
}
const findQuestion = async (user, questionId) => {
  const question = await AccountQuestion.findOne({ _id: questionId, ...(await questionScope(user)) })
  if (!question) throw createError('Question not found.', 404)
  return question
}

export const listQuestions = async ({ user, status }) => {
  const scope = await questionScope(user)
  const [rows, open, answered] = await Promise.all([
    AccountQuestion.find({ ...scope, status: status || { $ne: 'CLOSED' } }).sort({ updatedAt: -1 }).limit(LISTED).populate('property', 'name').lean(),
    AccountQuestion.countDocuments({ ...scope, status: 'OPEN' }),
    AccountQuestion.countDocuments({ ...scope, status: 'ANSWERED' }),
  ])
  return { open, answered, questions: rows.map(questionView) }
}

const PAGE = '/account-questions'
const words = (e) => `${e.category === 'OTHER' && e.otherType ? e.otherType : e.category.toLowerCase().replaceAll('_', ' ')} ${rupees(e.amount)}, ${todayInIndia(new Date(e.expenseDate)).split('-').reverse().join('/')}`

const aboutLine = (l) => `Bank: ${rupees(l.amount)} ${l.direction === 'IN' ? 'came in' : 'went out'} on ${l.day.split('-').reverse().join('/')}${l.refs.length ? `, number ${l.refs[0]}` : ''}`

export const askQuestion = async ({ user, kind, expenseId, lineId, userId, propertyId, text }) => {
  onlyAccountant(user)
  const said = { by: user._id, byName: user.name || '', text }
  let made
  if (kind === 'EXPENSE') {
    const expense = await oneExpense(user, expenseId)
    if (viewOnly(expense)) throw createError(BEFORE_START(), 409)
    await assertOpenDays(expense.property._id, [expense.expenseDate])
    // One talk per entry: asking again adds to the one that is not settled.
    const going = await AccountQuestion.findOneAndUpdate({ kind, entry: expense._id, status: { $ne: 'CLOSED' } }, { $push: { messages: said }, $set: { status: 'OPEN' } }, { returnDocument: 'after' })
    const person = expense.recordedBy?.role === 'PROPERTY_MANAGER' && expense.recordedBy.status === 'ACTIVE' ? expense.recordedBy : null
    made = going || { property: expense.property._id, entry: expense._id, about: words(expense), to: person?._id || null, toName: person?.name || 'Owner' }
    // The entry is in doubt again.
    await AccountCheck.deleteOne({ kind, entry: expense._id })
  } else if (kind === 'BANK') {
    const line = await BankLine.findOne({ _id: lineId, organization: user.organization }).lean()
    if (!line) throw createError('This bank line was not found.', 404)
    const person = userId ? (await managerInScope(user, userId)).person : null
    const going = await AccountQuestion.findOneAndUpdate({ kind, entry: line._id, status: { $ne: 'CLOSED' } }, { $push: { messages: said }, $set: { status: 'OPEN', to: person?._id || null, toName: person?.name || 'Owner' } }, { returnDocument: 'after' })
    made = going || { entry: line._id, about: aboutLine(line), to: person?._id || null, toName: person?.name || 'Owner' }
  } else {
    let person = null
    if (userId) ({ person } = await managerInScope(user, userId))
    if (kind === 'CASH' && !person) throw createError('Choose whose cash it is about.', 400)
    if (kind === 'OTHER') {
      if (!propertyId) throw createError('Choose the property.', 400)
      narrowed(await scopeOf(user), propertyId)
      if (person && !(await PropertyManagerAssignment.exists({ manager: person._id, property: propertyId, status: 'ACTIVE' }))) throw createError('This manager does not work at that property.', 400)
    }
    made = { property: kind === 'OTHER' ? propertyId : null, about: kind === 'CASH' ? `Cash with ${person.name}` : 'Something missing or unclear', to: person?._id || null, toName: person?.name || 'Owner' }
  }
  const question = made._id ? made : await AccountQuestion.create({ organization: user.organization, kind, ...made, askedBy: user._id, askedByName: user.name || '', messages: [said] })
  await tell([question.to, await ownerOf(user.organization)], user, 'The accountant has a question', `${question.about}: ${text}`, PAGE, question.property)
  return questionView(question)
}

export const answerQuestion = async ({ user, questionId, text }) => {
  const question = await findQuestion(user, questionId)
  if (question.status === 'CLOSED') throw createError('This question is already settled.', 409)
  const accountant = user.role === 'ACCOUNTANT'
  const saved = await AccountQuestion.findOneAndUpdate(
    { _id: question._id, status: { $ne: 'CLOSED' } },
    { $push: { messages: { by: user._id, byName: user.name || '', text } }, $set: { status: accountant ? 'OPEN' : 'ANSWERED' } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('This question is already settled.', 409)
  await tell(accountant ? [question.to, await ownerOf(user.organization)] : [question.askedBy], user, accountant ? 'The accountant has a question' : 'Your question was answered', `${question.about}: ${text}`, PAGE, question.property)
  return questionView(saved)
}

export const closeQuestion = async ({ user, questionId }) => {
  if (user.role !== 'ACCOUNTANT' && !isOwner(user)) throw createError('The accountant settles the question.', 403)
  const question = await findQuestion(user, questionId)
  await closeQuestions(user, { _id: question._id })
  return { closed: true }
}

// ── First screen ──
export const getHome = async ({ user, month, propertyId }) => {
  const scope = await scopeOf(user)
  narrowed(scope, propertyId)
  const [rows, cash, questions, bank, closing, properties] = await Promise.all([
    monthExpenses(user, { month, propertyId }),
    listCashToCount({ user, propertyId }),
    listQuestions({ user }),
    bankSummary({ user, month, propertyId }),
    closingSummary({ user, propertyId }),
    Property.find({ _id: { $in: scope } }).select('name').sort({ name: 1 }).lean(),
  ])
  const counted = cash.filter((c) => c.start)
  return {
    month: month || currentMonth(),
    startsOn: accountsFrom(),
    properties,
    expenses: totals(rows),
    bank,
    closing,
    cash: {
      people: counted.length, notStarted: cash.length - counted.length, due: counted.filter((c) => c.due).length,
      inHand: counted.reduce((total, c) => total + c.inHand, 0), different: counted.filter((c) => c.last?.difference).length,
    },
    questions: { open: questions.open, answered: questions.answered },
  }
}

// The managers a general question can go to.
export const listPeople = async ({ user, propertyId }) => {
  const properties = narrowed(await scopeOf(user), propertyId)
  const ids = await PropertyManagerAssignment.distinct('manager', { property: { $in: properties }, status: 'ACTIVE' })
  return User.find({ _id: { $in: ids }, organization: user.organization, role: 'PROPERTY_MANAGER', status: 'ACTIVE' }).select('name').sort({ name: 1 }).lean()
}
