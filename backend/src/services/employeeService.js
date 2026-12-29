import Employee from '../models/Employee.js'
import Attendance from '../models/Attendance.js'
import PayrollAdjustment from '../models/PayrollAdjustment.js'
import Payroll from '../models/Payroll.js'
import Property from '../models/Property.js'
import Expense from '../models/Expense.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { calculatePayroll } from './payrollCalculator.js'
import { todayInIndia } from '../utils/passRules.js'
import { resolvePayer } from './expensePayerService.js'
import { recordChange } from './changeLogService.js'
import { assertOpenDays } from './monthLock.js'
import { assertAccess, assertSee, canKeepPapers, fail, isOwner } from './employeeAccess.js'
import { listPapers } from './employeePapersService.js'
import { stillToPay } from './salaryDueService.js'
import { inProperties } from './managerEmployeeService.js'

const pad = (n) => String(n).padStart(2, '0')
const todayText = () => todayInIndia()
// YYYY-MM-DD as dd/mm/yyyy, and YYYY-MM as the month's name, for the change log.
const day = (text) => text.split('-').reverse().join('/')
const monthsFrom = (date, count) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + count, 1)).toISOString().slice(0, 7)
const monthName = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const payText = (e) => (e.salary == null ? 'salary not confirmed' : `${rupees(e.salary)}${e.payType === 'DAILY' ? ' a day' : ' a month'}`)
const rupees = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`
const note = (user, property, action) => recordChange({ user, area: 'SALARY', property, action }).catch(() => {})

// Properties where this user runs salaries: null means all (the owner).
const payrollProperties = async (user) => {
  if (isOwner(user)) return null
  if (user.role !== 'PROPERTY_MANAGER') return []
  const rows = await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE', permissions: PERMISSIONS.MANAGE_PAYROLL }).select('property')
  return rows.map((r) => String(r.property))
}

const assertPayroll = async (user, propertyId) => {
  const property = await Property.findOne({ _id: propertyId, organization: user.organization }).select('name')
  if (!property) throw fail('Property not found.', 404)
  const allowed = await payrollProperties(user)
  if (allowed && !allowed.includes(String(propertyId))) throw fail('You are not allowed to handle salaries for this property. Ask the owner.', 403)
  return property
}

// The properties to show salary records for: one chosen, or all this user runs salaries for.
const payrollScope = async (user, propertyId) => {
  if (propertyId) { await assertPayroll(user, propertyId); return [propertyId] }
  const allowed = await payrollProperties(user)
  if (allowed && !allowed.length) throw fail('You are not allowed to handle salaries. Ask the owner.', 403)
  return allowed
}

// Property ids the user may look at.
const visibleProperties = async (user, propertyId) => {
  if (propertyId) {
    await assertAccess(user, propertyId)
    return [propertyId]
  }
  if (isOwner(user)) return null // all
  const rows = await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE', permissions: { $in: [PERMISSIONS.VIEW_STAFF, PERMISSIONS.MANAGE_PAYROLL] } }).select('property')
  return rows.map((r) => r.property)
}

// Salary figures are shown only to people who run salaries for that employee's property.
const hideSalary = (employee, user, allowed) => {
  if (!allowed || allowed.includes(String(employee.property?._id || employee.property))) return employee
  const { salary, payType, salaryDue, salaryDueSetAt, toPay, ...rest } = employee.toObject ? employee.toObject() : employee
  return rest
}

const PERSONAL = ['address', 'dateOfBirth', 'emergencyName', 'emergencyPhone', 'idType', 'idLast4', 'notes']
const PAY = ['propertyId', 'payType', 'salary', 'weeklyOff', 'joinDate']
// Of an ID number only the last 4 characters are kept, as for residents.
const withId = ({ idNumber, ...rest }) => (idNumber ? { ...rest, idLast4: idNumber.replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase() } : rest)

// ---------------------------------------------------------------- employees

export const listEmployees = async ({ user, propertyId, status }) => {
  const properties = await visibleProperties(user, propertyId)
  const filter = { organization: user.organization }
  if (properties) Object.assign(filter, await inProperties(properties))
  if (status) filter.status = status
  const rows = await Employee.find(filter).select(PERSONAL.map((k) => `-${k}`).join(' ')).populate('property', 'name').sort({ status: 1, name: 1 })
  const allowed = await payrollProperties(user)
  const due = await stillToPay(rows)
  return rows.map((e) => hideSalary({ ...e.toObject(), toPay: due.get(String(e._id)) || 0 }, user, allowed))
}

export const getEmployee = async ({ user, employeeId }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization }).populate('property', 'name')
  if (!employee) throw fail('Employee not found.', 404)
  await assertSee(user, employee)
  const documents = await listPapers({ user, employee })
  const due = await stillToPay([employee])
  const seen = hideSalary({ ...employee.toObject(), toPay: due.get(String(employee._id)) || 0 }, user, await payrollProperties(user))
  const row = { ...seen }
  if (!documents) for (const key of PERSONAL) delete row[key]
  return { ...row, documents: documents || [], canEdit: Boolean(documents) }
}

const owed = (amount) => (amount === undefined ? {} : { salaryDue: amount || null, salaryDueSetAt: amount ? new Date() : null })

export const createEmployee = async ({ user, data }) => {
  const property = await assertPayroll(user, data.propertyId)
  const { propertyId, leftDate, salaryDue, ...rest } = data
  if (leftDate > todayText()) throw fail('The leaving date cannot be in the future.')
  const left = leftDate ? { status: 'LEFT', leftDate, ...owed(salaryDue) } : {}
  const employee = await Employee.create({ ...withId(rest), ...left, organization: user.organization, property: propertyId })
  await note(user, propertyId, `Added ${employee.name} (${employee.designation}) at ${property.name}, ${payText(employee)}, from ${day(employee.joinDate)}${leftDate ? `, left ${day(leftDate)}` : ''}.`)
  return employee
}

export const updateEmployee = async ({ user, employeeId, data }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  // Personal details can be kept by whoever manages the team; pay and place only by whoever runs salaries.
  if (PAY.some((key) => data[key] !== undefined)) await assertPayroll(user, employee.property)
  else await assertAccess(user, employee.property, { write: true })
  const { propertyId, ...rest } = data
  if (propertyId && String(propertyId) !== String(employee.property)) {
    await assertPayroll(user, propertyId)
    employee.property = propertyId
  }
  const before = { text: payText(employee), idType: employee.idType }
  Object.assign(employee, withId(rest))
  // The old number belongs to the old kind of ID.
  if (rest.idType !== undefined && rest.idType !== before.idType && !rest.idNumber) employee.idLast4 = null
  await employee.save()
  if (before.text !== payText(employee)) await note(user, employee.property, `${employee.name}'s salary changed from ${before.text} to ${payText(employee)}.`)
  return hideSalary(employee, user, await payrollProperties(user))
}

