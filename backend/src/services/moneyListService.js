import Allocation from '../models/Allocation.js'
import Payment from '../models/Payment.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import RentDue from '../models/RentDue.js'
import StaffAssignment from '../models/StaffAssignment.js'
import Tenant from '../models/Tenant.js'
import '../models/Bed.js'
import '../models/Property.js'
import '../models/RentPlan.js'
import '../models/Room.js'
import '../models/User.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { currentMonth, monthRange } from '../utils/moneyDates.js'
import { listSecurityToCome, securityByBill } from './securityPendingService.js'

// Rent bills and payments grow every month, so the screens read them a page at a time. The search and the
// totals are worked out here, over everything, never over the page that happens to be on the screen.
export const PAGE_SIZE = 50
const UNPAID = ['PENDING', 'PARTIAL', 'OVERDUE']

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode })

// What this person may see, as a database filter. Null means nothing at all.
const scopeFor = async (user, { propertyId, tenantId }, { permission, message, residents }) => {
  if (!user?.organization) throw fail('User is not associated with an organization.', 400)
  const filter = { organization: user.organization }
  if (tenantId) filter.tenant = tenantId
  if (propertyId) filter.property = propertyId
  if (user.role === 'BUSINESS_OWNER') return filter

  // A resident only ever reads their own.
  if (user.role === 'TENANT' && residents) {
    const own = await Tenant.findOne({ user: user._id, organization: user.organization }).select('_id').lean()
    if (!own || (tenantId && String(tenantId) !== String(own._id))) return null
    return { ...filter, tenant: own._id }
  }

  let mine
  if (user.role === 'PROPERTY_MANAGER') {
    mine = await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE' }).select('property').lean()
  } else if (user.role === 'STAFF') {
    mine = (await StaffAssignment.find({ staff: user._id, status: 'ACTIVE' }).select('property permissions').lean())
      .filter((a) => a.permissions.includes(permission))
    if (!mine.length) throw fail(message, 403)
  } else {
    throw fail(message, 403)
  }
  const ids = mine.map((a) => String(a.property)).filter((id) => !propertyId || id === String(propertyId))
  return ids.length ? { ...filter, property: { $in: ids } } : null
}

const DUES = { permission: PERMISSIONS.VIEW_DUES, message: 'You are not authorized to view rent dues.', residents: true }
const PAYMENTS = { permission: PERMISSIONS.VIEW_PAYMENTS, message: 'You are not authorized to view payments.', residents: false }

const duePopulate = (query) => query
  .populate('tenant', 'name phone email status profilePictureAt')
  .populate('property', 'name type city state')
  .populate('rentPlan', 'monthlyRent dueDay')

const paymentPopulate = (query) => query
  .populate('property', 'name type city state')
  .populate('tenant', 'name phone email status')
  .populate('rentDue', 'billingMonth amount paidAmount status dueDate')
  .populate('recordedBy', 'name email role')
  .populate('verifiedBy', 'name email role')

// --- Where each resident sleeps now -------------------------------------------------------------
const placesFor = async (filter) => {
  const stays = await Allocation.find({ ...filter, status: 'ACTIVE' }).select('tenant room bed')
    .populate('room', 'roomNumber').populate('bed', 'bedNumber').lean()
  return new Map(stays.filter((a) => a.room && a.bed).map((a) => [String(a.tenant), `Room ${a.room.roomNumber} · Bed ${a.bed.bedNumber}`]))
}

// Residents whose name, phone or room has these words.
const residentsMatching = async (organization, search) => {
  const words = search.trim().toLowerCase()
  const [people, places] = await Promise.all([Tenant.find({ organization }).select('name phone').lean(), placesFor({ organization })])
  return people.filter((p) => [p.name, p.phone, places.get(String(p._id))].join(' ').toLowerCase().includes(words)).map((p) => p._id)
}

const paged = async ({ Model, filter, sort, populate, page, limit }) => {
  const [rows, total] = await Promise.all([
    populate(Model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit)).lean(),
    Model.countDocuments(filter),
  ])
  return { rows, page, total, hasMore: page * limit < total }
}
const NOTHING = { page: 1, total: 0, hasMore: false }

// The search and the one-resident filter have to hold together.
const withSearch = async (filter, search) => {
  if (!search?.trim()) return filter
  const found = await residentsMatching(filter.organization, search)
  return { ...filter, $and: [{ tenant: { $in: found } }] }
}

// --- Rent ---------------------------------------------------------------------------------------
export const findDues = async ({ user, tenantId, status }) => {
  const scope = await scopeFor(user, { tenantId }, DUES)
  if (!scope) return []
  return duePopulate(RentDue.find({ ...scope, ...(status ? { status } : {}) }).sort({ dueDate: -1 }))
}

