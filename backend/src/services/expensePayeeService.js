// Who a Salary expense was paid to. A salary always names an employee, so the person is chosen and not typed.
import Employee from '../models/Employee.js'
import Payroll from '../models/Payroll.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { stillToPay } from './salaryDueService.js'
import { inProperties } from './managerEmployeeService.js'
import { checkPropertyAccess, createError } from './access.js'

const runsSalaries = async (user, property) => user.role === 'BUSINESS_OWNER'
  || (user.role === 'PROPERTY_MANAGER' && Boolean(await PropertyManagerAssignment.exists({ manager: user._id, property, status: 'ACTIVE', permissions: PERMISSIONS.MANAGE_PAYROLL })))

// Names for the form. People who left come last, as their last salary may still be paid. Salary figures
// only go to someone who runs salaries there: `toPay` are salaries already made and waiting in Payroll.
export const listPayees = async ({ user, propertyId }) => {
  await checkPropertyAccess({ user, propertyId, permission: [PERMISSIONS.ADD_EXPENSES, PERMISSIONS.EDIT_EXPENSES] })
  const canAdd = await runsSalaries(user, propertyId)
  const people = await Employee.find({ organization: user.organization, ...(await inProperties([propertyId])) }).select('name designation status leftDate salaryDue salaryDueSetAt').sort({ status: 1, name: 1 }).lean()
  const drafts = canAdd ? await Payroll.find({ property: propertyId, employee: { $in: people.map((p) => p._id) }, status: 'DRAFT', netPay: { $gt: 0 } }).select('employee month netPay').sort({ month: 1 }).lean() : []
  const due = canAdd ? await stillToPay(people) : new Map()
  return {
    canAdd,
    employees: people.map((p) => ({
      _id: p._id, name: p.name, designation: p.designation, left: p.status === 'LEFT', leftDate: p.leftDate, due: due.get(String(p._id)) || 0,
      toPay: drafts.filter((d) => String(d.employee) === String(p._id)).map((d) => ({ month: d.month, amount: Math.round(d.netPay) })),
    })),
  }
}

// The month a salary is for. Money for a month that has not begun is an advance, which Payroll takes back later.
export const checkSalaryMonth = (month, day) => {
  if (!month) throw createError('Choose which month this salary is for. If you cannot see it, update the app.', 400)
  if (month > todayInIndia(day).slice(0, 7)) throw createError('That month had not begun on the payment date. Add this money under Advances.', 400)
  return month
}

// The fields to save on a Salary expense.
export const resolvePayee = async ({ user, propertyId, employeeId }) => {
  const employee = employeeId && await Employee.findOne({ _id: employeeId, organization: user.organization, ...(await inProperties([propertyId])) }).select('name').lean()
  if (!employee) throw createError('Choose the employee this salary is for. If you cannot see the list, update the app.', 400)
  return { paidTo: employee.name, paidToEmployee: employee._id }
}
