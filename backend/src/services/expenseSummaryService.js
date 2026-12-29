import Expense from '../models/Expense.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { byCategory, currentMonth, dayRange, groupByDay, monthRange } from '../utils/moneyDates.js'
import { todayInIndia } from '../utils/passRules.js'
import { payerFilter } from './expensePayerService.js'
import { accessiblePropertyIds, createError } from './access.js'

// One month of expenses, day by day, plus what has been spent today.
export const getExpenseSummary = async ({ user, month = currentMonth(), propertyId, category, paidBy }) => {
  const allowed = (await accessiblePropertyIds(user, PERMISSIONS.VIEW_EXPENSES)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not authorized to view expenses for this property.', 403)
  if (!allowed.length && user.role !== 'BUSINESS_OWNER') throw createError('You are not authorized to view expenses.', 403)

  const base = {
    organization: user.organization,
    property: propertyId || { $in: allowed },
    status: 'ACTIVE',
    ...(category ? { category } : {}),
    ...payerFilter(paidBy),
  }
  const between = ({ start, end }) => ({ ...base, expenseDate: { $gte: start, $lt: end } })

  const [expenses, todays] = await Promise.all([
    Expense.find(between(monthRange(month)))
      .select('amount category otherType salaryMonth paymentMethod paidTo paidByName description expenseDate property recordedBy')
      .populate('property', 'name')
      .populate('recordedBy', 'name')
      .sort({ expenseDate: -1, createdAt: -1 })
      .lean(),
    Expense.find(between(dayRange())).select('amount').lean(),
  ])
  const sum = (rows) => rows.reduce((t, e) => t + e.amount, 0)

  return {
    month,
    total: sum(expenses),
    count: expenses.length,
    today: { date: todayInIndia(), total: sum(todays), count: todays.length },
    byCategory: byCategory(expenses),
    days: groupByDay(expenses),
  }
}
