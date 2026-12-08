// One transaction number pays for one thing. Besides rent payments (checked where they are saved), it may
// already be used by money taken in advance, an online reservation or a booking receipt.
import AdvanceRent from '../models/AdvanceRent.js'
import Booking from '../models/Booking.js'
import Reservation from '../models/Reservation.js'

// `tenantId`: money from the same resident may share one number (one UPI payment that pays rent and security).
export const referenceUsedElsewhere = async (organization, reference, tenantId = null) => {
  const value = String(reference || '').trim()
  if (!value) return false
  const forms = [...new Set([value, value.toUpperCase()])]
  const found = await Promise.all([
    AdvanceRent.exists({ organization, reference: { $in: forms }, status: 'ACTIVE', ...(tenantId ? { tenant: { $ne: tenantId } } : {}) }),
    Reservation.exists({ organization, utr: { $in: forms } }),
    Booking.exists({ organization, 'receipts.reference': { $in: forms } }),
  ])
  return found.some(Boolean)
}
