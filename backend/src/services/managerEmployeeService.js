// A manager is paid like everyone else, so each one also stands in Employees: one record per person, linked by
// `user`, at the first property they were given. It is shown at every property they manage, but the salary is
// kept, made and paid at that one property, so it is never counted twice.
import Employee from '../models/Employee.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { todayInIndia } from '../utils/passRules.js'

export const listManagerAsEmployee = async ({ manager, propertyId, since = new Date() }) => {
  const mine = { organization: manager.organization, user: manager._id }
  try {
    await Employee.updateOne(mine, { $setOnInsert: {
      ...mine, property: propertyId, name: manager.name, phone: manager.phone || null, designation: 'Manager',
      payType: 'MONTHLY', salary: null, joinDate: todayInIndia(since), status: 'ACTIVE',
    } }, { upsert: true, setDefaultsOnInsert: true })
  } catch (error) {
    if (error.code !== 11000) throw error // added by another request at the same moment
  }
}

// Employees of these properties, together with the managers who look after them.
export const inProperties = async (ids) => ({ $or: [
  { property: { $in: ids } },
  { user: { $in: await PropertyManagerAssignment.find({ property: { $in: ids }, status: 'ACTIVE' }).distinct('manager') } },
] })

export const propertiesOfManager = (userId) => PropertyManagerAssignment.find({ manager: userId, status: 'ACTIVE' }).distinct('property')
