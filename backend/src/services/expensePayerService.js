// Whose money an expense was. Online payments go from the owner's account, so they always carry the one name
// kept in Rent rules. Cash (and "other") is tagged with the person who spent it.
import Employee from '../models/Employee.js'
import Expense from '../models/Expense.js'
import FinanceSettings from '../models/FinanceSettings.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'
import '../models/User.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, isOwner } from './access.js'

const ONLINE = ['UPI', 'BANK_TRANSFER', 'CARD']
export const isOnline = (method) => ONLINE.includes(method)

const nobody = { paidByName: null, paidByUser: null, paidByEmployee: null }
const asKey = (kind, id) => `${kind}:${id}`

const onlineName = async (organization) => (await FinanceSettings.findOne({ organization }).select('onlinePayerName').lean())?.onlinePayerName || null

// The owner, then the managers of this property, then its employees. Someone who is both is listed once, as the
// manager, because their cash book hangs on that account.
const peopleOf = async (organization, property, owner) => {
  const [managers, staff, employees] = await Promise.all([
    PropertyManagerAssignment.find({ property, status: 'ACTIVE' }).select('manager').populate('manager', 'name phone status').lean(),
    StaffAssignment.find({ property, status: 'ACTIVE' }).select('staff').populate('staff', 'name phone status').lean(),
    Employee.find({ organization, property, status: 'ACTIVE' }).select('name phone designation user').sort({ name: 1 }).lean(),
  ])
  const accounts = new Map([...managers.map((m) => m.manager), ...staff.map((s) => s.staff)]
    .filter((u) => u?.status === 'ACTIVE').map((u) => [String(u._id), u]))
  const last10 = (phone) => String(phone || '').replace(/\D/g, '').slice(-10)
  const phones = new Set([...accounts.values()].map((u) => last10(u.phone)).filter((p) => p.length === 10))
  return [
    { key: 'owner', name: owner || 'Owner', role: 'Owner' },
    ...[...accounts.values()].sort((a, b) => a.name.localeCompare(b.name)).map((u) => ({ key: asKey('user', u._id), name: u.name, role: 'Manager' })),
    ...employees.filter((e) => !accounts.has(String(e.user)) && !phones.has(last10(e.phone))).map((e) => ({ key: asKey('employee', e._id), name: e.name, role: e.designation })),
  ]
}

// For the forms: the fixed online name, who can be chosen for cash, and which of them is the signed-in person.
export const listPayers = async ({ user, propertyId }) => {
  await checkPropertyAccess({ user, propertyId, permission: [PERMISSIONS.ADD_EXPENSES, PERMISSIONS.EDIT_EXPENSES, PERMISSIONS.MANAGE_PAYROLL] })
  const online = await onlineName(user.organization)
  const people = await peopleOf(user.organization, propertyId, online)
  const mine = asKey('user', user._id)
  return { onlineName: online, people, me: people.some((p) => p.key === mine) ? mine : null }
}

// Every name already used, for the filter on the expense list.
export const listPayerNames = async (user) => {
  const properties = await accessiblePropertyIds(user, PERMISSIONS.VIEW_EXPENSES)
  const names = await Expense.distinct('paidByName', { organization: user.organization, property: { $in: properties }, status: 'ACTIVE' })
  return { names: names.filter(Boolean).sort((a, b) => a.localeCompare(b)) }
}

export const NOT_WRITTEN = 'NONE'
export const payerFilter = (paidBy) => (paidBy ? { paidByName: paidBy === NOT_WRITTEN ? null : paidBy } : {})

// The fields to save on an expense. `paidBy` is a key from listPayers.
export const resolvePayer = async ({ user, propertyId, method, paidBy }) => {
  if (isOnline(method)) return { ...nobody, paidByName: await onlineName(user.organization) }
  // An app version from before this field sends nothing: a manager's own entry is then their own spending.
  if (paidBy === undefined) return isOwner(user) ? nobody : { ...nobody, paidByName: user.name, paidByUser: user._id }
  const person = paidBy && (await peopleOf(user.organization, propertyId, await onlineName(user.organization))).find((p) => p.key === paidBy)
  if (!person) throw createError(method === 'CASH' ? 'Choose who spent the cash.' : 'Choose who paid.', 400)
  const [kind, id] = person.key.split(':')
  return { paidByName: person.name, paidByUser: kind === 'user' ? id : null, paidByEmployee: kind === 'employee' ? id : null }
}

// What changes on an expense when its method or its payer is edited. Null: the payer stays as it is.
export const editedPayer = async ({ user, expense, method = expense.paymentMethod, paidBy, touched }) => {
  if (!touched) return null
  const was = isOnline(expense.paymentMethod)
  if (isOnline(method) ? was && expense.paidByName : !was && paidBy === undefined) return null
  return resolvePayer({ user, propertyId: expense.property, method, paidBy })
}