export const setEmployeeStatus = async ({ user, employeeId, status, leftDate, salaryDue }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  await assertPayroll(user, employee.property)
  if (status === 'LEFT' && leftDate) {
    if (leftDate > todayText()) throw fail('The leaving date cannot be in the future.')
    if (leftDate < employee.joinDate) throw fail('The leaving date is before the joining date.')
  }
  employee.status = status
  if (status === 'LEFT') Object.assign(employee, owed(salaryDue))
  employee.leftDate = status === 'LEFT' ? leftDate || todayText() : null
  await employee.save()
  await note(user, employee.property, status === 'LEFT' ? `${employee.name} left on ${day(employee.leftDate)}${employee.salaryDue ? `, ${rupees(employee.salaryDue)} salary still to pay` : ''}.` : `${employee.name} is working again.`)
  return employee
}

// --------------------------------------------------------------- attendance

// One property, or every property the user can see when none is chosen.
export const getAttendanceSheet = async ({ user, propertyId, date }) => {
  const properties = await visibleProperties(user, propertyId)
  const where = { organization: user.organization, ...(properties ? { property: { $in: properties } } : {}) }
  // Everyone who worked there that day, including someone who has left since, so their days can still be fixed.
  const employees = await Employee.find({ ...where, joinDate: { $lte: date }, $or: [{ status: 'ACTIVE' }, { leftDate: { $gte: date } }] })
    .populate('property', 'name').sort({ name: 1 }).lean()
  const records = await Attendance.find({ ...where, date }).lean()
  const byEmployee = new Map(records.map((r) => [String(r.employee), r]))
  return employees.map((e) => ({
    employeeId: e._id, name: e.name, designation: e.designation, weeklyOff: e.weeklyOff,
    propertyId: e.property?._id, propertyName: e.property?.name || null,
    status: byEmployee.get(String(e._id))?.status || null, note: byEmployee.get(String(e._id))?.note || null,
  }))
}

