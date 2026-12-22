import AccountDeletionRequest from '../models/AccountDeletionRequest.js'
import PasswordResetToken from '../models/PasswordResetToken.js'
import Session from '../models/Session.js'
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import '../models/Property.js'
import { createError, isOwner, notifyStaff, notifyTenantInApp, tenantForUser } from './access.js'
import { recordChange } from './changeLogService.js'
import { deleteKycFile } from './kycStorage.js'

const plain = (doc) => doc?.toObject?.() || doc
const view = (r) => r && { _id: r._id, message: r.message, status: r.status, reason: r.reason, createdAt: r.createdAt, decidedAt: r.decidedAt }

// ── The resident's side ──────────────────────────────
export const getMyDeletionRequest = async (user) => {
  const tenant = await tenantForUser(user)
  const request = await AccountDeletionRequest.findOne({ tenant: tenant._id }).sort({ createdAt: -1 }).lean()
  return { request: view(request), movedOut: tenant.status === 'LEFT' }
}

export const askAccountDeletion = async (user, { message }) => {
  const tenant = await tenantForUser(user)
  const property = tenant.property?._id || tenant.property
  await AccountDeletionRequest.create({ organization: tenant.organization, property, tenant: tenant._id, message: message || '' })
    .catch((error) => { throw error?.code === 11000 ? createError('You have already asked. Please wait for the answer.', 409) : error })
  notifyStaff({
    organization: tenant.organization, property: null, type: 'GENERAL', title: 'Account deletion asked',
    message: `${tenant.name} asks for their account to be deleted. Answer under Setup, Deletion requests.`,
    data: { tenantId: tenant._id }, external: false,
  })
  return getMyDeletionRequest(user)
}

export const withdrawAccountDeletion = async (user, id) => {
  const tenant = await tenantForUser(user)
  const saved = await AccountDeletionRequest.findOneAndUpdate(
    { _id: id, tenant: tenant._id, status: 'WAITING' }, { $set: { status: 'WITHDRAWN', open: false, decidedAt: new Date() } }
  )
  if (!saved) throw createError('This request can no longer be taken back.', 409)
  return getMyDeletionRequest(user)
}

// ── The owner's side ─────────────────────────────────
const requireOwner = (user) => {
  if (!isOwner(user)) throw createError('Only the owner can answer deletion requests.', 403)
}

export const listDeletionRequests = async (user) => {
  requireOwner(user)
  const requests = await AccountDeletionRequest.find({ organization: user.organization }).sort({ open: -1, createdAt: -1 }).limit(100)
    .populate('tenant', 'name phone status').populate('property', 'name').lean()
  return { requests: requests.filter((r) => r.tenant) }
}

// Takes the request so that two answers cannot both go through.
const take = async (user, id, set) => {
  const request = await AccountDeletionRequest.findOneAndUpdate(
    { _id: id, organization: user.organization, status: 'WAITING' },
    { $set: { ...set, open: false, decidedBy: user._id, decidedAt: new Date() } }, { returnDocument: 'after' }
  )
  if (!request) throw createError('This request has already been answered.', 409)
  return request
}

export const declineAccountDeletion = async ({ user, id, reason }) => {
  requireOwner(user)
  const request = await take(user, id, { status: 'DECLINED', reason })
  const tenant = await Tenant.findById(request.tenant)
  if (tenant) await notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Account deletion declined', message: reason })
  return listDeletionRequests(user)
}

// Ends the sign-in and removes its phone, e-mail, password and picture. The ID papers go only when the owner
// says so. Rent, payments and signed agreements stay: they are the accounts of the business.
export const approveAccountDeletion = async ({ user, id, deleteFiles = false }) => {
  requireOwner(user)
  const waiting = await AccountDeletionRequest.findOne({ _id: id, organization: user.organization, status: 'WAITING' }).lean()
  if (!waiting) throw createError('This request has already been answered.', 409)
  const tenant = await Tenant.findOne({ _id: waiting.tenant, organization: user.organization }).select('+profilePicture')
  if (!tenant) throw createError('Resident not found.', 404)
  if (tenant.status !== 'LEFT') throw createError('This resident still lives here. Record the move-out first.', 409)
  await take(user, id, { status: 'DONE', filesDeleted: deleteFiles })

  const files = tenant.profilePicture?.storage ? [plain(tenant.profilePicture)] : []
  if (deleteFiles) files.push(...tenant.kyc.documents.map(plain))
  const account = tenant.user ? await User.findOne({ _id: tenant.user, role: 'TENANT', organization: user.organization }).select('+profilePicture') : null
  if (account?.profilePicture?.storage) files.push(plain(account.profilePicture))

  await Tenant.updateOne({ _id: tenant._id }, {
    $unset: { profilePicture: '', user: '' },
    $set: { profilePictureAt: null, ...(deleteFiles ? { 'kyc.documents': [] } : {}) },
  })
  if (account) {
    // The name stays, since it is on receipts. The phone number becomes free to use again.
    await User.updateOne({ _id: account._id }, {
      $set: { phone: `closed-${account._id}`, status: 'DEACTIVATED', profilePhoto: null, profilePictureAt: null },
      $unset: { email: '', passwordHash: '', profilePicture: '' }, $inc: { tokenVersion: 1 },
    })
    await Promise.all([Session.deleteMany({ user: account._id }), PasswordResetToken.deleteMany({ user: account._id })])
  }
  await Promise.all(files.map((file) => deleteKycFile(file)))
  await recordChange({ user, area: 'TENANT', action: `Deleted the account of ${tenant.name}${deleteFiles ? ' and their ID papers' : ''}`, property: tenant.property })
  return listDeletionRequests(user)
}
