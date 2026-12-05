import PaymentSettings from '../models/PaymentSettings.js'
import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { listChanges, recordChange } from './changeLogService.js'
import { createError, isOwner } from './access.js'

// Where each property's money is paid: UPI ID, QR and bank account. Only the owner changes it; managers who
// may view payment settings can read it. Money always goes straight to the business account.

const EMPTY_BANK = { holder: null, accountNumber: null, ifsc: null, bankName: null }
const TEXT_FIELDS = ['upiId', 'accountName', 'qrImageUrl', 'qrImageData', 'paymentInstructions', 'isEnabled']
const QR_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const QR_MAX_BYTES = 400 * 1024
const DEFAULT_INSTRUCTIONS = 'Scan the QR and pay your rent.'

const snapshot = (settings) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, settings?.[f] ?? null])),
  ...Object.fromEntries(Object.keys(EMPTY_BANK).map((f) => [`bank.${f}`, settings?.bank?.[f] ?? null])),
})

// Records the names of what changed. Values are never recorded or logged.
const note = async ({ user, property, action, before, after }) => {
  const fields = Object.keys(after).filter((key) => before[key] !== after[key])
  if (fields.length) await recordChange({ user, area: 'PAYMENT_DETAILS', action, property, fields })
}

const findProperty = async (user, propertyId) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const property = await Property.findOne({ _id: propertyId, organization: user.organization })
  if (!property) throw createError('Property not found.', 404)
  return property
}

const requireOwner = (user) => {
  if (!isOwner(user)) throw createError('Only the owner can change payment details.', 403)
}

const checkViewAccess = async (user, propertyId) => {
  const property = await findProperty(user, propertyId)
  if (isOwner(user)) return property
  if (user.role === 'PROPERTY_MANAGER') {
    const assignment = await PropertyManagerAssignment.findOne({ manager: user._id, property: property._id, status: 'ACTIVE' })
    if (!assignment) throw createError('You are not assigned to this property.', 403)
    if (!assignment.permissions.includes(PERMISSIONS.VIEW_PAYMENT_SETTINGS)) throw createError('You do not have permission to perform this action.', 403)
    return property
  }
  throw createError('You are not authorized to access this property.', 403)
}

const findSettings = async (user, propertyId) => {
  const settings = await PaymentSettings.findOne({ property: propertyId, organization: user.organization })
  if (!settings) throw createError('Payment settings not configured for this property.', 404)
  return settings
}

export const createPaymentSettings = async ({ user, propertyId, settingsData }) => {
  requireOwner(user)
  await findProperty(user, propertyId)
  if (await PaymentSettings.exists({ property: propertyId, organization: user.organization })) {
    throw createError('Payment settings already exist for this property.', 409)
  }
  const settings = await PaymentSettings.create({
    organization: user.organization,
    property: propertyId,
    upiId: settingsData.upiId ?? null,
    accountName: settingsData.accountName ?? null,
    qrImageUrl: settingsData.qrImageUrl ?? null,
    qrImagePublicId: null,
    bank: settingsData.bank || EMPTY_BANK,
    paymentInstructions: settingsData.paymentInstructions ?? DEFAULT_INSTRUCTIONS,
    isEnabled: settingsData.isEnabled ?? true,
  })
  await note({ user, property: propertyId, action: 'Added payment details', before: snapshot(null), after: snapshot(settings) })
  return settings
}

export const getPaymentSettings = async ({ user, propertyId }) => {
  await checkViewAccess(user, propertyId)
  const settings = await findSettings(user, propertyId)
  return settings.populate('property', 'name type city state address pincode status')
}

const change = async ({ user, propertyId, action, apply }) => {
  requireOwner(user)
  await findProperty(user, propertyId)
  const settings = await findSettings(user, propertyId)
  const before = snapshot(settings)
  apply(settings)
  await settings.save()
  await note({ user, property: propertyId, action, before, after: snapshot(settings) })
  return settings
}

export const updatePaymentSettings = ({ user, propertyId, settingsData }) =>
  change({
    user, propertyId, action: 'Changed payment details',
    apply: (settings) => {
      for (const field of TEXT_FIELDS) if (settingsData[field] !== undefined) settings[field] = settingsData[field]
      if (settingsData.bank !== undefined) settings.bank = settingsData.bank || EMPTY_BANK
    },
  })

// The owner's own QR picture (PNG, JPG or WEBP, up to 400 KB). Shown to residents and the team where a QR is needed.
export const uploadPaymentQr = async ({ user, propertyId, file }) => {
  if (!file) throw createError('Choose the QR picture.', 400)
  if (!QR_TYPES.includes(file.mimetype)) throw createError('The QR must be a PNG, JPG or WEBP picture.', 400)
  if (file.size > QR_MAX_BYTES) throw createError('The QR picture is larger than 400 KB. Use a smaller picture.', 400)
  const data = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`
  return change({ user, propertyId, action: 'Uploaded a QR picture', apply: (settings) => { settings.qrImageData = data } })
}

export const removePaymentQr = ({ user, propertyId }) =>
  change({ user, propertyId, action: 'Removed the QR picture', apply: (settings) => { settings.qrImageData = null } })

export const enablePaymentSettings = ({ user, propertyId }) =>
  change({ user, propertyId, action: 'Turned payments on', apply: (settings) => { settings.isEnabled = true } })

export const disablePaymentSettings = ({ user, propertyId }) =>
  change({ user, propertyId, action: 'Turned payments off', apply: (settings) => { settings.isEnabled = false } })

// "Use for all": copies this property's payment details to every other active property.
export const applyToAllProperties = async ({ user, propertyId }) => {
  requireOwner(user)
  await findProperty(user, propertyId)
  const source = await findSettings(user, propertyId)
  const copy = {
    upiId: source.upiId, accountName: source.accountName, qrImageUrl: source.qrImageUrl, qrImageData: source.qrImageData, qrImagePublicId: source.qrImagePublicId,
    bank: source.bank?.accountNumber ? source.toObject().bank : EMPTY_BANK, paymentInstructions: source.paymentInstructions, isEnabled: source.isEnabled,
  }
  const others = await Property.find({ organization: user.organization, status: 'ACTIVE', _id: { $ne: propertyId } }).select('_id').lean()
  for (const { _id } of others) {
    const settings = (await PaymentSettings.findOne({ property: _id })) || new PaymentSettings({ organization: user.organization, property: _id })
    const before = settings.isNew ? snapshot(null) : snapshot(settings)
    settings.set(copy)
    await settings.save()
    await note({ user, property: _id, action: 'Copied from another property', before, after: snapshot(settings) })
  }
  return { updated: others.length }
}

export const getPaymentHistory = async ({ user, propertyId }) => {
  requireOwner(user)
  await findProperty(user, propertyId)
  return { changes: await listChanges({ organization: user.organization, area: 'PAYMENT_DETAILS', property: propertyId }) }
}