// Saves a day for people of one property or of several; each is checked against their own property.
export const saveAttendance = async ({ user, propertyId, date, entries }) => {
  // Attendance is for days that have come, and only while the person worked here.
  if (date > todayInIndia()) throw fail('Attendance cannot be marked for a day that has not come yet.', 400)
  const ids = entries.map((e) => e.employeeId)
  const people = await Employee.find({ _id: { $in: ids }, organization: user.organization, ...(propertyId ? { property: propertyId } : {}) }).select('_id name property joinDate leftDate')
  for (const place of new Set(people.map((e) => String(e.property)))) await assertAccess(user, place, { write: true })
  const outside = people.filter((e) => date < e.joinDate || (e.leftDate && date > e.leftDate))
  if (outside.length) throw fail(`${outside.map((e) => e.name).join(', ')} did not work here on that day.`, 400)
  const placeOf = new Map(people.map((e) => [String(e._id), e.property]))

  const ops = entries.filter((e) => placeOf.has(String(e.employeeId))).map((e) =>
    e.status
      ? { updateOne: { filter: { employee: e.employeeId, date }, update: { $set: { organization: user.organization, property: placeOf.get(String(e.employeeId)), status: e.status, note: e.note || null, markedBy: user._id } }, upsert: true } }
      : { deleteOne: { filter: { employee: e.employeeId, date } } }
  )
  if (ops.length) await Attendance.bulkWrite(ops)
  return { saved: ops.length }
}

export const getMonthAttendance = async ({ user, employeeId, month }) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  await assertAccess(user, employee.property)
  return Attendance.find({ employee: employeeId, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: 1 }).lean()
}

// The month's register: everyone who worked in the month, with each day's mark, for a CSV.
export const getAttendanceRegister = async ({ user, propertyId, month }) => {
  const properties = await visibleProperties(user, propertyId)
  const where = { organization: user.organization, ...(properties ? { property: { $in: properties } } : {}) }
  const first = `${month}-01`
  const last = `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`
  const employees = await Employee.find({ ...where, joinDate: { $lte: last }, $or: [{ leftDate: null }, { leftDate: { $gte: first } }] })
    .populate('property', 'name').sort({ name: 1 }).lean()
  const records = await Attendance.find({ ...where, employee: { $in: employees.map((e) => e._id) }, date: { $gte: first, $lte: last } }).select('employee date status').lean()
  const marks = new Map()
  for (const r of records) {
    const key = String(r.employee)
    if (!marks.has(key)) marks.set(key, {})
    marks.get(key)[r.date] = r.status
  }
  return {
    month, first, last, today: todayInIndia(),
    rows: employees.map((e) => ({
      employeeId: e._id, name: e.name, designation: e.designation, propertyName: e.property?.name || null,
      joinDate: e.joinDate, leftDate: e.leftDate || null, weeklyOff: e.weeklyOff, marks: marks.get(String(e._id)) || {},
    })),
  }
}

// -------------------------------------------------------------- adjustments

