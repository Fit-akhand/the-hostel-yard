import PaymentSettings from '../models/PaymentSettings.js'
import Payment from '../models/Payment.js'
import Reservation from '../models/Reservation.js'
import '../models/Bed.js'
import '../models/Room.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { canBook } from '../utils/bookingRules.js'
import { addDays, readLink, signLink, todayInIndia } from '../utils/passRules.js'
import { reservationOffer, MAX_RESERVATION_DAYS } from '../utils/reservationRules.js'
import { accessiblePropertyIds, checkPropertyAccess, createError, isDemoOrganization, isOwner, notifyStaff } from './access.js'
import { bedStatesFor, createBooking, localPhone } from './bookingService.js'
import { saveKycFile } from './kycStorage.js'
import { findPublicListing } from './listingService.js'
import { controlFor } from './platformService.js'
import { bookingsClosed } from '../utils/platformRules.js'
import { effectivePrice } from '../utils/priceRules.js'
import Property from '../models/Property.js'
import Room from '../models/Room.js'
import { referenceUsedElsewhere } from './transactionReferences.js'

const LINK = 'reservation'
const USED = 'This transaction number has already been used. Check the number in your UPI app.'

// What the public page offers, or null while the owner has not finished setting it up.
export const offerFor = async (property, listing) => {
  const settings = await PaymentSettings.findOne({ property: property._id, isEnabled: true }).select('upiId accountName').lean()
  return reservationOffer(listing, settings)
}

const freeBedCount = async (propertyId, moveInDay, sharing) => {
  const rooms = await bedStatesFor(propertyId, moveInDay)
  return rooms
    .filter((room) => room.status === 'ACTIVE' && (!sharing || sharing === 'ANY' || room.type === sharing))
    .reduce((sum, room) => sum + room.beds.filter((bed) => canBook(bed.state)).length, 0)
}

export const createPublicReservation = async ({ orgSlug, propertySlug, data, file }) => {
  const { org, listing, property } = await findPublicListing(orgSlug, propertySlug)
  if (await isDemoOrganization(org._id)) throw createError('This is a sample page. Reservations are not taken here.', 403)
  if (bookingsClosed(await controlFor(org._id))) throw createError('Online reservation is closed right now. Please call us.', 403)
  const offer = await offerFor(property, listing)
  if (!offer) throw createError('Online reservation is not open for this property. Please call us.', 403)

  const phone = localPhone(data.phone)
  const today = todayInIndia()
  if (data.moveInDate < today || data.moveInDate > addDays(today, MAX_RESERVATION_DAYS)) {
    throw createError(`Choose a move-in date within the next ${MAX_RESERVATION_DAYS} days.`, 400)
  }
  if (data.amount !== offer.tokenAmount) throw createError('The token amount has changed. Reload the page and check it.', 409)
  if (!(await freeBedCount(property._id, data.moveInDate, data.sharing))) {
    throw createError('No bed is free for that date and room type. Please choose another or call us.', 409)
  }
  if (await Reservation.exists({ organization: org._id, phone, status: { $in: ['PENDING', 'APPROVING'] } })) {
    throw createError('We are already checking a reservation from this mobile number.', 409)
  }
  if ((await referenceUsedElsewhere(org._id, data.utr)) || (await Payment.exists({ organization: org._id, transactionReference: data.utr }))) {
    throw createError(USED, 409)
  }

  const reservation = new Reservation({
    organization: org._id, property: property._id, name: data.name, phone, email: data.email || null,
    gender: data.gender || null, sharing: data.sharing || null, moveInDate: new Date(data.moveInDate),
    amount: offer.tokenAmount, refundRules: offer.refundRules, utr: data.utr,
  })
  // The unique index decides if two people send the same number at the same moment.
  await reservation.save().catch((error) => {
    throw error?.code === 11000 ? createError(USED, 409) : error
  })
  if (file) {
    try {
      const saved = await saveKycFile({ organization: org._id, tenantId: 'reservations', buffer: file.buffer, mimeType: file.mimetype })
      reservation.proof = { ...saved, mimeType: file.mimetype }
      reservation.hasProof = true
      await reservation.save()
    } catch (error) {
      console.error('[reservation] the photo was not saved:', error.message)
    }
  }

  notifyStaff({
    organization: org._id, property: property._id, type: 'BOOKING_NEW', title: 'New online reservation',
    message: `${data.name} says they paid ₹${offer.tokenAmount} to reserve a bed. Check your bank, then approve it.`,
    data: { reservationId: reservation._id }, external: false,
  })
  return { token: signLink(LINK, String(reservation._id)), photoSaved: !file || reservation.hasProof }
}

const fromToken = async (token, fields = '') => {
  const id = readLink(LINK, token)
  const reservation = id ? await Reservation.findById(id).select(fields) : null
  if (!reservation) throw createError('This link is not valid.', 404)
  return reservation
}

const PUBLIC_STATUS = { PENDING: 'CHECKING', APPROVING: 'CHECKING', APPROVED: 'CONFIRMED', REJECTED: 'NOT_ACCEPTED' }

