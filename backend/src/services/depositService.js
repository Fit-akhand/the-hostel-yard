import Deposit from '../models/Deposit.js'
import Tenant from '../models/Tenant.js'
import RentDue from '../models/RentDue.js'
import Payment from '../models/Payment.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { DEPOSIT_NOTE } from '../utils/monthRules.js'
import { inTransaction } from '../utils/transaction.js'
import { nextReceiptNumber } from './receiptNumber.js'
import { recordChange } from './changeLogService.js'
import { assertOpenDays } from './monthLock.js'

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
// Marks rent paid out of a deposit, so it is not edited as if it were money received.
export { DEPOSIT_NOTE }
const pad = (n) => String(n).padStart(2, '0')
const todayText = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

// Owners may do everything. Managers need the tenant permission on the property.
const assertAccess = async (user, propertyId, write) => {
  if (!user.organization) throw fail('User is not associated with an organization.')
  if (user.role === 'BUSINESS_OWNER') return
  if (user.role === 'PROPERTY_MANAGER') {
    const a = await PropertyManagerAssignment.findOne({ manager: user._id, property: propertyId, status: 'ACTIVE' })
    if (a?.permissions.includes(write ? PERMISSIONS.EDIT_TENANTS : PERMISSIONS.VIEW_TENANTS)) return
  }
  throw fail('You do not have permission to do this.', 403)
}

const loadTenant = async (user, tenantId) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw fail('Tenant not found.', 404)
  return tenant
}

export const listDeposits = async ({ user, propertyId }) => {
  if (!user.organization) throw fail('User is not associated with an organization.')
  const filter = { organization: user.organization }
  if (propertyId) { await assertAccess(user, propertyId, false); filter.property = propertyId }
  else if (user.role !== 'BUSINESS_OWNER') {
    const rows = await PropertyManagerAssignment.find({ manager: user._id, status: 'ACTIVE', permissions: PERMISSIONS.VIEW_TENANTS }).select('property')
    filter.property = { $in: rows.map((r) => r.property) }
  }
  return Deposit.find(filter).populate('tenant', 'name phone status').populate('property', 'name').sort({ createdAt: -1 })
}

export const getTenantDeposit = async ({ user, tenantId }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertAccess(user, tenant.property, false)
  return Deposit.findOne({ tenant: tenantId })
}

export const saveDeposit = async ({ user, tenantId, data }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertAccess(user, tenant.property, true)
  const existing = await Deposit.findOne({ tenant: tenantId })
  if (existing?.status === 'SETTLED') throw fail('This deposit has already been settled.', 409)
  if (!existing || ['amount', 'receivedOn', 'method'].some((key) => data[key] !== undefined && data[key] !== existing[key])) await assertOpenDays(existing?.property || tenant.property, [existing?.receivedOn, data.receivedOn])
  if (existing) {
    // Not once it has been settled, even a moment ago.
    const saved = await Deposit.findOneAndUpdate({ _id: existing._id, status: 'HELD' }, { $set: data }, { returnDocument: 'after', runValidators: true })
    if (!saved) throw fail('This deposit has already been settled.', 409)
    return saved
  }
  return Deposit.create({ ...data, organization: user.organization, property: tenant.property, tenant: tenantId, recordedBy: user._id })
}

// What would happen if the tenant were settled now. Dues are taken from the deposit, oldest first.
export const buildSettlement = ({ depositAmount, dues, deductions = [], forfeit = false }) => {
  // The resident did not give a month's notice: the whole security is kept and every unpaid rupee stays owed.
  if (forfeit) {
    const deductionsTotal = deductions.reduce((t, d) => t + d.amount, 0)
    const unpaidRent = dues.reduce((t, d) => t + (d.amount - d.paidAmount), 0)
    return { deductionsTotal, unpaidRent, rentAdjusted: 0, adjustments: [], refundAmount: 0, forfeited: depositAmount, stillOwed: deductionsTotal + unpaidRent }
  }
  const deductionsTotal = deductions.reduce((t, d) => t + d.amount, 0)
  const sorted = [...dues].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
  let available = depositAmount
  const adjustments = []

  // Fixed deductions (damages, keys...) come out of the deposit first, then unpaid rent.
  available -= Math.min(available, deductionsTotal)
  for (const due of sorted) {
    const owed = due.amount - due.paidAmount
    const take = Math.min(available, owed)
    if (take > 0) adjustments.push({ dueId: due._id, billingMonth: due.billingMonth, amount: take, fullyCleared: take === owed })
    available -= take
  }

  const unpaidRent = sorted.reduce((t, d) => t + (d.amount - d.paidAmount), 0)
  const rentAdjusted = adjustments.reduce((t, a) => t + a.amount, 0)
  const stillOwed = Math.max(0, deductionsTotal - depositAmount) + Math.max(0, unpaidRent - rentAdjusted)
  return { deductionsTotal, unpaidRent, rentAdjusted, adjustments, refundAmount: Math.max(0, available), forfeited: 0, stillOwed }
}

