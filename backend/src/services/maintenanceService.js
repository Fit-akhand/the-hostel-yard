import ChangeLog from '../models/ChangeLog.js'
import User from '../models/User.js'
import { createError, isOwner } from './access.js'
import { listChanges, recordChange } from './changeLogService.js'
import { maintenanceBlock, maskForMaintenance } from '../utils/maintenanceRules.js'

const VIEWABLE = ['PROPERTY_MANAGER', 'STAFF', 'TENANT']
const SAME_VIEW_MS = 10 * 60 * 1000

// A copy of a user that can be read like the real one and can never be saved.
const lookOnly = (user, extra) => {
  const copy = User.hydrate(user.toObject())
  Object.assign(copy, extra)
  copy.set('role', extra.role || user.role, { strict: false })
  copy.save = async () => { throw createError('Maintenance access is look-only.', 403) }
  return copy
}

// What the owner sees: which pages were opened, as whom, and anything refused. Repeats within ten minutes are
// written once.
const note = async (admin, action, details) => {
  const repeat = await ChangeLog.exists({ by: admin._id, area: 'MAINTENANCE', action, createdAt: { $gte: new Date(Date.now() - SAME_VIEW_MS) } })
  if (!repeat) await recordChange({ user: admin, area: 'MAINTENANCE', action, details })
}

// Called after sign-in is checked. Answers the request itself when it is not allowed.
export const asMaintenance = async (req, res, admin) => {
  const path = req.originalUrl.split('?')[0]
  const refused = maintenanceBlock(req.method, path)
  if (refused) {
    await note(admin, `Refused: ${req.method} ${path}`)
    res.status(403).json({ success: false, message: refused })
    return null
  }

  let seen = admin
  const wanted = String(req.get('x-view-as') || '')
  if (/^[a-f\d]{24}$/i.test(wanted)) {
    seen = await User.findOne({ _id: wanted, organization: admin.organization, role: { $in: VIEWABLE } })
    if (!seen) {
      res.status(403).json({ success: false, message: 'That account cannot be viewed.' })
      return null
    }
  }
  if (path !== '/api/auth/me' && req.method === 'GET') {
    await note(admin, `Viewed ${path.replace(/[a-f\d]{24}/gi, '…')}${seen === admin ? '' : ` as ${seen.name}`}`)
  }

  const send = res.json.bind(res)
  res.json = (body) => send(maskForMaintenance(JSON.parse(JSON.stringify(body))))

  const view = lookOnly(seen, { role: seen === admin ? 'BUSINESS_OWNER' : seen.role })
  view.isMaintenance = true
  view.viewingAs = seen === admin ? null : { id: String(seen._id), name: seen.name }
  view.maintenanceName = admin.name
  return view
}

// ── Looking up who to view as (for the maintenance admin) ──
export const viewableAccounts = async (user) => {
  if (!user.isMaintenance) throw createError('Not available.', 403)
  const users = await User.find({ organization: user.organization, role: { $in: VIEWABLE }, status: 'ACTIVE' }).select('name role').sort({ role: 1, name: 1 }).limit(500).lean()
  return { accounts: users.map((u) => ({ id: u._id, name: u.name, role: u.role })) }
}

// ── The owner's side ─────────────────────────────────
const requireOwner = (user) => {
  if (!isOwner(user) || user.isMaintenance) throw createError('Only the owner can manage maintenance access.', 403)
}

export const maintenanceOverview = async (user) => {
  if (!isOwner(user)) throw createError('Only the owner can see this.', 403)
  const [accounts, activity] = await Promise.all([
    User.find({ organization: user.organization, role: 'MAINTENANCE' }).select('name email status lastLoginAt').lean(),
    listChanges({ organization: user.organization, area: 'MAINTENANCE', limit: 200 }),
  ])
  return { accounts, activity }
}

export const setMaintenanceAccess = async ({ user, id, active }) => {
  requireOwner(user)
  const account = await User.findOne({ _id: id, organization: user.organization, role: 'MAINTENANCE' })
  if (!account) throw createError('Maintenance account not found.', 404)
  account.status = active ? 'ACTIVE' : 'DEACTIVATED'
  // Ends sign-ins that are already open.
  account.tokenVersion = (account.tokenVersion || 0) + 1
  await account.save()
  await recordChange({ user, area: 'MAINTENANCE', action: `${active ? 'Switched on' : 'Switched off'} maintenance access for ${account.name}` })
  return maintenanceOverview(user)
}
