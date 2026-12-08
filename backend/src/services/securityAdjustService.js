import Deposit from '../models/Deposit.js'
import RentDue from '../models/RentDue.js'
import SecurityAdjustRequest from '../models/SecurityAdjustRequest.js'
import Tenant from '../models/Tenant.js'
import '../models/Property.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { accessiblePropertyIds, checkResidentAccess, createError, isOwner, notifyStaff, notifyTenantInApp, tenantForUser } from './access.js'
import { buildSettlement, mustForfeit, settleDeposit } from './depositService.js'

const SEE = [PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_PAYMENTS]
const requireManagement = (user) => {
  if (!isOwner(user) && user.role !== 'PROPERTY_MANAGER') throw createError('Only the owner or a manager can answer security requests.', 403)
}
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

// A resident can ask once they have given notice to leave and their security is still held.
const whyNot = async (tenant) => {
  if (tenant.status === 'LEFT') return 'You have moved out.'
  if (tenant.status !== 'NOTICE_PERIOD') return 'You can ask once you have given notice to leave.'
  const deposit = await Deposit.findOne({ tenant: tenant._id })
  if (!deposit) return 'No security is recorded for you.'
  if (deposit.status === 'SETTLED') return 'Your security has already been settled.'
  return null
}

const openDues = (tenant) => RentDue.find({ tenant: tenant._id, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } }).sort({ dueDate: 1 })

// What would happen to the security if everything is in order: unpaid rent is cleared from it, the rest comes back.
const preview = async (tenantOrId) => {
  const tenant = tenantOrId.noticeGivenBy !== undefined ? tenantOrId : await Tenant.findById(tenantOrId._id).select('noticeGivenBy noticeShortDays').lean()
  const deposit = await Deposit.findOne({ tenant: tenantOrId._id })
  if (!deposit) return null
  const forfeit = mustForfeit(tenant || {})
  const result = buildSettlement({ depositAmount: deposit.amount - (deposit.adjusted || 0), dues: await openDues(tenantOrId), forfeit })
  return { security: deposit.amount - (deposit.adjusted || 0), forfeit, rentAdjusted: result.rentAdjusted, unpaidRent: result.unpaidRent, refund: result.refundAmount, forfeited: result.forfeited, stillOwed: result.stillOwed }
}

const view = (request) =>
  request && { _id: request._id, message: request.message, status: request.status, reason: request.reason, result: request.result, createdAt: request.createdAt, decidedAt: request.decidedAt }

export const getMySecurityAdjust = async (user) => {
  const tenant = await tenantForUser(user)
  const request = await SecurityAdjustRequest.findOne({ tenant: tenant._id }).sort({ createdAt: -1 }).lean()
  const blocked = await whyNot(tenant)
  return { request: view(request), canAsk: !blocked && !request?.open, why: blocked, preview: await preview(tenant) }
}

export const askSecurityAdjust = async (user, { message }) => {
  const tenant = await tenantForUser(user)
  const blocked = await whyNot(tenant)
  if (blocked) throw createError(blocked, 400)
  const property = tenant.property?._id || tenant.property
  const request = await SecurityAdjustRequest.create({ organization: tenant.organization, property, tenant: tenant._id, message: message || '' })
    .catch((error) => { throw error?.code === 11000 ? createError('You already have a request waiting.', 409) : error })
  notifyStaff({
    organization: tenant.organization, property, type: 'SECURITY_ADJUST_REQUEST', title: 'Security adjustment asked',
    message: `${tenant.name} asks to adjust their security before leaving. Check the room and the dues, then answer under Deposits.`,
    data: { tenantId: tenant._id, requestId: request._id }, external: false,
  })
  return getMySecurityAdjust(user)
}

