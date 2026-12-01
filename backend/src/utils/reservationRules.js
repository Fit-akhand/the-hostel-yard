export const MAX_RESERVATION_DAYS = 60

// Online reservation stays off until the owner has switched it on, set a token amount, written the refund rules
// and saved a UPI ID for the property.
export const reservationOffer = (listing, paymentSettings) => {
  const setup = listing?.reservation
  const refundRules = String(setup?.refundRules || '').trim()
  if (!setup?.enabled || !(setup.tokenAmount > 0) || !refundRules || !paymentSettings?.upiId) return null
  return { tokenAmount: setup.tokenAmount, refundRules, upiId: paymentSettings.upiId, accountName: paymentSettings.accountName || null, maxDays: MAX_RESERVATION_DAYS }
}
