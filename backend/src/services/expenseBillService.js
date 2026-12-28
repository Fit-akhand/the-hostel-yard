// The photo or PDF of an expense's bill. Private, like ID documents: only people who may see the expense open it.
import AccountCheck from '../models/AccountCheck.js'
import Expense from '../models/Expense.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { versionOf } from '../utils/accountRules.js'
import { checkPropertyAccess, createError } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

const load = async (user, expenseId, permission) => {
  const expense = await Expense.findOne({ _id: expenseId, organization: user.organization }).select('+bill')
  if (!expense) throw createError('Expense not found.', 404)
  await checkPropertyAccess({ user, propertyId: expense.property, permission })
  return expense
}

export const addExpenseBill = async ({ user, expenseId, file }) => {
  if (!file) throw createError('Choose the photo of the bill.', 400)
  const expense = await load(user, expenseId, [PERMISSIONS.ADD_EXPENSES, PERMISSIONS.EDIT_EXPENSES])
  if (expense.status !== 'ACTIVE') throw createError('This expense is voided.', 409)
  const previous = expense.bill?.toObject?.() || expense.bill
  // The bill the accountant checked stays. A missing one can still be added.
  if (previous && (await AccountCheck.exists({ kind: 'EXPENSE', entry: expense._id, version: versionOf(expense) }))) throw createError('The accountant has checked this entry. Its bill cannot be replaced.', 409)
  const saved = await saveKycFile({ organization: expense.organization, tenantId: `expense-${expense._id}`, buffer: file.buffer, mimeType: file.mimetype })
  expense.bill = { ...saved, mimeType: file.mimetype, uploadedBy: user._id, uploadedAt: new Date() }
  expense.hasBill = true
  expense.history.push({ field: 'bill', from: previous ? 'Old photo' : null, to: previous ? 'New photo' : 'Added', by: user._id, byName: user.name })
  await expense.save()
  if (previous) await deleteKycFile(previous)
  return { hasBill: true }
}

export const getExpenseBill = async ({ user, expenseId }) => {
  const expense = await load(user, expenseId, PERMISSIONS.VIEW_EXPENSES)
  if (!expense.bill) throw createError('No bill is attached to this expense.', 404)
  return expense.bill
}
