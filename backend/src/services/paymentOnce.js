// A payment form sends the same Idempotency-Key every time it tries again, for example when the network dropped
// before the answer came. The second try then gets the payment that was already saved, never another one.
import Payment from '../models/Payment.js'
import { createError } from './access.js'

export const readIdempotencyKey = (req) => {
  const key = req.get('Idempotency-Key')
  if (!key) return null
  if (!/^[\w-]{8,80}$/.test(key)) throw createError('The Idempotency-Key is not valid.', 400)
  return key
}

const isRepeat = (error) => error?.code === 11000 && Boolean(error.keyPattern?.idempotencyKey)

// `find` looks for what an earlier try saved, `same` tells whether it is really the same request.
export const saveOnce = async ({ key, find, same, save }) => {
  if (!key) return save()
  const earlier = async () => {
    const found = await find()
    if (found && !same(found)) throw createError('A different payment was already saved from this form. Reload the page and check it.', 409)
    return found
  }
  const before = await earlier()
  if (before) return before
  try {
    return await save()
  } catch (error) {
    // Two tries at the same moment: the other one was saved first. It may also be why this one was refused.
    if (isRepeat(error) || error.statusCode === 409 || error.statusCode === 400) {
      const now = await earlier()
      if (now) return now
    }
    throw error
  }
}

export const savePaymentOnce = ({ user, key, paymentData, save }) => saveOnce({
  key,
  find: () => Payment.findOne({ organization: user.organization, idempotencyKey: key }),
  same: (p) => p.status !== 'REJECTED' && String(p.recordedBy) === String(user._id) && String(p.rentDue) === String(paymentData.rentDueId) && p.amount === paymentData.amount,
  save,
})
