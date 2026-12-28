// The people who check the accounts: the owner adds them, chooses their properties and can switch them off.
import bcrypt from 'bcryptjs'
import Accountant from '../models/Accountant.js'
import Property from '../models/Property.js'
import User from '../models/User.js'
import { generateInvitationToken, hashInvitationToken } from '../utils/invitationToken.js'
import { phoneForms, storedPhone } from '../utils/loginPhone.js'
import { createError } from './access.js'
import { sendInvitationMessage } from './eventMessaging.js'

const LINK_DAYS = 3
const view = (a) => ({
  _id: a._id, name: a.name, phone: a.phone, email: a.email, status: a.status, joined: Boolean(a.user),
  properties: (a.properties || []).map((p) => ({ _id: p._id, name: p.name })),
  linkExpiresAt: a.linkExpiresAt, lastLoginAt: a.user?.lastLoginAt || null,
})

const find = async (owner, id) => {
  const person = await Accountant.findOne({ _id: id, organization: owner.organization })
  if (!person) throw createError('Accountant not found.', 404)
  return person
}
const shown = async (id) => view(await Accountant.findById(id).populate('properties', 'name').populate('user', 'lastLoginAt').lean())

const ownProperties = async (owner, propertyIds) => {
  const wanted = [...new Set(propertyIds.map(String))]
  const found = await Property.find({ _id: { $in: wanted }, organization: owner.organization, status: 'ACTIVE' }).select('name').lean()
  if (!wanted.length || found.length !== wanted.length) throw createError('Choose at least one of your properties.', 400)
  return found
}

const mustBeFree = async ({ phone, email }) => {
  if (await User.exists({ phone: { $in: phoneForms(phone) } })) throw createError('This mobile number already has a login. Use another number for the accountant.', 409)
  if (email && (await User.exists({ email }))) throw createError('This e-mail already has a login. Use another e-mail or leave it empty.', 409)
}

// A fresh link; any link sent before stops working.
const sendLink = async (owner, person) => {
  const { token, tokenHash } = generateInvitationToken()
  person.linkHash = tokenHash
  person.linkExpiresAt = new Date(Date.now() + LINK_DAYS * 24 * 60 * 60 * 1000)
  await person.save()
  const names = (await Property.find({ _id: { $in: person.properties } }).select('name').lean()).map((p) => p.name).join(', ')
  const invitationLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/accountant/activate/${token}`
  await sendInvitationMessage({ organization: owner.organization, propertyName: names, inviterName: owner.name, name: person.name, role: 'an accountant', link: invitationLink, phone: person.phone, email: person.email })
  return { accountant: await shown(person._id), invitationLink, propertyNames: names }
}

export const listAccountants = async (owner) =>
  (await Accountant.find({ organization: owner.organization }).sort({ name: 1 }).populate('properties', 'name').populate('user', 'lastLoginAt').lean()).map(view)

export const addAccountant = async ({ owner, name, phone: typed, email, propertyIds }) => {
  const phone = storedPhone(typed)
  if (!phone) throw createError('Enter a valid mobile number.', 400)
  await ownProperties(owner, propertyIds)
  await mustBeFree({ phone, email })
  if (await Accountant.exists({ organization: owner.organization, phone })) throw createError('This person is already in the list. Send them a new link from there.', 409)
  return sendLink(owner, new Accountant({ organization: owner.organization, name, phone, email: email || null, properties: propertyIds, addedBy: owner._id }))
}

// For someone who has not joined yet, or who forgot their password.
export const newLink = async ({ owner, id }) => {
  const person = await find(owner, id)
  if (person.status === 'SUSPENDED') throw createError('Switch the login on first.', 409)
  return sendLink(owner, person)
}

export const setProperties = async ({ owner, id, propertyIds }) => {
  const person = await find(owner, id)
  await ownProperties(owner, propertyIds)
  person.properties = propertyIds
  await person.save()
  return shown(id)
}

export const setActive = async ({ owner, id, active }) => {
  const person = await find(owner, id)
  if (!person.user) throw createError('They have not joined yet. Remove the invitation instead.', 409)
  person.status = active ? 'ACTIVE' : 'SUSPENDED'
  person.linkHash = null
  await person.save()
  // Signs them out everywhere at once.
  await User.updateOne({ _id: person.user, role: 'ACCOUNTANT' }, { $set: { status: person.status }, $inc: { tokenVersion: 1 } })
  return shown(id)
}

// Only an invitation nobody used can be removed; someone who worked here stays on record.
export const removeInvitation = async ({ owner, id }) => {
  const { deletedCount } = await Accountant.deleteOne({ _id: id, organization: owner.organization, user: null })
  if (!deletedCount) throw createError('This person has already joined. Switch the login off instead.', 409)
  return { removed: true }
}

// ── The person who opened the link ──
const working = (token) => ({ linkHash: hashInvitationToken(String(token)), linkExpiresAt: { $gt: new Date() }, status: { $ne: 'SUSPENDED' } })
const GONE = 'This link has expired or was already used. Ask the owner for a new one.'

export const readInvitation = async (token) => {
  const person = await Accountant.findOne(working(token)).populate('properties', 'name').lean()
  if (!person) throw createError(GONE, 404)
  return { name: person.name, properties: person.properties.map((p) => p.name) }
}

export const activate = async ({ token, password }) => {
  const person = await Accountant.findOne(working(token)).lean()
  if (!person) throw createError(GONE, 404)
  if (!person.user) await mustBeFree(person)
  const passwordHash = await bcrypt.hash(password, 12)
  // The link is used up before anything is saved, so it can never work twice.
  const claimed = await Accountant.findOneAndUpdate({ _id: person._id, ...working(token) }, { $set: { linkHash: null, linkExpiresAt: null } })
  if (!claimed) throw createError(GONE, 404)
  if (person.user) {
    await User.updateOne({ _id: person.user, role: 'ACCOUNTANT' }, { $set: { passwordHash, status: 'ACTIVE' }, $inc: { tokenVersion: 1 } })
    return { name: person.name }
  }
  const user = await User.create({ name: person.name, phone: person.phone, email: person.email, organization: person.organization, role: 'ACCOUNTANT', status: 'ACTIVE', passwordHash })
  await Accountant.updateOne({ _id: person._id }, { $set: { user: user._id, status: 'ACTIVE' } })
  return { name: person.name }
}
