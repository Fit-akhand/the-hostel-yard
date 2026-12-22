import Deposit from '../models/Deposit.js'
import RoomChecklist from '../models/RoomChecklist.js'
import Tenant from '../models/Tenant.js'
import { PERMISSIONS } from '../constants/permissions.js'
import { checkPropertyAccess, createError, notifyStaff, notifyTenantInApp, tenantForUser } from './access.js'
import { recordChange } from './changeLogService.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'

// The things in the room, noted with a photo when a resident moves in and checked again when they leave. What is
// taken from the security for damage is entered here and carried to the settlement screen.

export const DEFAULT_ITEMS = ['Bed', 'Mattress', 'Almirah', 'Fan', 'Light', 'Table', 'Chair', 'Room key']

const loadTenant = async (user, tenantId, write = false) => {
  if (user.role === 'TENANT') {
    const mine = await tenantForUser(user)
    if (write || String(mine._id) !== String(tenantId)) throw createError('Resident not found.', 404)
    return mine
  }
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization })
  if (!tenant) throw createError('Resident not found.', 404)
  await checkPropertyAccess({ user, propertyId: tenant.property, permission: write ? PERMISSIONS.EDIT_TENANTS : PERMISSIONS.VIEW_TENANTS })
  return tenant
}

const sideView = (side) => ({ condition: side?.condition || null, note: side?.note || '', cut: side?.cut || 0, hasPhoto: Boolean(side?.photo) })
const view = (list, tenant) => {
  const seesMoveIn = tenant.viewer !== 'TENANT' || list?.moveInDone?.at
  const seesMoveOut = tenant.viewer !== 'TENANT' || list?.moveOutDone?.at
  return {
    tenant: { _id: tenant._id, name: tenant.name, status: tenant.status },
    defaults: DEFAULT_ITEMS,
    checklist: list && seesMoveIn ? {
      _id: list._id,
      items: list.items.map((i) => ({ _id: i._id, name: i.name, count: i.count, moveIn: sideView(i.moveIn), moveOut: seesMoveOut ? sideView(i.moveOut) : sideView() })),
      moveInDone: { at: list.moveInDone.at, byName: list.moveInDone.byName },
      moveOutDone: { at: list.moveOutDone.at, byName: list.moveOutDone.byName },
      agreedAt: list.agreedAt, residentNote: list.residentNote,
      cuts: seesMoveOut ? list.items.reduce((sum, i) => sum + (i.moveOut?.cut || 0), 0) : 0,
    } : null,
  }
}
const answer = async (user, tenant) =>
  view(await RoomChecklist.findOne({ tenant: tenant._id }), { _id: tenant._id, name: tenant.name, status: tenant.status, viewer: user.role })

export const getChecklist = async ({ user, tenantId }) => answer(user, await loadTenant(user, tenantId))
export const getMyChecklist = async (user) => answer(user, await tenantForUser(user))

const save = (list) => list.save().catch((error) => {
  if (error?.name === 'VersionError' || error?.code === 11000) throw createError('Someone else has just changed this list. Open it again.', 409)
  throw error
})

const mayChangeMoveIn = (list) => {
  if (list?.agreedAt) throw createError('The resident has agreed to this list, so it can no longer be changed.', 409)
  if (list?.moveOutDone?.at) throw createError('The move-out list is finished, so this list can no longer be changed.', 409)
}
const mayChangeMoveOut = async (list, tenant) => {
  if (!list?.moveInDone?.at) throw createError('Finish the move-in list first.', 409)
  if (tenant.status === 'ACTIVE') throw createError('Start the notice period (or move the resident out) first.', 409)
  if (await Deposit.exists({ tenant: tenant._id, status: 'SETTLED' })) throw createError('The security is already settled, so this list can no longer be changed.', 409)
}
const doneNow = (user) => ({ at: new Date(), by: user._id, byName: user.name || '' })
const tooEarly = (items, stage) => {
  const missing = items.filter((i) => !i[stage].condition).map((i) => i.name)
  if (missing.length) throw createError(`Choose the condition of: ${missing.join(', ')}.`, 400)
}

