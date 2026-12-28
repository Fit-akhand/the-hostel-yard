// The maintenance admin may look and change nothing, and never sees ID photos or bank account numbers.
const ALLOWED_WRITES = ['/api/auth/logout', '/api/auth/refresh']

// Files that show people or their payments, ID look-ups, and the one page view that saves something.
const HIDDEN = [
  /\/file$/, /\/proof$/, /\/bill$/, /\/photo$/, /\/profile-picture$/, /^\/api\/id-check\//, /^\/api\/guest-passes\/gate\//,
]

export const maintenanceBlock = (method, path) => {
  const url = String(path).split('?')[0].replace(/\/+$/, '')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    return ALLOWED_WRITES.includes(url) ? null : 'Maintenance access is look-only. Nothing can be changed.'
  }
  return HIDDEN.some((pattern) => pattern.test(url)) ? 'This is hidden from maintenance access.' : null
}

const lastFour = (value) => (value ? `••••${String(value).slice(-4)}` : value)

// Hides bank account numbers, ID numbers and signature or photo data in anything sent back.
export const maskForMaintenance = (value, key = '') => {
  if (Array.isArray(value)) return value.map((item) => maskForMaintenance(item, key))
  if (value && typeof value === 'object') {
    const plain = typeof value.toJSON === 'function' ? value.toJSON() : value
    if (plain !== value) return maskForMaintenance(plain, key)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskForMaintenance(v, k)]))
  }
  if (/accountNumber|bankAccount/i.test(key)) return lastFour(value)
  if (/^(idLast4|idNumber)$/.test(key)) return value ? '••••' : value
  if (typeof value === 'string' && value.startsWith('data:image/')) return null
  return value
}
