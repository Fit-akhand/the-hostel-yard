// Who still has security to give, so that every "pending" screen counts the same people and the same amounts.
import Allocation from '../models/Allocation.js'
import Deposit from '../models/Deposit.js'
import RentDue from '../models/RentDue.js'
import '../models/Bed.js'
import '../models/Property.js'
import '../models/Room.js'
import '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { securityToCome } from '../utils/securityRules.js'
import { accessiblePropertyIds } from './access.js'

const id = (value) => String(value?._id || value)

// Only where this user may see both the dues and the residents. Residents who left owe none.
export const listSecurityToCome = async ({ user, propertyId = null, tenantIds = null }) => {
  if (user.role === 'TENANT') return []
  const [dues, people] = await Promise.all([
    accessiblePropertyIds(user, [PERMISSIONS.VIEW_DUES, PERMISSIONS.VIEW_PAYMENTS]),
    accessiblePropertyIds(user, PERMISSIONS.VIEW_TENANTS),
  ])
  const seen = new Set(people.map(id))
  const ids = dues.filter((p) => seen.has(id(p)) && (!propertyId || id(p) === String(propertyId)))
  if (!ids.length) return []

  const deposits = (await Deposit.find({
    organization: user.organization, property: { $in: ids }, status: 'HELD', $expr: { $gt: ['$agreedAmount', '$amount'] },
    ...(tenantIds ? { tenant: { $in: tenantIds } } : {}),
  }).select('property tenant amount agreedAmount status').populate('tenant', 'name phone status profilePictureAt').populate('property', 'name').lean())
    .filter((d) => d.tenant && d.tenant.status !== 'LEFT')
  if (!deposits.length) return []

  const stays = await Allocation.find({ organization: user.organization, tenant: { $in: deposits.map((d) => d.tenant._id) }, status: 'ACTIVE' })
    .select('tenant room bed').populate('room', 'roomNumber').populate('bed', 'bedNumber').lean()
  const place = new Map(stays.filter((a) => a.room && a.bed).map((a) => [id(a.tenant), `Room ${a.room.roomNumber} · Bed ${a.bed.bedNumber}`]))
  return deposits.map((d) => ({
    tenantId: d.tenant._id,
    name: d.tenant.name,
    phone: d.tenant.phone,
    profilePictureAt: d.tenant.profilePictureAt || null,
    propertyId: d.property?._id || null,
    property: d.property?.name || null,
    place: place.get(id(d.tenant)) || null,
    security: securityToCome(d),
  })).sort((a, b) => b.security - a.security)
}

// A resident can have several bills, so their security goes with one only: the newest unpaid, else the newest.
export const securityByBill = async ({ user, tenantIds }) => {
  const owed = await listSecurityToCome({ user, tenantIds })
  if (!owed.length) return new Map()
  const bills = await RentDue.find({ organization: user.organization, tenant: { $in: owed.map((o) => o.tenantId) }, status: { $ne: 'CANCELLED' } })
    .select('tenant amount paidAmount').sort({ billingMonth: -1, _id: -1 }).lean()
  return new Map(owed.flatMap((o) => {
    const mine = bills.filter((b) => id(b.tenant) === id(o.tenantId))
    const bill = mine.find((b) => b.amount > b.paidAmount) || mine[0]
    return bill ? [[id(bill), o.security]] : []
  }))
}
