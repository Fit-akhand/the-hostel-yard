import Expense from '../models/Expense.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { expensePeriod, totalsBy } from '../utils/expensePeriods.js'
import { accessiblePropertyIds, createError, isOwner } from './access.js'

// Spending over any period, with totals by property, category, who was paid and who added it.
export const getExpenseReport = async ({ user, range = 'THIS_MONTH', from, to, propertyId }) => {
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_EXPENSES)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not authorized to view expenses for this property.', 403)
  if (!allowed.length && !isOwner(user)) throw createError('You are not authorized to view expenses.', 403)

  const period = expensePeriod({ range, from, to })
  if (!period) throw createError('Choose a start date and an end date that is not before it.', 400)

  const expenses = await Expense.find({
    organization: user.organization,
    property: propertyId || { $in: allowed },
    status: 'ACTIVE',
    expenseDate: { $gte: period.start, $lt: period.end },
  })
    .select('amount category otherType salaryMonth paymentMethod paidTo paidByName description expenseDate property recordedBy')
    .populate('property', 'name')
    .populate('recordedBy', 'name')
    .sort({ expenseDate: 1, createdAt: 1 })
    .lean()

  const rows = expenses.map((e) => ({
    _id: e._id, date: todayInIndia(e.expenseDate), property: e.property?.name || '—', category: e.category, type: e.otherType || '', salaryMonth: e.salaryMonth || '',
    paidTo: e.paidTo || '', description: e.description || '', method: e.paymentMethod, paidBy: e.paidByName || 'Not written', addedBy: e.recordedBy?.name || '—', amount: e.amount,
  }))
  return {
    range, from: period.from, to: period.to,
    total: rows.reduce((sum, r) => sum + r.amount, 0), count: rows.length,
    byProperty: totalsBy(rows, (r) => r.property),
    byCategory: totalsBy(rows, (r) => r.category),
    // The same name typed with different capitals is one payee.
    byPaidTo: totalsBy(rows, (r) => r.paidTo.trim().replace(/\s+/g, ' ') || 'Not written', (name) => name.toLowerCase()),
    byPaidBy: totalsBy(rows, (r) => r.paidBy),
    byPerson: totalsBy(rows, (r) => r.addedBy),
    rows,
  }
}
