import Enquiry from '../models/Enquiry.js'
import Payroll from '../models/Payroll.js'
import { todayInIndia } from '../utils/passRules.js'

// Salary and referral expenses are written by Payroll and the referral screen. Their amounts belong there.
export const linkedTo = async (expense) => {
  if (expense.source) return expense.source
  if (await Payroll.exists({ expense: expense._id })) return 'PAYROLL'
  if (await Enquiry.exists({ 'referral.history.expense': expense._id })) return 'REFERRAL'
  return null
}

export const LINKED_MESSAGE = {
  PAYROLL: 'This is a salary payment from Payroll. Its amount cannot be changed or voided here.',
  REFERRAL: 'This is a referral reward. Its amount cannot be changed or voided here.',
}

const comparable = (value) => (value instanceof Date ? todayInIndia(value) : value ?? null)

// Keeps the old and new value of each field that really changed, with who and when.
export const recordEdit = (expense, user, changes) => {
  const entries = Object.entries(changes)
    .map(([field, to]) => ({ field, from: comparable(expense[field]), to: comparable(to) }))
    .filter((entry) => entry.from !== entry.to)
  for (const entry of entries) expense.history.push({ ...entry, by: user._id, byName: user.name, at: new Date() })
  return entries.map((entry) => entry.field)
}
