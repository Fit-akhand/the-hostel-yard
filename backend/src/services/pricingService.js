import Allocation from '../models/Allocation.js'
import Property from '../models/Property.js'
import RentPlan from '../models/RentPlan.js'
import Room from '../models/Room.js'
import Tenant from '../models/Tenant.js'
import '../models/Bed.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { cleanFacilities, effectivePrice } from '../utils/priceRules.js'
import { checkPropertyAccess, createError, isOwner } from './access.js'
import { listChanges, recordChange } from './changeLogService.js'

// Monthly price, deposit and facilities. Only the owner changes them. A resident's rent changes only when the
// owner picks that resident and confirms.

const requireOwner = (user) => {
  if (!isOwner(user)) throw createError('Only the owner can change prices.', 403)
}

const findProperty = async (user, propertyId) => {
  const property = await Property.findOne({ _id: propertyId, organization: user.organization })
  if (!property) throw createError('Property not found.', 404)
  return property
}

const ownValues = (doc) => ({
  monthlyRent: doc.pricing?.monthlyRent ?? null,
  deposit: doc.pricing?.deposit ?? null,
  facilities: [...(doc.facilities || [])],
})

export const getPricing = async ({ user, propertyId }) => {
  if (!isOwner(user)) {
    await checkPropertyAccess({ user, propertyId, permission: [PERMISSIONS.VIEW_ROOMS, PERMISSIONS.VIEW_BOOKINGS, PERMISSIONS.MANAGE_BOOKINGS] })
  }
  const property = await findProperty(user, propertyId)
  const rooms = await Room.find({ property: property._id, status: 'ACTIVE', deletedAt: null }).select('roomNumber floor type pricing facilities').sort({ floor: 1, roomNumber: 1 }).lean()
  return {
    property: { _id: property._id, name: property.name, ...ownValues(property) },
    rooms: rooms.map((room) => ({ _id: room._id, roomNumber: room.roomNumber, floor: room.floor, type: room.type, own: ownValues(room), price: effectivePrice(property, room) })),
  }
}

// Applies the given values and records the old and new ones.
const change = async ({ user, doc, data, property, room, action }) => {
  const before = ownValues(doc)
  if (data.monthlyRent !== undefined) doc.set('pricing.monthlyRent', data.monthlyRent || null)
  if (data.deposit !== undefined) doc.set('pricing.deposit', data.deposit)
  if (data.facilities !== undefined) doc.facilities = cleanFacilities(data.facilities)
  const after = ownValues(doc)
  const fields = Object.keys(after).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
  if (!fields.length) return false
  await doc.save()
  const pick = (values) => Object.fromEntries(fields.map((key) => [key, values[key]]))
  await recordChange({ user, area: 'PRICE', action, property, room, fields, details: { before: pick(before), after: pick(after) } })
  return true
}

export const setPropertyPricing = async ({ user, propertyId, data }) => {
  requireOwner(user)
  const property = await findProperty(user, propertyId)
  await change({ user, doc: property, data, property: property._id, action: 'Changed the property price' })
  return getPricing({ user, propertyId })
}

export const setRoomPricing = async ({ user, roomId, data }) => {
  requireOwner(user)
  const room = await Room.findOne({ _id: roomId, organization: user.organization, deletedAt: null })
  if (!room) throw createError('Room not found.', 404)
  await change({ user, doc: room, data, property: room.property, room: room._id, action: `Changed the price of room ${room.roomNumber}` })
  return getPricing({ user, propertyId: room.property })
}

// Everyone living in the property now, with what they pay and what their room costs today.
export const residentPrices = async ({ user, propertyId }) => {
  requireOwner(user)
  const property = await findProperty(user, propertyId)
  const tenants = await Tenant.find({ organization: user.organization, property: property._id, status: { $ne: 'LEFT' } }).select('name').lean()
  const ids = tenants.map((t) => t._id)
  const [plans, stays] = await Promise.all([
    RentPlan.find({ tenant: { $in: ids }, status: 'ACTIVE' }).select('tenant monthlyRent').lean(),
    Allocation.find({ tenant: { $in: ids }, status: 'ACTIVE' }).select('tenant room bed').populate('room', 'roomNumber pricing').populate('bed', 'bedNumber').lean(),
  ])
  const planOf = new Map(plans.map((p) => [String(p.tenant), p]))
  const stayOf = new Map(stays.map((s) => [String(s.tenant), s]))
  const residents = tenants.flatMap((tenant) => {
    const plan = planOf.get(String(tenant._id))
    const stay = stayOf.get(String(tenant._id))
    if (!plan || !stay?.room) return []
    const price = effectivePrice(property, stay.room).monthlyRent
    return [{ tenantId: tenant._id, name: tenant.name, roomNumber: stay.room.roomNumber, bedNumber: stay.bed?.bedNumber || null, currentRent: plan.monthlyRent, price, differs: Boolean(price) && price !== plan.monthlyRent }]
  })
  return { residents: residents.sort((a, b) => Number(b.differs) - Number(a.differs) || String(a.roomNumber).localeCompare(String(b.roomNumber), undefined, { numeric: true })) }
}

// `choices` holds the residents the owner ticked, each with the new rent they saw. If the price has changed
// since, nothing is updated.
export const applyToResidents = async ({ user, propertyId, choices }) => {
  const { residents } = await residentPrices({ user, propertyId })
  const current = new Map(residents.map((r) => [String(r.tenantId), r]))
  const picked = choices.map((choice) => {
    const resident = current.get(String(choice.tenantId))
    if (!resident || !resident.price) throw createError('One of the chosen residents has no price to apply. Reload and try again.', 409)
    if (resident.price !== choice.rent) throw createError('The price changed while you were looking. Reload and check the new amounts.', 409)
    return resident
  })
  let updated = 0
  for (const resident of picked.filter((r) => r.differs)) {
    await RentPlan.updateOne({ tenant: resident.tenantId, status: 'ACTIVE' }, { $set: { monthlyRent: resident.price } })
    await recordChange({
      user, area: 'PRICE', action: `Changed the rent of ${resident.name}`, property: propertyId, fields: ['residentRent'],
      details: { tenant: String(resident.tenantId), before: { residentRent: resident.currentRent }, after: { residentRent: resident.price } },
    })
    updated += 1
  }
  return { updated }
}

export const priceHistory = async ({ user, propertyId }) => {
  requireOwner(user)
  await findProperty(user, propertyId)
  return { changes: await listChanges({ organization: user.organization, area: 'PRICE', property: propertyId }) }
}
