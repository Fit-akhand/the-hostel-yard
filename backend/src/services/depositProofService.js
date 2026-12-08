import Deposit from '../models/Deposit.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkPropertyAccess, createError, isOwner } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

// The optional photo of a security payment. Only the owner and the team allowed to handle that property's money can add or see it.
const load = async (user, tenantId, permissions) => {
  const deposit = await Deposit.findOne({ tenant: tenantId, organization: user.organization }).select('+proof')
  if (!deposit) throw createError('No security is recorded for this resident.', 404)
  if (!isOwner(user)) {
    let allowed = false
    for (const permission of permissions) {
      allowed = allowed || (await checkPropertyAccess({ user, propertyId: deposit.property, permission }).then(() => true, () => false))
    }
    if (!allowed) throw createError('You are not allowed to do this.', 403)
  }
  return deposit
}

export const addDepositProof = async ({ user, tenantId, file }) => {
  if (!file) throw createError('Choose the photo to attach.', 400)
  const deposit = await load(user, tenantId, [PERMISSIONS.COLLECT_RENT, PERMISSIONS.VERIFY_PAYMENTS])
  const previous = deposit.proof?.toObject?.() || deposit.proof
  const saved = await saveKycFile({ organization: deposit.organization, tenantId: deposit.tenant, buffer: file.buffer, mimeType: file.mimetype })
  deposit.proof = { ...saved, mimeType: file.mimetype, uploadedBy: user._id, uploadedAt: new Date() }
  deposit.hasProof = true
  await deposit.save()
  if (previous) await deleteKycFile(previous)
  return { hasProof: true }
}

export const getDepositProof = async ({ user, tenantId }) => {
  const deposit = await load(user, tenantId, [PERMISSIONS.VIEW_PAYMENTS, PERMISSIONS.VERIFY_PAYMENTS, PERMISSIONS.COLLECT_RENT])
  if (!deposit.proof) throw createError('No photo was attached to this security payment.', 404)
  return deposit.proof
}
