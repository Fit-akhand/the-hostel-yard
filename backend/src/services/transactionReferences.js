// One transaction number pays for one thing. Besides rent payments (checked where they are saved), it may
// already be used by money taken in advance, an online reservation or a booking receipt.
import AdvanceRent from '../models/AdvanceRent.js'
import Booking from '../models/Booking.js'
import Reservation from '../models/Reservation.js'

export const referenceUsedElsewhere = async (organization, reference) => {
  const value = String(reference || '').trim()
  if (!value) return false
  const forms = [...new Set([value, value.toUpperCase()])]
  const found = await Promise.all([
    AdvanceRent.exists({ organization, reference: { $in: forms }, status: 'ACTIVE' }),
    Reservation.exists({ organization, utr: { $in: forms } }),
    Booking.exists({ organization, 'receipts.reference': { $in: forms } }),
  ])
  return found.some(Boolean)
}