export const saveMoveIn = async ({ user, tenantId, items, finish }) => {
  const tenant = await loadTenant(user, tenantId, true)
  const list = (await RoomChecklist.findOne({ tenant: tenant._id })) ||
    new RoomChecklist({ organization: tenant.organization, property: tenant.property, tenant: tenant._id })
  mayChangeMoveIn(list)
  const before = new Map(list.items.map((i) => [String(i._id), i.toObject()]))
  if (items.some((i) => i._id && !before.has(i._id))) throw createError('Someone else has just changed this list. Open it again.', 409)
  const kept = new Set(items.map((i) => i._id).filter(Boolean))
  if (kept.size !== items.filter((i) => i._id).length) throw createError('The same item is in the list twice.', 400)

  list.items = items.map(({ _id, name, count, condition, note }) => {
    const old = before.get(_id)
    return { ...(old || {}), name, count, moveIn: { ...(old?.moveIn || {}), condition, note } }
  })
  // Once it was shown to the resident, every later change is shown to them again.
  const finished = finish || Boolean(list.moveInDone.at)
  if (finished) {
    if (!items.length) throw createError('Add at least one item.', 400)
    tooEarly(list.items, 'moveIn')
    list.moveInDone = doneNow(user)
    list.residentNote = ''
  }
  await save(list)
  await Promise.all([...before].filter(([id]) => !kept.has(id)).flatMap(([, i]) => [i.moveIn?.photo, i.moveOut?.photo]).filter(Boolean).map((p) => deleteKycFile(p)))
  if (finished) {
    await notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Check your room list', message: 'See the things in your room and their condition under My stay, and say if something is wrong.', data: { checklist: true } })
    await recordChange({ user, area: 'TENANT', property: tenant.property, action: `Finished the move-in list of ${tenant.name} (${list.items.length} items).` }).catch(() => {})
  }
  return answer(user, tenant)
}

export const saveMoveOut = async ({ user, tenantId, items, finish }) => {
  const tenant = await loadTenant(user, tenantId, true)
  const list = await RoomChecklist.findOne({ tenant: tenant._id })
  await mayChangeMoveOut(list, tenant)
  for (const { _id, condition, note, cut } of items) {
    const item = list.items.id(_id)
    if (!item) throw createError('Someone else has just changed this list. Open it again.', 409)
    item.moveOut.set({ condition, note, cut })
  }
  const finished = finish || Boolean(list.moveOutDone.at)
  if (finished) {
    tooEarly(list.items, 'moveOut')
    list.moveOutDone = doneNow(user)
  }
  await save(list)
  if (finished) {
    const cuts = list.items.reduce((sum, i) => sum + i.moveOut.cut, 0)
    await notifyTenantInApp({ tenant, type: 'GENERAL', title: 'Your room was checked', message: cuts ? `₹${cuts.toLocaleString('en-IN')} is to be taken from your security. See the reasons under My stay.` : 'Nothing is to be taken from your security for the room.', data: { checklist: true } })
    await recordChange({ user, area: 'TENANT', property: tenant.property, action: `Finished the move-out list of ${tenant.name}: ₹${cuts} to take from the security.` }).catch(() => {})
  }
  return answer(user, tenant)
}

export const addChecklistPhoto = async ({ user, tenantId, itemId, stage, file }) => {
  if (!file?.mimetype.startsWith('image/')) throw createError('Add a photo (JPG, PNG or WEBP).', 400)
  const tenant = await loadTenant(user, tenantId, true)
  const list = await RoomChecklist.findOne({ tenant: tenant._id })
  if (stage === 'moveIn') mayChangeMoveIn(list)
  else await mayChangeMoveOut(list, tenant)
  const item = list?.items.id(itemId)
  if (!item) throw createError('Save the list first, then add the photo.', 404)
  const previous = item[stage].photo?.toObject()
  const photo = { ...(await saveKycFile({ organization: tenant.organization, tenantId: tenant._id, buffer: file.buffer, mimeType: file.mimetype })), mimeType: file.mimetype, uploadedBy: user._id, uploadedAt: new Date() }
  item[stage].photo = photo
  // The resident has to look at the changed list, so an answer to the earlier one no longer counts.
  if (stage === 'moveIn' && list.moveInDone.at) list.moveInDone = doneNow(user)
  try {
    await save(list)
  } catch (error) {
    await deleteKycFile(photo)
    throw error
  }
  if (previous) await deleteKycFile(previous)
  return answer(user, tenant)
}

export const getChecklistPhoto = async ({ user, tenantId, itemId, stage }) => {
  const tenant = await loadTenant(user, tenantId)
  const list = await RoomChecklist.findOne({ tenant: tenant._id })
  const shown = user.role !== 'TENANT' || list?.[`${stage}Done`]?.at
  const photo = shown && list?.items.id(itemId)?.[stage]?.photo
  if (!photo) throw createError('Photo not found.', 404)
  return photo
}

// The resident agrees to the move-in list they were shown, or says what is wrong with it.
export const answerMyChecklist = async ({ user, agree, note, shownAt }) => {
  const tenant = await tenantForUser(user)
  const saved = await RoomChecklist.findOneAndUpdate(
    { tenant: tenant._id, 'moveInDone.at': new Date(shownAt), agreedAt: null, 'moveOutDone.at': null },
    { $set: agree ? { agreedAt: new Date(), residentNote: '' } : { residentNote: note }, $inc: { __v: 1 } }
  )
  if (!saved) throw createError('This list has just been changed. Open it again.', 409)
  await notifyStaff({
    organization: tenant.organization, property: tenant.property?._id || tenant.property, type: 'GENERAL', external: false,
    title: agree ? 'Room list agreed' : 'Room list: something is wrong', message: agree ? `${tenant.name} agreed to the move-in list.` : `${tenant.name}: ${note}`,
    data: { tenantId: tenant._id },
  })
  return answer(user, tenant)
}
