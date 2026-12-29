// The owner's whole business can be paused or limited from the admin screen. No database here, so it can be
// tested on its own. The platform admin is never stopped by any of this.
export const SYSTEM = { ON: 'ON', READ_ONLY: 'READ_ONLY', OFF: 'OFF' }
export const SYSTEM_VALUES = Object.values(SYSTEM)

// Each switch, and the paths it closes. When a switch is off, only writes on those paths are refused.
export const FEATURES = {
  newBookings: { label: 'New bookings', paths: [/^\/api\/(bookings|reservations)(\/|$)/] },
  onlinePayments: { label: 'Online payments', paths: [/^\/api\/gateway(\/|$)/] },
}
export const FEATURE_KEYS = Object.keys(FEATURES)

export const defaultControl = () => ({ system: SYSTEM.ON, features: Object.fromEntries(FEATURE_KEYS.map((k) => [k, true])) })

// Everything the admin set, with any missing switch treated as on.
export const fullControl = (saved) => ({
  system: SYSTEM_VALUES.includes(saved?.system) ? saved.system : SYSTEM.ON,
  features: Object.fromEntries(FEATURE_KEYS.map((k) => [k, saved?.features?.[k] !== false])),
})

const READ = ['GET', 'HEAD', 'OPTIONS']
// Open to everyone even when the system is paused, so people can still sign in and see why.
const ALWAYS_OPEN = /^\/api\/(auth\/(login|logout|refresh|me)|platform\/status|health)(\/|$)/
const clean = (path) => String(path).split('?')[0].replace(/\/+$/, '') || '/'

// What the system does with one request. null lets it through; otherwise a status and a message to send back.
export const gate = ({ control, method, path, role }) => {
  if (role === 'PLATFORM_ADMIN') return null
  const url = clean(path)
  if (ALWAYS_OPEN.test(url)) return null
  const c = fullControl(control)
  if (c.system === SYSTEM.OFF) return { status: 503, message: 'This service is paused. Please contact the administrator.' }
  const write = !READ.includes(method)
  if (!write) return null
  if (c.system === SYSTEM.READ_ONLY) return { status: 503, message: 'The system is read-only right now, so nothing can be changed.' }
  for (const key of FEATURE_KEYS) {
    if (c.features[key] === false && FEATURES[key].paths.some((p) => p.test(url))) {
      return { status: 403, message: `${FEATURES[key].label} are switched off right now.` }
    }
  }
  return null
}

// For the outside booking page and other guest paths that do not sign in.
export const bookingsClosed = (control) => {
  const c = fullControl(control)
  return c.system === SYSTEM.OFF || c.features.newBookings === false
}
