import Allocation from '../models/Allocation.js'
import Complaint from '../models/Complaint.js'
import PropertyManagerAssignment from '../models/PropertyManagerAssignment.js'
import StaffAssignment from '../models/StaffAssignment.js'
import Tenant from '../models/Tenant.js'
import User from '../models/User.js'
import '../models/Bed.js'
import '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { COMPLAINT_HOURS, dueByFor, OPEN_STATUSES, TEAM_STEPS, timing } from '../utils/complaintRules.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, notifyStaff, notifyTenantInApp } from './access.js'
import { notifyComplaintCreated, notifyComplaintStatus } from './eventMessaging.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'
import { createNotifications } from './notificationService.js'

const MAX_EVENTS = 200
const MAX_PHOTOS = 15
const TEAM = ['BUSINESS_OWNER', 'PROPERTY_MANAGER', 'STAFF']
const { VIEW_COMPLAINTS, MANAGE_COMPLAINTS } = PERMISSIONS

const isResident = (user) => user.role === 'TENANT'

const myTenant = async (user) => {
  const tenant = await Tenant.findOne({ user: user._id, organization: user.organization })
  if (!tenant) throw createError('Tenant account is not linked to a tenant.', 404)
  return tenant
}

// The complaint, if this person may see it (or, with MANAGE_COMPLAINTS, work on it). A resident has only their own.
const load = async (user, complaintId, permission = VIEW_COMPLAINTS) => {
  const complaint = await Complaint.findOne({ _id: complaintId, organization: user.organization })
  if (!complaint) throw createError('Complaint not found.', 404)
  if (isResident(user)) {
    if (String(complaint.tenant) !== String((await myTenant(user))._id)) throw createError('Complaint not found.', 404)
    return complaint
  }
  if (!TEAM.includes(user.role)) throw createError('You are not authorized to view complaints.', 403)
  if (user.role !== 'BUSINESS_OWNER') await checkPropertyAccess({ user, propertyId: complaint.property, permission })
  return complaint
}

const loadForTeam = async (user, complaintId) => {
  if (isResident(user)) throw createError('Only the team can do this.', 403)
  return load(user, complaintId, MANAGE_COMPLAINTS)
}

const eventBy = (user, kind, more = {}) => ({ kind, by: user._id, byName: user.name || '', fromResident: isResident(user), at: new Date(), ...more })

// Saves a change only if the complaint is still in the state it was read in, so two people cannot both change it.
const change = async (complaint, set, event, more = {}) => {
  const saved = await Complaint.findOneAndUpdate(
    { _id: complaint._id, status: complaint.status, [`events.${MAX_EVENTS}`]: { $exists: false }, ...more.where },
    { $set: set, $push: { events: event }, ...(more.inc ? { $inc: more.inc } : {}) },
    { returnDocument: 'after', runValidators: true }
  )
  if (!saved) throw createError('This complaint has just been changed. Open it again.', 409)
  return saved
}

const PEOPLE = [
  ['property', 'name city state'], ['tenant', 'name phone email status'], ['room', 'roomNumber floor'], ['bed', 'bedNumber status'],
  ['createdBy', 'name role'], ['assignedTo', 'name role'], ['resolvedBy', 'name role'],
]
const withPeople = (query) => PEOPLE.reduce((q, [path, fields]) => q.populate(path, fields), query)

// What the screens get: no storage details, and who said what.
const view = async (id) => {
  const complaint = await withPeople(Complaint.findById(id)).lean()
  const events = complaint.events?.length
    ? complaint.events
    : [{ _id: complaint._id, kind: 'RAISED', byName: complaint.createdBy?.name || '', fromResident: complaint.createdBy?.role === 'TENANT', at: complaint.createdAt }]
  return {
    ...complaint, ...timing(complaint), hoursAllowed: COMPLAINT_HOURS[complaint.priority],
    nextSteps: TEAM_STEPS[complaint.status] || [],
    events: events.map(({ photo, by: _by, ...event }) => ({ ...event, hasPhoto: Boolean(photo) })),
  }
}