export const listAdjustments = async ({ user, employeeId, month, type, propertyId }) => {
  const scope = await payrollScope(user, propertyId)
  const filter = { organization: user.organization, ...(scope ? { property: { $in: scope } } : {}) }
  if (employeeId) filter.employee = employeeId
  if (month) filter.month = month
  if (type) filter.type = type
  return PayrollAdjustment.find(filter).populate('employee', 'name designation').populate('property', 'name').sort({ date: -1 })
}

export const createAdjustment = async ({ user, data }) => {
  const employee = await Employee.findOne({ _id: data.employeeId, organization: user.organization })
  if (!employee) throw fail('Employee not found.', 404)
  await assertPayroll(user, employee.property)
  if (data.date > todayText()) throw fail('The date cannot be after today.', 400)
  const { employeeId, paymentMethod, paidBy, ...rest } = data
  const month = data.month || data.date.slice(0, 7)
  const paid = await Payroll.exists({ employee: employeeId, month, status: 'PAID' })
  if (data.type === 'ADVANCE' && data.month) {
    if (paid) throw fail(`${employee.name}'s salary for ${monthName(month)} is already paid. Choose a later month.`, 409)
    if (month < monthsFrom(data.date, -2) || month > monthsFrom(data.date, 6)) throw fail('Choose a month from two months before the date to six months after it.')
  }
  if (paid && data.type !== 'ADVANCE') throw fail(`${employee.name}'s salary for ${month} is already paid. Put this in a later month.`, 409)
  if (data.type === 'ADVANCE') await assertOpenDays(employee.property, [data.date])
  const payer = data.type === 'ADVANCE' ? await resolvePayer({ user, propertyId: employee.property, method: paymentMethod || 'CASH', paidBy }) : null
  const adjustment = await PayrollAdjustment.create({
    ...rest, organization: user.organization, property: employee.property, employee: employeeId,
    month, createdBy: user._id, paymentMethod: data.type === 'ADVANCE' ? paymentMethod || 'CASH' : null,
  })
  // An advance is money leaving the cash today, so it is a Salary expense now; the salary later pays only the rest.
  if (data.type === 'ADVANCE') {
    const expense = await Expense.create({
      organization: user.organization, property: employee.property, category: 'SALARY', source: 'PAYROLL', paidTo: employee.name, paidToEmployee: employee._id, amount: data.amount,
      paymentMethod: adjustment.paymentMethod, expenseDate: new Date(`${data.date}T00:00:00+05:30`),
      salaryMonth: month,
      description: `Advance for ${monthName(month)} - ${employee.name}${data.reason ? ` - ${data.reason}` : ''}`, recordedBy: user._id, ...payer,
    })
    adjustment.expense = expense._id
    await adjustment.save()
  }
  const WORD = { ADVANCE: 'Advance given to', BONUS: 'Bonus for', DEDUCTION: 'Deduction from' }
  await note(user, employee.property, `${WORD[data.type]} ${employee.name}${data.type === 'ADVANCE' ? ` for ${monthName(month)}` : ''}: ${rupees(data.amount)}${data.reason ? ` (${data.reason})` : ''}.`)
  return adjustment
}

export const deleteAdjustment = async ({ user, adjustmentId }) => {
  const adjustment = await PayrollAdjustment.findOne({ _id: adjustmentId, organization: user.organization }).populate('employee', 'name')
  if (!adjustment) throw fail('Entry not found.', 404)
  await assertPayroll(user, adjustment.property)
  if (adjustment.status === 'APPLIED' || adjustment.recoveredAmount > 0) throw fail('This entry was already used in a salary and cannot be deleted.', 409)
  if (adjustment.expense) await assertOpenDays(adjustment.property, [adjustment.date])
  if (adjustment.expense) await Expense.updateOne({ _id: adjustment.expense }, { $set: { status: 'VOIDED' } })
  await adjustment.deleteOne()
  await note(user, adjustment.property, `Removed ${adjustment.type.toLowerCase()} of ${rupees(adjustment.amount)} for ${adjustment.employee?.name || 'an employee'}.`)
  return { deleted: true }
}

// ------------------------------------------------------------------ payroll