// A resident who left without giving a month's notice does not get the security back, unless the management waives it.
export const mustForfeit = (tenant, keepSecurity = false) => !keepSecurity && tenant.noticeGivenBy === 'TENANT' && (tenant.noticeShortDays || 0) > 0

const openDues = (organization, tenantId, session = null) =>
  RentDue.find({ organization, tenant: tenantId, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }).sort({ dueDate: 1 }).session(session)

export const previewSettlement = async ({ user, tenantId, deductions = [], keepSecurity = false }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertAccess(user, tenant.property, false)
  const deposit = await Deposit.findOne({ tenant: tenantId })
  if (!deposit) throw fail('No security deposit is recorded for this tenant.', 404)
  const dues = await openDues(user.organization, tenantId)
  const forfeit = mustForfeit(tenant, keepSecurity)
  return { tenant: { _id: tenant._id, name: tenant.name, status: tenant.status, noticeShortDays: tenant.noticeShortDays || 0, noticeGivenBy: tenant.noticeGivenBy }, deposit, dues, forfeit, ...buildSettlement({ depositAmount: deposit.amount - (deposit.adjusted || 0), dues, deductions, forfeit }) }
}

export const settleDeposit = async ({ user, tenantId, deductions = [], refundMethod, settledOn, keepSecurity = false }) => {
  const tenant = await loadTenant(user, tenantId)
  await assertAccess(user, tenant.property, true)
  if (tenant.status === 'ACTIVE') throw fail('Start the notice period (or move the tenant out) before settling the deposit.', 409)

  await assertOpenDays(tenant.property, [settledOn])
  // The rent payments, the bills and the security are saved together, so settling twice at once cuts the rent once.
  const { deposit, result } = await inTransaction((session) => settleInside({ session, user, tenant, deductions, refundMethod, settledOn, keepSecurity }))
  await recordChange({ user, area: 'TENANT', property: tenant.property, action: `Settled the security: ₹${result.refundAmount} to refund, ₹${result.forfeited} forfeited, ₹${result.rentAdjusted} adjusted against rent.` }).catch(() => {})
  return deposit
}

const settleInside = async ({ session, user, tenant, deductions, refundMethod, settledOn, keepSecurity }) => {
  const deposit = await Deposit.findOne({ tenant: tenant._id }).session(session)
  if (!deposit) throw fail('No security deposit is recorded for this tenant.', 404)
  if (deposit.status === 'SETTLED') throw fail('This deposit has already been settled.', 409)

  const dues = await openDues(user.organization, tenant._id, session)
  const result = buildSettlement({ depositAmount: deposit.amount - (deposit.adjusted || 0), dues, deductions, forfeit: mustForfeit(tenant, keepSecurity) })

  // Rent paid out of the deposit is recorded as a normal verified payment, so dues, receipts and reports stay right.
  for (const adj of result.adjustments) {
    const due = dues.find((d) => String(d._id) === String(adj.dueId))
    await Payment.create([{
      organization: user.organization, property: tenant.property, tenant: tenant._id, rentDue: due._id, amount: adj.amount,
      method: 'CASH', status: 'VERIFIED', paymentDate: new Date(), notes: DEPOSIT_NOTE,
      recordedBy: user._id, verifiedBy: user._id, verifiedAt: new Date(), receiptNumber: await nextReceiptNumber(user.organization, session),
    }], { session })
    due.paidAmount += adj.amount
    due.status = due.paidAmount >= due.amount ? 'PAID' : 'PARTIAL'
    await due.save({ session })
  }

  deposit.status = 'SETTLED'
  deposit.settlement = {
    settledOn: settledOn || todayText(), rentAdjusted: result.rentAdjusted, deductions, deductionsTotal: result.deductionsTotal,
    refundAmount: result.refundAmount, forfeited: result.forfeited, refundMethod: result.refundAmount > 0 ? refundMethod || 'CASH' : null,
    stillOwed: result.stillOwed, settledBy: user._id,
  }
  await deposit.save({ session })
  return { deposit, result }
}
