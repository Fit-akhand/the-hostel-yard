import PlatformControl from '../models/PlatformControl.js'
import Property from '../models/Property.js'
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import { createError } from './access.js'
import { FEATURE_KEYS, SYSTEM_VALUES, fullControl } from '../utils/platformRules.js'

// The system checks control on every signed-in request, so keep a short-lived copy to avoid a database read each time.
const CACHE_MS = Number(process.env.PLATFORM_CACHE_MS ?? 10000)
const cache = new Map()
const bust = (orgId) => cache.delete(String(orgId))

// What the gate needs: { system, features }, with any missing switch treated as on.
export const controlFor = async (orgId) => {
  const key = String(orgId)
  const held = cache.get(key)
  if (held && held.at > Date.now() - CACHE_MS) return held.value
  const doc = await PlatformControl.findOne({ organization: orgId }).lean()
  const value = fullControl(doc)
  cache.set(key, { value, at: Date.now() })
  return value
}

const onlyAdmin = (user) => {
  if (user.role !== 'PLATFORM_ADMIN') throw createError('Not available.', 403)
}

const docFor = async (orgId) => (await PlatformControl.findOne({ organization: orgId })) || new PlatformControl({ organization: orgId })

const view = (doc) => ({ ...fullControl(doc), reason: doc.reason || null, updatedByName: doc.updatedByName || null, updatedAt: doc.updatedAt || null })

// The admin's one screen: a few counts and the control itself.
export const adminOverview = async (user) => {
  onlyAdmin(user)
  const org = user.organization
  const [properties, residents, managers, accountants, doc] = await Promise.all([
    Property.countDocuments({ organization: org }),
    Tenant.countDocuments({ organization: org, status: 'ACTIVE' }),
    User.countDocuments({ organization: org, role: 'PROPERTY_MANAGER', status: 'ACTIVE' }),
    User.countDocuments({ organization: org, role: 'ACCOUNTANT', status: 'ACTIVE' }),
    docFor(org),
  ])
  const history = (doc.history || []).slice(-30).reverse()
  return { counts: { properties, residents, managers, accountants }, control: view(doc), history }
}

const remember = (doc, user, what, note) => {
  doc.updatedByName = user.name
  doc.reason = note || null
  doc.history = [...(doc.history || []), { what, byName: user.name, note: note || null, at: new Date() }].slice(-200)
}

export const setSystem = async ({ user, system, note }) => {
  onlyAdmin(user)
  if (!SYSTEM_VALUES.includes(system)) throw createError('Unknown system state.', 400)
  const doc = await docFor(user.organization)
  const was = fullControl(doc).system
  doc.system = system
  remember(doc, user, system === 'ON' ? 'Started the system' : system === 'OFF' ? 'Paused the system' : 'Made the system read-only', note)
  await doc.save()
  bust(user.organization)
  return { was, control: view(doc) }
}

export const setFeature = async ({ user, key, on, note }) => {
  onlyAdmin(user)
  if (!FEATURE_KEYS.includes(key)) throw createError('Unknown switch.', 400)
  const doc = await docFor(user.organization)
  doc.features = { ...(doc.features || {}), [key]: Boolean(on) }
  doc.markModified('features')
  remember(doc, user, `${on ? 'Switched on' : 'Switched off'} ${key}`, note)
  await doc.save()
  bust(user.organization)
  return { control: view(doc) }
}