export const listDuesPage = async ({ user, propertyId, tenantId, status, month, upto, search, page = 1, limit = PAGE_SIZE }) => {
  const scope = await scopeFor(user, { propertyId, tenantId }, DUES)
  if (!scope) return { ...NOTHING, dues: [] }
  const filter = await withSearch(scope, search)
  const billing = { ...(month ? { $eq: month } : {}), ...(upto ? { $lte: upto } : {}) }
  if (month || upto) filter.billingMonth = billing
  // "Dues till this month" means what is still unpaid, unless a status is chosen.
  if (status) filter.status = status
  else if (upto) filter.status = { $in: UNPAID }

  const { rows, ...rest } = await paged({ Model: RentDue, filter, sort: { dueDate: -1, _id: -1 }, populate: duePopulate, page, limit })
  return { ...rest, dues: await withPlace(user, rows) }
}

// Where they sleep, and the security they still have to give (on one of their bills only).
const withPlace = async (user, rows) => {
  if (!rows.length) return []
  const tenantIds = rows.map((d) => d.tenant?._id).filter(Boolean)
  const [places, security] = await Promise.all([placesFor({ tenant: { $in: tenantIds } }), securityByBill({ user, tenantIds })])
  return rows.map((due) => ({ ...due, place: places.get(String(due.tenant?._id)) || null, security: security.get(String(due._id)) || 0 }))
}

export const getDue = async ({ user, rentDueId }) => {
  const scope = await scopeFor(user, {}, DUES)
  const due = scope && (await duePopulate(RentDue.findOne({ ...scope, _id: rentDueId })).lean())
  if (!due) throw fail('Rent due not found.', 404)
  return { due: (await withPlace(user, [due]))[0] }
}

// Every month that has bills, and what is still unpaid in each, newest first.
export const duesByMonth = async ({ user, propertyId, upto }) => {
  const scope = await scopeFor(user, { propertyId }, DUES)
  if (!scope) return { months: [], owed: [], security: [] }
  const unpaid = { ...scope, status: { $in: UNPAID }, ...(upto ? { billingMonth: { $lte: upto } } : {}) }
  // Security belongs to no month, so it is left out when only earlier months are asked for.
  const [months, bills, security] = await Promise.all([
    RentDue.distinct('billingMonth', scope),
    RentDue.find(unpaid).select('billingMonth tenant amount paidAmount').lean(),
    !upto || upto >= currentMonth() ? listSecurityToCome({ user, propertyId }) : [],
  ])
  const owed = new Map()
  for (const bill of bills) {
    const left = bill.amount - bill.paidAmount
    if (left <= 0) continue
    const month = owed.get(bill.billingMonth) || { billingMonth: bill.billingMonth, amount: 0, tenants: new Set() }
    month.amount += left
    month.tenants.add(String(bill.tenant))
    owed.set(bill.billingMonth, month)
  }
  const newest = (a, b) => b.localeCompare(a)
  return {
    months: months.sort(newest),
    security,
    owed: [...owed.values()].sort((a, b) => newest(a.billingMonth, b.billingMonth))
      .map(({ billingMonth, amount, tenants }) => ({ billingMonth, amount, residents: tenants.size })),
  }
}

// --- Payments -----------------------------------------------------------------------------------
export const findPayments = async ({ user, tenantId, rentDueId, status, method }) => {
  const scope = await scopeFor(user, { tenantId }, PAYMENTS)
  if (!scope) return []
  return paymentPopulate(Payment.find({
    ...scope, ...(status ? { status } : {}), ...(method ? { method } : {}), ...(rentDueId ? { rentDue: rentDueId } : {}),
  }).sort({ createdAt: -1 }))
}

export const listPaymentsPage = async ({ user, propertyId, tenantId, rentDueId, status, method, month, search, page = 1, limit = PAGE_SIZE }) => {
  const scope = await scopeFor(user, { propertyId, tenantId }, PAYMENTS)
  if (!scope) return { ...NOTHING, payments: [] }
  const filter = await withSearch(scope, search)
  if (status) filter.status = status
  if (method) filter.method = method
  if (rentDueId) filter.rentDue = rentDueId
  if (month) {
    const { start, end } = monthRange(month)
    filter.paymentDate = { $gte: start, $lt: end }
  }
  const { rows, ...rest } = await paged({ Model: Payment, filter, sort: { createdAt: -1, _id: -1 }, populate: paymentPopulate, page, limit })
  return { ...rest, payments: rows }
}
