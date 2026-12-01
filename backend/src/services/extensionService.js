import ExtensionRequest from '../models/ExtensionRequest.js'
import Tenant from '../models/Tenant.js'
import '../models/Property.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { todayInIndia } from '../utils/passRules.js'
import { accessiblePropertyIds, checkResidentAccess, createError, isOwner, notifyStaff, notifyTenantInApp, tenantForUser } from './access.js'

const VIEW = [PERMISSIONS.VIEW_TENANTS, PERMISSIONS.VIEW_DOCUMENTS]
const MANAGE = [PERMISSIONS.MANAGE_DOCUMENTS, PERMISSIONS.EDIT_TENANTS]
// Only the owner and managers answer requests.
const requireManagement = (user) => {
  if (!isOwner(user) && user.role !== 'PROPERTY_MANAGER') throw createError('Only the owner or a manager can answer extension requests.', 403)
}

const whyNot = (tenant) => {
  if (tenant.status === 'LEFT') return 'You have moved out.'
  if (tenant.status === 'NOTICE_PERIOD') return 'You have given move-out notice. Withdraw it first if you want to stay.'
  if (!tenant.agreementEndDate) return 'There is no agreement to extend yet.'
  return null
}

const mine = (request) =>
  request && {
    _id: request._id, months: request.months, message: request.message, status: request.status, reason: request.reason,
    document: request.document, createdAt: request.createdAt, decidedAt: request.decidedAt,
  }

export const getMyExtension = async (user) => {
  const tenant = await tenantForUser(user)
  const request = await ExtensionRequest.findOne({ tenant: tenant._id }).sort({ createdAt: -1 }).lean()
  const blocked = whyNot(tenant)
  return { request: mine(request), canAsk: !blocked && !request?.open, why: blocked, agreementEnds: tenant.agreementEndDate ? todayInIndia(tenant.agreementEndDate) : null }
}

export const askForExtension = async (user, { months, message }) => {
  const tenant = await tenantForUser(user)
  const blocked = whyNot(tenant)
  if (blocked) throw createError(blocked, 400)
  const property = tenant.property?._id || tenant.property
  const request = await ExtensionRequest.create({ organization: tenant.organization, property, tenant: tenant._id, months, message: message || '' })
    .catch((error) => { throw error?.code === 11000 ? createError('You already have a request waiting.', 409) : error })
  notifyStaff({
    organization: tenant.organization, property, type: 'EXTENSION_REQUEST', title: 'Agreement extension asked',
    message: `${tenant.name} asks to extend by ${months} month${months === 1 ? '' : 's'}.`,
    data: { tenantId: tenant._id, requestId: request._id }, external: false,
  })
  return getMyExtension(user)
}

export const withdrawExtension = async (user, id) => {
  const tenant = await tenantForUser(user)
  const saved = await ExtensionRequest.findOneAndUpdate(
    { _id: id, tenant: tenant._id, status: 'WAITING' },
    { $set: { status: 'WITHDRAWN', open: false, decidedAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('This request can no longer be taken back.', 409)
  return getMyExtension(user)
}

// Open requests across the properties this person may see, oldest first.
export const listExtensionRequests = async ({ user, propertyId }) => {
  requireManagement(user)
  const allowed = (await accessiblePropertyIds(user, VIEW)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not assigned to this property.', 403)
  const rows = await ExtensionRequest.find({ organization: user.organization, property: propertyId || { $in: allowed }, open: true })
    .populate('tenant', 'name phone status agreementEndDate')
    .populate('property', 'name')
    .sort({ createdAt: 1 })
    .lean()
  return { requests: rows.filter((r) => r.tenant && r.tenant.status === 'ACTIVE') }
}

export const getTenantExtension = async ({ user, tenantId }) => {
  requireManagement(user)
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Resident not found.', 404)
  await checkResidentAccess({ user, tenantId: tenant._id, propertyId: tenant.property, permission: VIEW })
  return { request: await ExtensionRequest.findOne({ tenant: tenant._id }).sort({ createdAt: -1 }).lean() }
}

export const declineExtension = async ({ user, id, reason }) => {
  requireManagement(user)
  const request = await ExtensionRequest.findOne({ _id: id, organization: user.organization })
  if (!request) throw createError('Request not found.', 404)
  await checkResidentAccess({ user, tenantId: request.tenant, propertyId: request.property, permission: MANAGE })
  const saved = await ExtensionRequest.findOneAndUpdate(
    { _id: id, status: 'WAITING' },
    { $set: { status: 'DECLINED', open: false, reason, decidedBy: user._id, decidedByName: user.name, decidedAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('A renewal agreement is already made or the request is closed. Cancel the agreement first.', 409)
  const tenant = await Tenant.findById(saved.tenant)
  notifyTenantInApp({ tenant, type: 'EXTENSION_DECLINED', title: 'Extension not agreed', message: reason, data: { requestId: saved._id } })
  return { request: saved }
}

// ── Kept in step with the agreement and with move-out notices ──
export const linkRenewal = ({ tenantId, documentId, user }) =>
  ExtensionRequest.updateOne(
    { tenant: tenantId, open: true },
    { $set: { status: 'RENEWING', document: documentId, decidedBy: user._id, decidedByName: user.name, decidedAt: new Date() } }
  )

export const extensionSigned = (document) =>
  ExtensionRequest.updateMany({ tenant: document.tenant, open: true, $or: [{ document: document._id }, { status: 'WAITING' }] }, { $set: { status: 'DONE', open: false, document: document._id } })

// A cancelled renewal puts the request back in the waiting list.
export const extensionCancelled = (document) =>
  ExtensionRequest.updateOne({ document: document._id, status: 'RENEWING' }, { $set: { status: 'WAITING', document: null, decidedBy: null, decidedByName: null, decidedAt: null } })

export const extensionEndedByNotice = (tenantId) =>
  ExtensionRequest.updateMany({ tenant: tenantId, open: true }, { $set: { status: 'WITHDRAWN', open: false, reason: 'Move-out notice was given.', decidedAt: new Date() } })