export const createComplaint = async ({ user, data }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  if (!isResident(user) && !TEAM.includes(user.role)) throw createError('You are not authorized to create complaints.', 403)
  if (!isResident(user) && !data.tenantId) throw createError('Choose the resident.', 400)

  const tenant = isResident(user) ? await myTenant(user) : await Tenant.findOne({ _id: data.tenantId, organization: user.organization })
  if (!tenant) throw createError('Tenant not found.', 404)
  // The room and bed are the ones the resident lives in now.
  const stay = await Allocation.findOne({ organization: user.organization, tenant: tenant._id, status: 'ACTIVE' })
  if (!isResident(user)) await checkPropertyAccess({ user, propertyId: stay?.property || tenant.property, permission: MANAGE_COMPLAINTS })
  if (!stay) throw createError(isResident(user) ? 'You do not have an active allocation.' : 'This resident has no bed now.', 400)

  const priority = data.priority || 'MEDIUM'
  const complaint = await Complaint.create({
    organization: user.organization, property: stay.property, tenant: tenant._id, room: stay.room, bed: stay.bed,
    title: data.title, description: data.description, category: data.category, priority, status: 'OPEN',
    createdBy: user._id, dueBy: dueByFor(priority), events: [eventBy(user, 'RAISED')],
  })
  await notifyComplaintCreated(complaint)
  return view(complaint._id)
}

export const getComplaints = async ({ user, filters = {} }) => {
  if (!user.organization) throw createError('User is not associated with an organization.', 400)
  const filter = { organization: user.organization }
  for (const [from, to] of [['tenantId', 'tenant'], ['roomId', 'room'], ['bedId', 'bed'], ['status', 'status'], ['priority', 'priority'], ['category', 'category'], ['assignedTo', 'assignedTo'], ['propertyId', 'property']]) {
    if (filters[from]) filter[to] = String(filters[from])
  }
  if (isResident(user)) {
    // Always their own, whatever was asked for.
    filter.tenant = (await myTenant(user))._id
  } else if (!TEAM.includes(user.role)) {
    throw createError('You are not authorized to view complaints.', 403)
  } else if (user.role !== 'BUSINESS_OWNER') {
    const allowed = (await accessiblePropertyIds(user, VIEW_COMPLAINTS)).map(String)
    if (!allowed.length && user.role === 'STAFF') throw createError('You are not authorized to view complaints.', 403)
    if (filter.property && !allowed.includes(filter.property)) return []
    filter.property ||= { $in: allowed }
  }
  const complaints = await withPeople(Complaint.find(filter).select('-events')).sort({ createdAt: -1 }).lean()
  return complaints.map((c) => ({ ...c, ...timing(c) }))
}

export const getComplaintById = async ({ user, complaintId }) => view((await load(user, complaintId))._id)

export const updateComplaint = async ({ user, complaintId, data }) => {
  const complaint = await load(user, complaintId, MANAGE_COMPLAINTS)
  if (isResident(user) && complaint.status !== 'OPEN') throw createError('Only open complaints can be edited.', 400)
  for (const field of ['title', 'description', 'category', 'priority']) if (data[field] !== undefined) complaint[field] = data[field]
  if (complaint.isModified('priority') && OPEN_STATUSES.includes(complaint.status)) complaint.dueBy = dueByFor(complaint.priority, complaint.createdAt)
  await complaint.save()
  return view(complaint._id)
}

export const deleteComplaint = async ({ user, complaintId }) => {
  if (user.role === 'STAFF') throw createError('You are not authorized to delete complaints.', 403)
  const complaint = await load(user, complaintId, MANAGE_COMPLAINTS)
  if (isResident(user) && complaint.status !== 'OPEN') throw createError('Only open complaints can be deleted.', 400)
  await complaint.deleteOne()
  await Promise.all(complaint.events.filter((e) => e.photo).map((e) => deleteKycFile(e.photo)))
  return { message: 'Complaint deleted successfully.' }
}

// The people a complaint can be given to: the owner and the managers and staff of its property.
export const listAssignees = async ({ user, complaintId }) => {
  const complaint = await loadForTeam(user, complaintId)
  const [managers, staff] = await Promise.all([
    PropertyManagerAssignment.find({ property: complaint.property, status: 'ACTIVE' }).distinct('manager'),
    StaffAssignment.find({ property: complaint.property, status: 'ACTIVE' }).distinct('staff'),
  ])
  const users = await User.find({
    organization: user.organization, status: 'ACTIVE', $or: [{ role: 'BUSINESS_OWNER' }, { _id: { $in: [...managers, ...staff] } }],
  }).select('name role').sort({ name: 1 }).lean()
  return { assignees: users.map((u) => ({ _id: u._id, name: u.name, role: u.role })) }
}

