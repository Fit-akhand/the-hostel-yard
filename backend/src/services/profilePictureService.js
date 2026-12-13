import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkResidentAccess, createError, tenantForUser } from './access.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

// A resident's own profile picture. It is separate from the booking photo and ID, which only the team changes.
const PICTURES = ['image/jpeg', 'image/png', 'image/webp']

const load = async (tenantId) => Tenant.findById(tenantId).select('+profilePicture')
const plain = (picture) => picture?.toObject?.() || picture

// The photo taken at booking time. It is the profile picture until the resident adds their own, and it is never
// removed or replaced by that: removing their own picture shows it again.
const livePhoto = async (tenantId) => {
  const tenant = await Tenant.findById(tenantId).select('kyc.documents')
  const doc = [...(tenant?.kyc?.documents || [])].reverse().find((d) => d.kind === 'PHOTO' && d.mimeType?.startsWith('image/'))
  return doc ? { doc: plain(doc), at: doc.uploadedAt || new Date(0) } : null
}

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

// Profile picture for any logged-in user (owner, landlord, manager, staff, or resident).
// For residents, falls back to / syncs with their Tenant profilePicture so existing photos keep working.
export const userPictureInfo = async (user) => {
  if (user.role === 'TENANT') {
    const tenant = await tenantForUser(user).catch(() => null)
    if (tenant?.profilePictureAt) return { updatedAt: tenant.profilePictureAt }
    const live = tenant ? await livePhoto(tenant._id) : null
    if (live) return { updatedAt: live.at, isLivePhoto: true }
  }
  const doc = await User.findById(user._id).select('profilePictureAt').lean()
  return { updatedAt: doc?.profilePictureAt || null }
}

export const userPicture = async (user) => {
  if (user.role === 'TENANT') {
    const tenant = await tenantForUser(user).catch(() => null)
    if (tenant) {
      const t = await load(tenant._id)
      if (t?.profilePicture?.storage) return plain(t.profilePicture)
      const live = await livePhoto(tenant._id)
      if (live) return live.doc
    }
  }
  const doc = await User.findById(user._id).select('+profilePicture')
  if (!doc?.profilePicture?.storage) throw createError('No profile picture yet.', 404)
  return plain(doc.profilePicture)
}

export const saveUserPicture = async (user, file) => {
  if (user.role === 'TENANT') return saveMyPicture(user, file)
  if (!file || !PICTURES.includes(file.mimetype)) throw createError('Choose a JPG, PNG or WEBP picture.', 400)
  const doc = await User.findById(user._id).select('+profilePicture')
  if (!doc) throw createError('Account not found.', 404)
  const previous = doc.profilePicture?.storage ? plain(doc.profilePicture) : null
  const saved = await saveKycFile({ organization: doc.organization || doc._id, tenantId: doc._id, buffer: file.buffer, mimeType: file.mimetype })
  doc.profilePicture = { ...saved, mimeType: file.mimetype }
  doc.profilePictureAt = new Date()
  await doc.save()
  if (previous) await deleteKycFile(previous)
  return { updatedAt: doc.profilePictureAt }
}

export const removeUserPicture = async (user) => {
  if (user.role === 'TENANT') return removeMyPicture(user)
  const doc = await User.findById(user._id).select('+profilePicture')
  if (doc?.profilePicture?.storage) await deleteKycFile(plain(doc.profilePicture))
  await User.updateOne({ _id: user._id }, { $unset: { profilePicture: '' }, $set: { profilePictureAt: null } })
  return { updatedAt: null }
}
