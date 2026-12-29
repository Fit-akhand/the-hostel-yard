import Property from '../models/Property.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { propertiesOfManager } from './managerEmployeeService.js'

export const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })

export const isOwner = (user) => user.role === 'BUSINESS_OWNER'

// Owners can do everything in their organisation. A manager needs a permission on that property:
//   VIEW_STAFF     see employees and attendance (no salary figures)
//   MANAGE_STAFF   mark attendance, keep personal details, photo and documents (no salary figures)
//   MANAGE_PAYROLL add and edit employees, see and set salaries, give advances, make and pay salaries
export const assertAccess = async (user, propertyId, { write = false } = {}) => {
  if (!user.organization) throw fail('User is not associated with an organization.')

  const property = await Property.findOne({ _id: propertyId, organization: user.organization }).select('name')
  if (!property) throw fail('Property not found.', 404)
  if (isOwner(user)) return property

  if (user.role === 'PROPERTY_MANAGER') {
    const assignment = await PropertyManagerAssignment.findOne({ manager: user._id, property: propertyId, status: 'ACTIVE' })
    // Whoever runs salaries there can also see the team and mark attendance.
    const enough = write ? [PERMISSIONS.MANAGE_STAFF, PERMISSIONS.MANAGE_PAYROLL] : [PERMISSIONS.VIEW_STAFF, PERMISSIONS.MANAGE_PAYROLL]
    if (assignment?.permissions.some((p) => enough.includes(p))) return property
  }
  throw fail('You do not have permission to do this.', 403)
}

// A manager's own record is kept at one property, but anyone who sees the team of another property they look after may open it.
export const assertSee = async (user, employee) => {
  const home = employee.property?._id || employee.property
  try {
    return await assertAccess(user, home)
  } catch (error) {
    if (error.statusCode !== 403 || !employee.user) throw error
    for (const other of await propertiesOfManager(employee.user)) {
      const property = await assertAccess(user, other).catch(() => null)
      if (property) return property
    }
    throw error
  }
}

// Address, ID and documents are personal: only for those who may also change them.
export const canKeepPapers = (user, propertyId) => assertAccess(user, propertyId, { write: true }).then(() => true, (e) => { if (e.statusCode === 403) return false; throw e })
