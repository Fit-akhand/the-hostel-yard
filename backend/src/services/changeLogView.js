import ChangeLog from '../models/ChangeLog.js'
import ErrorLog from '../models/ErrorLog.js'
import { createError, isOwner } from './access.js'

// Everything that was changed, newest first. For the owner only.
export const listAllChanges = async ({ user, area = null, propertyId = null, limit = 100 }) => {
  if (user.role !== 'BUSINESS_OWNER' && user.role !== 'LANDLORD') throw createError('Only the owner can see the change log.', 403)
  return {
    changes: await ChangeLog.find({ organization: user.organization, ...(area ? { area } : {}), ...(propertyId ? { property: propertyId } : {}) })
      .select('area property room action fields details byName createdAt')
      .populate('property', 'name').populate('room', 'roomNumber')
      .sort({ createdAt: -1 }).limit(Math.min(limit, 300)).lean(),
  }
}

// Failures on the server in the last 30 days, newest first.
export const listProblems = async (user) => {
  if (!isOwner(user)) throw createError('Only the owner can see this.', 403)
  return {
    problems: await ErrorLog.find({ organization: user.organization }).select('code role method path message createdAt').sort({ createdAt: -1 }).limit(100).lean(),
  }
}
