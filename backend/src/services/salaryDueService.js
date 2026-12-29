// Salary still to be paid to people who left. The amount is written down when they leave; every salary entered
// for them after that brings it down, and cancelling such an entry brings it back.
import Expense from '../models/Expense.js'

export const stillToPay = async (employees) => {
  const owed = employees.filter((e) => e.salaryDue > 0 && e.salaryDueSetAt)
  if (!owed.length) return new Map()
  const paid = await Expense.find({ category: 'SALARY', status: 'ACTIVE', paidToEmployee: { $in: owed.map((e) => e._id) } }).select('paidToEmployee amount createdAt').lean()
  return new Map(owed.map((e) => [String(e._id), Math.max(0, e.salaryDue - paid
    .filter((p) => String(p.paidToEmployee) === String(e._id) && p.createdAt >= e.salaryDueSetAt).reduce((t, p) => t + p.amount, 0))]))
}
