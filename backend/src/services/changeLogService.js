import ChangeLog from '../models/ChangeLog.js'

export const recordChange = ({ user, area, action, property = null, room = null, fields = [], details = null }) =>
  ChangeLog.create({ organization: user.organization, property, room, area, action, fields, details, by: user._id, byName: user.name || '' })

export const listChanges = ({ organization, area, property = null, limit = 50 }) =>
  ChangeLog.find({ organization, area, ...(property ? { property } : {}) })
    .select('property room action fields details byName createdAt')
    .populate('property', 'name')
    .populate('room', 'roomNumber')
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean()