export const getPublicReservation = async (token) => {
  const found = await fromToken(token)
  const reservation = await found.populate([
    { path: 'property', select: 'name address city' },
    { path: 'booking', select: 'status room bed expectedMoveInDate', populate: [{ path: 'room', select: 'roomNumber' }, { path: 'bed', select: 'bedNumber' }] },
  ])
  const booking = reservation.booking
  return {
    status: PUBLIC_STATUS[reservation.status],
    name: reservation.name,
    property: { name: reservation.property?.name, address: reservation.property?.address, city: reservation.property?.city },
    moveInDate: booking?.expectedMoveInDate || reservation.moveInDate,
    amount: reservation.amount,
    utrEnding: reservation.utr.slice(-4),
    refundRules: reservation.refundRules,
    room: booking?.room?.roomNumber || null,
    bed: booking?.bed?.bedNumber || null,
    bookingCancelled: booking?.status === 'CANCELLED',
    reason: reservation.status === 'REJECTED' ? reservation.rejectReason : null,
    hasPhoto: reservation.hasProof,
    sentAt: reservation.createdAt,
  }
}

export const getPublicReservationPhoto = async (token) => {
  const reservation = await fromToken(token, '+proof')
  if (!reservation.proof) throw createError('No photo was attached.', 404)
  return reservation.proof
}

// ── The team ─────────────────────────────────────────
// Approving means the money has been checked in the bank and a bed is held, so it needs both permissions.
const NEEDS = [PERMISSIONS.MANAGE_BOOKINGS, PERMISSIONS.VERIFY_PAYMENTS]

const allowedProperties = async (user) => {
  if (!isOwner(user) && user.role !== 'PROPERTY_MANAGER') throw createError('Only the owner or a manager can handle online reservations.', 403)
  const [books, verifies] = await Promise.all(NEEDS.map((permission) => accessiblePropertyIds(user, permission)))
  const set = new Set(verifies.map(String))
  return books.filter((id) => set.has(String(id)))
}

const load = async (user, id, fields = '') => {
  const reservation = await Reservation.findOne({ _id: id, organization: user.organization }).select(fields)
  if (!reservation) throw createError('Reservation not found.', 404)
  if (!isOwner(user)) {
    if (user.role !== 'PROPERTY_MANAGER') throw createError('Only the owner or a manager can handle online reservations.', 403)
    for (const permission of NEEDS) await checkPropertyAccess({ user, propertyId: reservation.property, permission })
  }
  return reservation
}

export const listReservations = async ({ user, status = 'PENDING', propertyId }) => {
  const allowed = (await allowedProperties(user)).map(String)
  if (propertyId && !allowed.includes(String(propertyId))) throw createError('You are not allowed to see reservations of this property.', 403)
  const base = { organization: user.organization, property: propertyId || { $in: allowed } }
  const [rows, waiting] = await Promise.all([
    Reservation.find({ ...base, ...(status === 'ALL' ? {} : { status: status === 'PENDING' ? { $in: ['PENDING', 'APPROVING'] } : status }) })
      .populate('property', 'name').populate('booking', 'status').sort({ createdAt: -1 }).limit(200).lean(),
    Reservation.countDocuments({ ...base, status: { $in: ['PENDING', 'APPROVING'] } }),
  ])
  return { reservations: rows, waiting }
}

export const getReservationPhoto = async ({ user, id }) => {
  const reservation = await load(user, id, '+proof')
  if (!reservation.proof) throw createError('No photo was attached.', 404)
  return reservation.proof
}

export const approveReservation = async ({ user, id, data }) => {
  const found = await load(user, id)
  // Take it first, so two people cannot approve the same money.
  const reservation = await Reservation.findOneAndUpdate({ _id: found._id, status: 'PENDING' }, { $set: { status: 'APPROVING' } }, { returnDocument: 'after' })
  if (!reservation) throw createError('This reservation has already been decided.', 409)
  try {
    const moveInDate = data.moveInDate || todayInIndia(reservation.moveInDate)
    if (moveInDate > addDays(todayInIndia(), MAX_RESERVATION_DAYS)) throw createError(`The move-in date must be within ${MAX_RESERVATION_DAYS} days.`, 400)
    const [property, room] = await Promise.all([
      Property.findById(reservation.property).select('pricing facilities').lean(),
      Room.findById(data.roomId).select('pricing facilities').lean(),
    ])
    const price = effectivePrice(property, room)
    const booking = await createBooking({
      user,
      data: {
        propertyId: String(reservation.property), source: 'WEBSITE', name: reservation.name, phone: reservation.phone, email: reservation.email,
        gender: reservation.gender, sharing: reservation.sharing, expectedMoveInDate: new Date(moveInDate), roomId: data.roomId, bedId: data.bedId,
        monthlyRent: price.monthlyRent || 0, depositAmount: price.deposit || 0,
        receipt: { amount: reservation.amount, method: 'UPI', reference: reservation.utr },
        notes: 'Reserved online',
      },
    })
    await Reservation.updateOne({ _id: reservation._id }, { $set: { status: 'APPROVED', booking: booking._id, decidedBy: user._id, decidedByName: user.name, decidedAt: new Date() } })
    return { bookingId: booking._id }
  } catch (error) {
    await Reservation.updateOne({ _id: reservation._id, status: 'APPROVING' }, { $set: { status: 'PENDING' } })
    throw error
  }
}

export const rejectReservation = async ({ user, id, reason }) => {
  const found = await load(user, id)
  const saved = await Reservation.findOneAndUpdate(
    { _id: found._id, status: 'PENDING' },
    { $set: { status: 'REJECTED', rejectReason: reason, decidedBy: user._id, decidedByName: user.name, decidedAt: new Date() } },
    { returnDocument: 'after' }
  )
  if (!saved) throw createError('This reservation has already been decided.', 409)
  return { status: saved.status }
}