export const assignComplaint = async ({ user, complaintId, assignedTo }) => {
  const complaint = await loadForTeam(user, complaintId)
  if (!OPEN_STATUSES.includes(complaint.status)) throw createError('This complaint is already finished.', 409)
  const { assignees } = await listAssignees({ user, complaintId })
  const person = assignees.find((a) => String(a._id) === String(assignedTo))
  if (!person) throw createError('Choose the owner, or someone who works at this property.', 403)

  const status = complaint.status === 'OPEN' ? 'ASSIGNED' : complaint.status
  await change(complaint, { assignedTo: person._id, status }, eventBy(user, 'ASSIGNED', { text: person.name, status }))
  if (String(person._id) !== String(user._id)) {
    await createNotifications({
      recipients: [person._id], organization: complaint.organization, property: complaint.property, type: 'COMPLAINT_ASSIGNED',
      title: 'Complaint given to you', message: complaint.title, data: { complaintId: complaint._id },
    }).catch((error) => console.error('[notify] complaint assigned failed:', error.message))
  }
  return view(complaint._id)
}

export const changeComplaintStatus = async ({ user, complaintId, status, resolutionNotes }) => {
  const complaint = await loadForTeam(user, complaintId)
  if (!TEAM_STEPS[complaint.status]?.includes(status)) throw createError(`Cannot change complaint status from ${complaint.status} to ${status}.`, 400)

  const set = { status }
  if (status === 'RESOLVED') Object.assign(set, { resolvedBy: user._id, resolvedAt: new Date(), resolutionNotes: resolutionNotes || null })
  if (complaint.status === 'RESOLVED' && status === 'IN_PROGRESS') Object.assign(set, { resolvedBy: null, resolvedAt: null, dueBy: dueByFor(complaint.priority) })
  const saved = await change(complaint, set, eventBy(user, 'STATUS', { status, text: resolutionNotes || '' }))
  await notifyComplaintStatus(saved)
  return view(saved._id)
}

// The resident says whether it is really fixed. If it is not, the work starts again with a fresh time limit.
export const answerComplaint = async ({ user, complaintId, fixed, text }) => {
  if (!isResident(user)) throw createError('Only the resident can answer this.', 403)
  const complaint = await load(user, complaintId)
  if (complaint.status !== 'RESOLVED') throw createError('You can answer once the team marks it as fixed.', 409)
  if (fixed) {
    await change(complaint, { status: 'CLOSED', confirmedAt: new Date() }, eventBy(user, 'CONFIRMED', { status: 'CLOSED', text }))
  } else {
    await change(
      complaint, { status: 'IN_PROGRESS', resolvedBy: null, resolvedAt: null, dueBy: dueByFor(complaint.priority) },
      eventBy(user, 'NOT_FIXED', { status: 'IN_PROGRESS', text }), { inc: { reopened: 1 } }
    )
    await tellOtherSide(user, complaint, 'Not fixed yet', text)
  }
  return view(complaint._id)
}

// A message is told in the app only: no WhatsApp or e-mail goes out for it.
const tellOtherSide = async (user, complaint, title, text) => {
  const message = `${complaint.title}: ${text || 'sent a photo'}`.slice(0, 300)
  const data = { complaintId: complaint._id }
  if (isResident(user)) {
    return notifyStaff({ organization: complaint.organization, property: complaint.property, type: 'COMPLAINT_CREATED', title, message, data, external: false })
  }
  return notifyTenantInApp({ tenant: await Tenant.findById(complaint.tenant), type: 'COMPLAINT_STATUS_CHANGED', title, message, data })
}

export const addComplaintMessage = async ({ user, complaintId, text = '', file = null }) => {
  const complaint = await load(user, complaintId, MANAGE_COMPLAINTS)
  if (['CLOSED', 'CANCELLED'].includes(complaint.status)) throw createError('This complaint is closed. Make a new one.', 409)
  if (complaint.events.length >= MAX_EVENTS) throw createError('This complaint has too many messages. Make a new one.', 409)
  let photo
  if (file) {
    if (!file.mimetype.startsWith('image/')) throw createError('Add a photo (JPG, PNG or WEBP).', 400)
    if (complaint.events.filter((e) => e.photo).length >= MAX_PHOTOS) throw createError(`A complaint can have ${MAX_PHOTOS} photos.`, 409)
    photo = { ...(await saveKycFile({ organization: complaint.organization, tenantId: complaint.tenant, buffer: file.buffer, mimeType: file.mimetype })), mimeType: file.mimetype, uploadedBy: user._id, uploadedAt: new Date() }
  }
  try {
    await change(complaint, {}, eventBy(user, 'MESSAGE', { text, ...(photo ? { photo } : {}) }))
  } catch (error) {
    if (photo) await deleteKycFile(photo)
    throw error
  }
  await tellOtherSide(user, complaint, isResident(user) ? 'Message about a complaint' : 'Message about your complaint', text)
  return view(complaint._id)
}

export const getComplaintPhoto = async ({ user, complaintId, eventId }) => {
  const photo = (await load(user, complaintId)).events.id(eventId)?.photo
  if (!photo) throw createError('Photo not found.', 404)
  return photo
}
