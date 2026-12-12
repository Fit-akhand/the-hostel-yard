import ChangeLog from '../models/ChangeLog.js'
import { createError } from './access.js'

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
