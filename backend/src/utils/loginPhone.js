import { normalizePhone } from '../messaging/phone.js'

// A mobile number as it is stored and typed at sign-in: ten digits for India, "+<country code>…" otherwise.
// Null when it is not a real number.
export const storedPhone = (raw) => {
  const text = String(raw || '').trim()
  // "098765 43210" is the same number with a leading zero.
  const full = normalizePhone(text.replace(/^0(?=[6-9][\d\s-]{9,})/, ''))
  if (!full) return null
  return full.startsWith('+91') && full.length === 13 ? full.slice(3) : full
}

// The ways the same number may have been saved, for finding an account by what was typed.
export const phoneForms = (raw) => {
  const stored = storedPhone(raw)
  if (!stored) return []
  return stored.startsWith('+') ? [stored] : [stored, `+91${stored}`, `91${stored}`]
}