const advanceBalanceFor = async (employeeId, month) => {
  const rows = await PayrollAdjustment.find({ employee: employeeId, type: 'ADVANCE', status: 'OPEN', month: { $lte: month } })
  return rows.reduce((t, a) => t + a.amount - a.recoveredAmount, 0)
}

export const generatePayroll = async ({ user, month, propertyId }) => {
  const properties = await payrollScope(user, propertyId)
  const filter = { organization: user.organization, status: { $in: ['ACTIVE', 'LEFT'] }, joinDate: { $lte: `${month}-31` } }
  if (properties) filter.property = { $in: properties }
  // People who left before this month started have nothing to be paid.
  const employees = (await Employee.find(filter)).filter((e) => !e.leftDate || e.leftDate >= `${month}-01`)

  let created = 0
  let updated = 0
  let locked = 0
  const noSalary = []
  for (const employee of employees) {
    if (employee.salary == null) { noSalary.push(employee.name); continue }
    const existing = await Payroll.findOne({ employee: employee._id, month })
    if (existing?.status === 'PAID') { locked++; continue }

    const [records, adjustments, advanceBalance] = await Promise.all([
      Attendance.find({ employee: employee._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).lean(),
      PayrollAdjustment.find({ employee: employee._id, month, type: { $in: ['BONUS', 'DEDUCTION'] }, status: 'OPEN' }).lean(),
      advanceBalanceFor(employee._id, month),
    ])
    const figures = calculatePayroll({ employee, month, records, adjustments, advanceBalance })

    if (existing) { Object.assign(existing, figures); await existing.save(); updated++ }
    else { await Payroll.create({ ...figures, organization: user.organization, property: employee.property, employee: employee._id, month }); created++ }
  }
  return { month, created, updated, locked, noSalary }
}

export const listPayroll = async ({ user, month, propertyId }) => {
  const properties = await payrollScope(user, propertyId)
  const filter = { organization: user.organization, month }
  if (properties) filter.property = { $in: properties }
  const rows = await Payroll.find(filter).populate('employee', 'name designation phone').populate('property', 'name').sort({ status: 1 })
  // Salary of this month written straight into Expenses, so an unpaid salary is not paid a second time.
  const unpaid = rows.filter((r) => r.status === 'DRAFT' && r.employee).map((r) => r.employee._id)
  const direct = unpaid.length ? await Expense.find({ organization: user.organization, category: 'SALARY', status: 'ACTIVE', source: null, paidToEmployee: { $in: unpaid }, $or: [{ salaryMonth: month }, { salaryMonth: null, expenseDate: { $gte: new Date(`${month}-01T00:00:00+05:30`) } }] }).select('paidToEmployee amount expenseDate').sort({ expenseDate: 1 }).lean() : []
  const directOf = (r) => (r.status === 'DRAFT' ? direct.filter((e) => String(e.paidToEmployee) === String(r.employee?._id)).map((e) => ({ day: todayInIndia(e.expenseDate), amount: e.amount })) : [])
  const sum = (list, key = 'netPay') => list.reduce((t, r) => t + r[key], 0)
  return {
    payrolls: rows.map((r) => ({ ...r.toObject(), direct: directOf(r) })),
    summary: {
      count: rows.length, totalNet: sum(rows), paid: sum(rows.filter((r) => r.status === 'PAID')),
      pending: sum(rows.filter((r) => r.status === 'DRAFT')), advanceRecovered: sum(rows, 'advanceRecovered'),
    },
  }
}

// Last month's salaries still to pay, for the dashboard. Nothing for someone who does not run salaries.
export const getSalariesDue = async ({ user, propertyId }) => {
  let allowed = await payrollProperties(user)
  if (propertyId) {
    if (allowed && !allowed.includes(String(propertyId))) return null
    allowed = [String(propertyId)]
  }
  if (allowed && !allowed.length) return null
  const today = todayInIndia()
  const [y, m] = today.split('-').map(Number)
  const month = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
  const first = `${month}-01`
  const last = `${month}-${String(new Date(Date.UTC(y, m - 1, 0)).getUTCDate()).padStart(2, '0')}`
  const where = { organization: user.organization, ...(allowed ? { property: { $in: allowed } } : {}) }
  const [worked, payrolls] = await Promise.all([
    Employee.find({ ...where, joinDate: { $lte: last }, $or: [{ leftDate: null }, { leftDate: { $gte: first } }] }).select('_id').lean(),
    Payroll.find({ ...where, month }).select('employee status netPay').lean(),
  ])
  const made = new Set(payrolls.map((p) => String(p.employee)))
  const drafts = payrolls.filter((p) => p.status === 'DRAFT')
  return {
    month,
    employees: worked.length,
    paid: payrolls.filter((p) => p.status === 'PAID').length,
    toPay: drafts.length,
    toPayAmount: Math.round(drafts.reduce((t, p) => t + p.netPay, 0)),
    notCalculated: worked.filter((e) => !made.has(String(e._id))).length,
  }
}

export const getPayroll = async ({ user, payrollId }) => {
  const payroll = await Payroll.findOne({ _id: payrollId, organization: user.organization })
    .populate('employee', 'name designation phone joinDate').populate('property', 'name city')
  if (!payroll) throw fail('Salary record not found.', 404)
  await assertPayroll(user, payroll.property._id)
  return payroll
}

// Marks a salary as paid: settles advances / bonuses / deductions and records the money as a SALARY expense.
export const payPayroll = async ({ user, payrollId, method, reference, paidOn, paidBy }) => {
  const payroll = await Payroll.findOne({ _id: payrollId, organization: user.organization }).populate('employee', 'name')
  if (!payroll) throw fail('Salary record not found.', 404)
  await assertPayroll(user, payroll.property)
  if (payroll.status === 'PAID') throw fail('This salary is already paid.', 409)
  if (paidOn && paidOn > todayText()) throw fail('The paid date cannot be after today.', 400)

  const date = paidOn || todayText()
  await assertOpenDays(payroll.property, [date])
  const payer = await resolvePayer({ user, propertyId: payroll.property, method, paidBy })

  // Take back advances, oldest first, up to the amount shown on the slip.
  let toRecover = payroll.advanceRecovered
  const advances = await PayrollAdjustment.find({ employee: payroll.employee._id, type: 'ADVANCE', status: 'OPEN', month: { $lte: payroll.month } }).sort({ date: 1 })
  for (const advance of advances) {
    if (toRecover <= 0) break
    const take = Math.min(toRecover, advance.amount - advance.recoveredAmount)
    advance.recoveredAmount += take
    if (advance.recoveredAmount >= advance.amount) advance.status = 'APPLIED'
    await advance.save()
    toRecover -= take
  }
  await PayrollAdjustment.updateMany(
    { employee: payroll.employee._id, month: payroll.month, type: { $in: ['BONUS', 'DEDUCTION'] }, status: 'OPEN' },
    { $set: { status: 'APPLIED' } }
  )

  const expense = payroll.netPay > 0
    ? await Expense.create({
        organization: payroll.organization, property: payroll.property, category: 'SALARY', source: 'PAYROLL', paidTo: payroll.employee.name, paidToEmployee: payroll.employee._id, amount: Math.round(payroll.netPay),
        paymentMethod: method === 'OTHER' ? 'OTHER' : method, expenseDate: new Date(`${date}T00:00:00+05:30`),
        salaryMonth: payroll.month,
        description: `Salary - ${payroll.employee.name} - ${payroll.month}`, recordedBy: user._id, ...payer,
      })
    : null

  Object.assign(payroll, { status: 'PAID', paidOn: date, paymentMethod: method, reference: reference || null, expense: expense?._id || null, paidBy: user._id })
  await payroll.save()
  await note(user, payroll.property, `Paid ${payroll.employee.name}'s ${monthName(payroll.month)} salary: ${rupees(payroll.netPay)}${payroll.advanceRecovered ? ` after taking back ${rupees(payroll.advanceRecovered)} advance` : ''}.`)
  return payroll
}