export const withdrawSecurityAdjust = async (user, id) => {
  const tenant = await tenantForUser(user)
  const saved = await SecurityAdjustRequest.findOneAndUpdate(
    { _id: id, tenant: tenant._id, status: 'WAITING' },
    { $set: { status: 'WITHDRAWN', open: false, decidedAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('This request can no longer be taken back.', 409)
  return getMySecurityAdjust(user)
}

// Waiting requests across the properties this person may see, oldest first.
export const listSecurityAdjustRequests = async ({ user, propertyId }) => {
  requireManagement(user)
  const allowed = (await accessiblePropertyIds(user, SEE)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
  const rows = await SecurityAdjustRequest.find({ organization: user.organization, property: propertyId || { $in: allowed }, open: true })
    .populate('tenant', 'name phone status expectedMoveOutDate')
    .populate('property', 'name')
    .sort({ createdAt: 1 })
    .lean()
  const out = []
  for (const row of rows) {
    if (!row.tenant) continue
    out.push({ ...row, preview: await preview({ _id: row.tenant._id }) })
  }
  return { requests: out }
}

const loadOpen = async (user, id) => {
  requireManagement(user)
  const request = await SecurityAdjustRequest.findOne({ _id: id, organization: user.organization })
  if (!request) throw createError('Request not found.', 404)
  await checkResidentAccess({ user, tenantId: request.tenant, propertyId: request.property, permission: PERMISSIONS.EDIT_TENANTS })
  if (!request.open) throw createError('This request has already been answered.', 409)
  return request
}

// Yes: the security is settled now. Unpaid rent is cleared from it and the rest is refunded.
export const approveSecurityAdjust = async ({ user, id, deductions = [], refundMethod, keepSecurity = false }) => {
  const request = await loadOpen(user, id)
  const claimed = await SecurityAdjustRequest.findOneAndUpdate({ _id: id, open: true }, { $set: { open: false, status: 'APPROVED', decidedBy: user._id, decidedByName: user.name, decidedAt: new Date() } }, { returnDocument: 'after' })
  if (!claimed) throw createError('This request has already been answered.', 409)
  try {
    const deposit = await settleDeposit({ user, tenantId: request.tenant, deductions, refundMethod, keepSecurity })
    const result = { rentAdjusted: deposit.settlement.rentAdjusted, refundAmount: deposit.settlement.refundAmount, stillOwed: deposit.settlement.stillOwed }
    await SecurityAdjustRequest.updateOne({ _id: id }, { $set: { result } })
    const tenant = await Tenant.findById(request.tenant)
    notifyTenantInApp({
      tenant, type: 'SECURITY_ADJUST_APPROVED', title: 'Security adjusted',
      message: deposit.settlement.forfeited ? `Your security of ${rupees(deposit.settlement.forfeited)} is not refundable because a month's notice was not given.${result.stillOwed ? ` ${rupees(result.stillOwed)} is still due.` : ''}` : `Your security is settled. ${rupees(result.rentAdjusted)} was adjusted against rent${result.refundAmount ? ` and ${rupees(result.refundAmount)} will be returned to you` : ''}.${result.stillOwed ? ` ${rupees(result.stillOwed)} is still due.` : ''}`,
      data: { requestId: id },
    })
    return { request: await SecurityAdjustRequest.findById(id).lean(), settlement: deposit.settlement }
  } catch (error) {
    // Nothing was settled, so the request goes back to waiting.
    await SecurityAdjustRequest.updateOne({ _id: id }, { $set: { open: true, status: 'WAITING', decidedBy: null, decidedByName: null, decidedAt: null } })
    throw error
  }
}

export const declineSecurityAdjust = async ({ user, id, reason }) => {
  await loadOpen(user, id)
  const saved = await SecurityAdjustRequest.findOneAndUpdate(
    { _id: id, open: true },
    { $set: { open: false, status: 'DECLINED', reason, decidedBy: user._id, decidedByName: user.name, decidedAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('This request has already been answered.', 409)
  const tenant = await Tenant.findById(saved.tenant)
  notifyTenantInApp({ tenant, type: 'SECURITY_ADJUST_DECLINED', title: 'Security not adjusted yet', message: reason, data: { requestId: saved._id } })
  return { request: saved }
}
