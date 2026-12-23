import mongoose from 'mongoose'

import Allocation from '../models/Allocation.js'
import Tenant from '../models/Tenant.js'
import Bed from '../models/Bed.js'
import Room from '../models/Room.js'
import Property from '../models/Property.js'
import StaffAssignment from '../models/StaffAssignment.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'

import { PERMISSIONS } from '../constants/permissions.js'
import { openBookingForBed } from './bookingHolds.js'
import RentPlan from '../models/RentPlan.js'
import { todayInIndia } from '../utils/passRules.js'
import { recordChange } from './changeLogService.js'

const getError = (
  message,
  statusCode
) => {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

const checkPropertyAccess = async ({
  user,
  propertyId,
  permission,
}) => {
  if (!user.organization) {
    throw getError(
      'User is not associated with an organization.',
      400
    )
  }

  const property =
    await Property.findOne({
      _id: propertyId,
      organization: user.organization,
      status: 'ACTIVE',
    })

  if (!property) {
    throw getError(
      'Property not found.',
      404
    )
  }

  if (user.role === 'BUSINESS_OWNER') {
    return property
  }

  if (user.role === 'PROPERTY_MANAGER') {
    const assignment =
      await PropertyManagerAssignment.findOne({
        manager: user._id,
        property: propertyId,
        status: 'ACTIVE',
      })

    if (!assignment) {
      throw getError(
        'You are not assigned to this property.',
        403
      )
    }

    if (
      permission &&
      !assignment.permissions.includes(permission)
    ) {
      throw getError(
        'You do not have permission to perform this action.',
        403
      )
    }

    return property
  }

    if (user.role === 'STAFF') {
    const assignment =
      await StaffAssignment.findOne({
        staff: user._id,
        property: propertyId,
        status: 'ACTIVE',
      })

    if (!assignment) {
      throw getError(
        'You are not assigned to this property.',
        403
      )
    }

    if (
      permission &&
      !assignment.permissions.includes(permission)
    ) {
      throw getError(
        'You do not have permission to perform this action.',
        403
      )
    }

    return property
  }

  throw getError(
    'You are not authorized to access this property.',
    403
  )
}

const createAllocationRecord = async ({
  organizationId,
  tenantId,
  bedId,
  startDate,
  notes = null,
  session = null,
  tenantStatuses = ['ACTIVE'],
}) => {
  const tenant =
    await Tenant.findOne({
      _id: tenantId,
      organization: organizationId,
    }).session(session)

  if (!tenant) {
    throw getError(
      'Tenant not found.',
      404
    )
  }

  if (!tenantStatuses.includes(tenant.status)) {
    throw getError(
      'Only an active tenant can be allocated a bed.',
      400
    )
  }

  const bed = await Bed.findOne({
    _id: bedId,
    organization: organizationId,
    deletedAt: null,
  }).session(session)

  if (!bed) {
    throw getError(
      'Bed not found.',
      404
    )
  }

  const room = await Room.findOne({
    _id: bed.room,
    organization: organizationId,
  }).session(session)

  if (!room) {
    throw getError(
      'Room not found.',
      404
    )
  }

  if (room.status !== 'ACTIVE') {
    throw getError(
      'Cannot allocate a bed in an inactive room.',
      400
    )
  }

  if (bed.status !== 'AVAILABLE') {
    throw getError(
      `Bed is not available. Current status: ${bed.status}.`,
      bed.status === 'OCCUPIED' ? 409 : 400
    )
  }

  const existingTenantAllocation =
    await Allocation.findOne({
      organization: organizationId,
      tenant: tenant._id,
      status: 'ACTIVE',
    }).session(session)

  if (existingTenantAllocation) {
    throw getError(
      'Tenant already has an active bed allocation.',
      409
    )
  }

  const existingBedAllocation =
    await Allocation.findOne({
      organization: organizationId,
      bed: bed._id,
      status: 'ACTIVE',
    }).session(session)

  if (existingBedAllocation) {
    throw getError(
      'This bed is already allocated.',
      409
    )
  }

  const hold = await openBookingForBed(bed._id).session(session)
  if (hold && String(hold.tenant) !== String(tenant._id)) {
    throw getError(
      `This bed is booked for ${hold.guest?.name || 'another person'}. Move them in from the Bookings section, or cancel that booking first.`,
      409
    )
  }

  if (
    tenant.moveInDate &&
    new Date(startDate) <
      new Date(tenant.moveInDate)
  ) {
    throw getError(
      'Allocation start date cannot be before the tenant move-in date.',
      400
    )
  }

  // Taken only if it is still free, so of two people pressing at once only one gets it.
  const taken = await Bed.findOneAndUpdate(
    { _id: bed._id, status: 'AVAILABLE' },
    { $set: { status: 'OCCUPIED' } },
    { session }
  )

  if (!taken) {
    throw getError(
      'That bed has just been taken. Pick another one.',
      409
    )
  }

  const allocation =
    await Allocation.create(
      [
        {
          organization: organizationId,
          property: bed.property,
          tenant: tenant._id,
          room: room._id,
          bed: bed._id,
          startDate,
          notes,
          status: 'ACTIVE',
        },
      ],
      { session }
    )

  return allocation[0]
}

// Everything in `work` is saved together or not at all. MongoDB runs it again if someone else changed the same bed.
const inTransaction = async (work) => {
  const session = await mongoose.startSession()

  try {
    return await session.withTransaction(() => work(session))
  } finally {
    await session.endSession()
  }
}

export const createAllocation = async ({
  user,
  allocationData,
}) => {
  const {
    tenantId,
    bedId,
    startDate,
    notes,
  } = allocationData

  const bed =
    await Bed.findOne({
      _id: bedId,
      organization: user.organization,
    })

  if (!bed) {
    throw getError(
      'Bed not found.',
      404
    )
  }

  await checkPropertyAccess({
    user,
    propertyId: bed.property,
    permission: PERMISSIONS.ADD_ALLOCATIONS,
  })

  // Moving a resident to another bed is fine. A first bed comes from the booking's move-in.
  if (
    user.role !== 'BUSINESS_OWNER' &&
    !(await Allocation.exists({ organization: user.organization, tenant: tenantId }))
  ) {
    throw getError(
      'A new resident gets their first bed from the Bookings section. Only the owner can allocate it directly.',
      403
    )
  }

  return inTransaction((session) => createAllocationRecord({
    organizationId: user.organization,
    tenantId,
    bedId,
    startDate,
    notes: notes || null,
    session,
  }))
}

export const getAllocations = async ({
  user,
  propertyId,
}) => {
  if (!user.organization) {
    throw getError(
      'User is not associated with an organization.',
      400
    )
  }

  let filter = {
    organization: user.organization,
    status: 'ACTIVE',
  }

if (user.role === 'BUSINESS_OWNER') {
  if (propertyId) {
    await checkPropertyAccess({
      user,
      propertyId,
    })

    filter.property = propertyId
  }
}

else if (user.role === 'PROPERTY_MANAGER') {
  const assignments =
    await PropertyManagerAssignment.find({
      manager: user._id,
      status: 'ACTIVE',
    }).select('property')

  const propertyIds =
    assignments.map(
      (assignment) => assignment.property
    )

  if (propertyId) {
    const hasAccess =
      propertyIds.some(
        (id) =>
          id.toString() === propertyId
      )

    if (!hasAccess) {
      throw getError(
        'You are not assigned to this property.',
        403
      )
    }

    filter.property = propertyId
  } else {
    filter.property = {
      $in: propertyIds,
    }
  }
}

else if (user.role === 'STAFF') {
  const assignments =
    await StaffAssignment.find({
      staff: user._id,
      status: 'ACTIVE',
    }).select('property permissions')

  const viewableProperties =
    assignments
      .filter((assignment) =>
        assignment.permissions.includes(
          PERMISSIONS.VIEW_ALLOCATIONS
        )
      )
      .map(
        (assignment) =>
          assignment.property
      )

  if (!viewableProperties.length) {
    throw getError(
      'You are not authorized to view allocations.',
      403
    )
  }

  if (propertyId) {
    await checkPropertyAccess({
      user,
      propertyId,
      permission: PERMISSIONS.VIEW_ALLOCATIONS,
    })

    filter.property = propertyId
  } else {
    filter.property = {
      $in: viewableProperties,
    }
  }
}

else {
  throw getError(
    'You are not authorized to view allocations.',
    403
  )
}

  return Allocation.find(filter)
    .populate(
      'tenant',
      'name phone email gender status'
    )
    .populate(
      'property',
      'name type city state'
    )
    .populate(
      'room',
      'roomNumber floor type capacity status'
    )
    .populate(
      'bed',
      'bedNumber status'
    )
    .sort({
      createdAt: -1,
    })
}

export const getAllocationById = async ({
  user,
  allocationId,
}) => {
  const allocation =
    await Allocation.findOne({
      _id: allocationId,
      organization: user.organization,
    })
      .populate(
        'tenant',
        'name phone email gender status'
      )
      .populate(
        'property',
        'name type city state'
      )
      .populate(
        'room',
        'roomNumber floor type capacity status'
      )
      .populate(
        'bed',
        'bedNumber status'
      )

  if (!allocation) {
    throw getError(
      'Allocation not found.',
      404
    )
  }

  await checkPropertyAccess({
    user,
    propertyId: allocation.property._id,
    permission: PERMISSIONS.VIEW_ALLOCATIONS,
  })

  return allocation
}

export const endAllocation = async ({
  user,
  allocationId,
  endDate,
}) => {
  const allocation =
    await Allocation.findOne({
      _id: allocationId,
      organization: user.organization,
    })

  if (!allocation) {
    throw getError(
      'Allocation not found.',
      404
    )
  }

  await checkPropertyAccess({
    user,
    propertyId: allocation.property,
    permission: PERMISSIONS.REMOVE_ALLOCATIONS,
  })

  if (allocation.status === 'ENDED') {
    throw getError(
      'Allocation has already ended.',
      400
    )
  }

  if (
    new Date(endDate) <
    new Date(allocation.startDate)
  ) {
    throw getError(
      'End date cannot be before allocation start date.',
      400
    )
  }

  const bed =
    await Bed.findOne({
      _id: allocation.bed,
      organization: user.organization,
    })

  if (!bed) {
    throw getError(
      'Allocated bed not found.',
      404
    )
  }

  return inTransaction(async (session) => {
    const ended = await Allocation.findOneAndUpdate(
      { _id: allocation._id, status: 'ACTIVE' },
      { $set: { status: 'ENDED', endDate } },
      { session, returnDocument: 'after' }
    )

    // Ended by someone else a moment ago: the bed may already have a new person, so it is left alone.
    if (!ended) {
      throw getError('Allocation has already ended.', 409)
    }

    await Bed.updateOne({ _id: bed._id }, { $set: { status: 'AVAILABLE' } }, { session })

    return ended
  })
}

// Moves a resident to another free bed in the same property. Only the bed changes: the monthly rent, deposit,
// bills, payments and papers stay with the resident. The old bed's history is kept.
export const shiftAllocation = async ({
  user,
  tenantId,
  bedId,
  date,
}) => {
  const current = await Allocation.findOne({
    organization: user.organization,
    tenant: tenantId,
    status: 'ACTIVE',
  })

  if (!current) {
    throw getError('This resident has no bed to shift from. Give them a bed first.', 409)
  }

  for (const permission of [PERMISSIONS.ADD_ALLOCATIONS, PERMISSIONS.REMOVE_ALLOCATIONS]) {
    await checkPropertyAccess({ user, propertyId: current.property, permission })
  }

  const day = todayInIndia(new Date(date))

  if (day < todayInIndia(new Date(current.startDate))) {
    throw getError('The shifting date cannot be before they got the present bed.', 400)
  }

  if (day > todayInIndia()) {
    throw getError('The shifting date cannot be in the future.', 400)
  }

  const bed = await Bed.findOne({ _id: bedId, organization: user.organization, deletedAt: null })

  if (!bed) {
    throw getError('Bed not found.', 404)
  }

  if (String(bed._id) === String(current.bed)) {
    throw getError('They are already on this bed.', 400)
  }

  if (String(bed.property) !== String(current.property)) {
    throw getError('Choose a bed in the same property.', 400)
  }

  const session = await mongoose.startSession()

  try {
    let created = null

    await session.withTransaction(async () => {
      const old = await Allocation.findOneAndUpdate(
        { _id: current._id, status: 'ACTIVE' },
        { $set: { status: 'ENDED', endDate: date } },
        { session, returnDocument: 'after' }
      )

      if (!old) {
        throw getError('This resident was just moved. Reload and try again.', 409)
      }

      await Bed.updateOne({ _id: old.bed }, { $set: { status: 'AVAILABLE' } }, { session })

      created = await createAllocationRecord({
        organizationId: user.organization,
        tenantId,
        bedId,
        startDate: date,
        session,
        // Someone serving notice still lives here, so they may change beds.
        tenantStatuses: ['ACTIVE', 'NOTICE_PERIOD'],
      })

      // Later months are billed against the new bed. Earlier bills keep their history.
      await RentPlan.updateMany(
        { organization: user.organization, tenant: tenantId, status: 'ACTIVE' },
        { $set: { allocation: created._id } },
        { session }
      )
    })

    const shifted = await getAllocationById({ user, allocationId: created._id })
    await recordChange({ user, area: 'TENANT', property: created.property, action: `Moved a resident to another bed on ${date}.` }).catch(() => {})
    return shifted
  } finally {
    await session.endSession()
  }
}
