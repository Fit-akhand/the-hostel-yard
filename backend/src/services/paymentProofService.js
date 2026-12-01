import Payment from '../models/Payment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkPropertyAccess, createError, isOwner, tenantForUser } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

// The optional photo of a rent payment. Only the person paying and the team allowed to handle that property's
// money can add or see it. Files are private, like ID documents.

const SEE = [PERMISSIONS.VIEW_PAYMENTS, PERMISSIONS.VERIFY_PAYMENTS, PERMISSIONS.COLLECT_RENT]
const ADD = [PERMISSIONS.COLLECT_RENT, PERMISSIONS.VERIFY_PAYMENTS]

const load = async (user, paymentId, permission) => {
  const payment = await Payment.findOne({ _id: paymentId, organization: user.organization }).select('+proof')
  if (!payment) throw createError('Payment not found.', 404)
  if (user.role === 'TENANT') {
    const tenant = await tenantForUser(user)
    if (String(payment.tenant) !== String(tenant._id)) throw createError('Payment not found.', 404)
  } else if (!isOwner(user)) {
    await checkPropertyAccess({ user, propertyId: payment.property, permission })
  }
  return payment
}

export const addPaymentProof = async ({ user, paymentId, file }) => {
  if (!file) throw createError('Choose the photo to attach.', 400)
  const payment = await load(user, paymentId, ADD)
  if (payment.status === 'REJECTED') throw createError('This payment was removed or rejected.', 409)
  // Once a payment is verified, the photo it was verified with stays. A photo can still be added if there is none.
  if (payment.status === 'VERIFIED' && payment.proof) throw createError('This payment is already verified. Its photo cannot be replaced.', 409)
  const previous = payment.proof?.toObject?.() || payment.proof
  const saved = await saveKycFile({ organization: payment.organization, tenantId: payment.tenant, buffer: file.buffer, mimeType: file.mimetype })
  payment.proof = { ...saved, mimeType: file.mimetype, uploadedBy: user._id, uploadedAt: new Date() }
  payment.hasProof = true
  await payment.save()
  if (previous) await deleteKycFile(previous)
  return { hasProof: true }
}

export const getPaymentProof = async ({ user, paymentId }) => {
  const payment = await load(user, paymentId, SEE)
  if (!payment.proof) throw createError('No photo was attached to this payment.', 404)
  return payment.proof
}
