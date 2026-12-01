import User from '../models/User.js'
import TenantInvitation from '../models/TenantInvitation.js'
import { phoneForms, storedPhone } from '../utils/loginPhone.js'
import { createError } from './access.js'

const TAKEN = 'This mobile number already signs in to another account.'

// A resident's mobile number is also how they sign in, so editing it moves their account to the new number.
// Returns what has to be saved together with the tenant, or null when the account needs no change.
export const planPhoneChange = async (tenant, value) => {
  const changed = String(value).trim() !== tenant.phone
  const account = tenant.user ? await User.findById(tenant.user) : null
  // An unchanged number is left exactly as it is, even an old placeholder.
  if (!changed && (!account || account.phone === tenant.phone)) return { phone: tenant.phone, account: null }

  const phone = storedPhone(value)
  if (!phone) throw createError('Enter a valid 10-digit mobile number.', 400)
  if (!account || account.role !== 'TENANT' || account.phone === phone) return { phone, account: null }
  if (await User.exists({ _id: { $ne: account._id }, phone: { $in: phoneForms(phone) } })) throw createError(TAKEN, 409)
  return { phone, account }
}

// Saves the tenant and, with it, their sign-in number. Both change or neither does.
export const saveWithPhone = async (tenant, { phone, account }) => {
  tenant.phone = phone
  if (!account) {
    await tenant.save()
    return null
  }
  const invited = account.status === 'INVITED'
  const session = await tenant.db.startSession()
  try {
    await session.withTransaction(async () => {
      await tenant.save({ session })
      await User.updateOne({ _id: account._id }, { $set: { phone } }, { session, runValidators: true })
      // A link sent to the old number must not open the account any more.
      if (invited) await TenantInvitation.updateMany({ tenant: tenant._id, status: 'PENDING' }, { $set: { status: 'CANCELLED' } }, { session })
    })
  } catch (error) {
    throw error?.code === 11000 ? createError(TAKEN, 409) : error
  } finally {
    await session.endSession()
  }
  return invited ? 'The old invitation link no longer works. Send a new invitation to the new number.' : 'They now sign in with the new mobile number and the same password.'
}
