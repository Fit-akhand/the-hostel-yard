import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkResidentAccess, createError, tenantForUser } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

// A resident's own profile picture. It is separate from the booking photo and ID, which only the team changes.
const PICTURES = ['image/jpeg', 'image/png', 'image/webp']

const load = async (tenantId) => Tenant.findById(tenantId).select('+profilePicture')
const plain = (picture) => picture?.toObject?.() || picture

export const myPictureInfo = async (user) => {
  const tenant = await tenantForUser(user)
  return { updatedAt: tenant.profilePictureAt || null }
}

export const myPicture = async (user) => {
  const tenant = await load((await tenantForUser(user))._id)
  if (!tenant?.profilePicture?.storage) throw createError('No profile picture yet.', 404)
  return plain(tenant.profilePicture)
}

export const saveMyPicture = async (user, file) => {
  if (!file || !PICTURES.includes(file.mimetype)) throw createError('Choose a JPG, PNG or WEBP picture.', 400)
  const tenant = await load((await tenantForUser(user))._id)
  const previous = tenant.profilePicture?.storage ? plain(tenant.profilePicture) : null
  const saved = await saveKycFile({ organization: tenant.organization, tenantId: tenant._id, buffer: file.buffer, mimeType: file.mimetype })
  tenant.profilePicture = { ...saved, mimeType: file.mimetype }
  tenant.profilePictureAt = new Date()
  await tenant.save()
  if (previous) await deleteKycFile(previous)
  return { updatedAt: tenant.profilePictureAt }
}

export const removeMyPicture = async (user) => {
  const tenant = await load((await tenantForUser(user))._id)
  if (tenant.profilePicture?.storage) await deleteKycFile(plain(tenant.profilePicture))
  await Tenant.updateOne({ _id: tenant._id }, { $unset: { profilePicture: '' }, $set: { profilePictureAt: null } })
  return { updatedAt: null }
}

export const residentPicture = async (user, tenantId) => {
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization }).select('+profilePicture')
  if (!tenant) throw createError('Resident not found.', 404)
  await checkResidentAccess({ user, tenantId: tenant._id, propertyId: tenant.property, permission: PERMISSIONS.VIEW_TENANTS })
  if (!tenant.profilePicture?.storage) throw createError('No profile picture yet.', 404)
  return plain(tenant.profilePicture)
}
