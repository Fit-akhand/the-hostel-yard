import Bed from '../models/Bed.js'
import Room from '../models/Room.js'
import { placeKey, readRow } from '../utils/importRules.js'
import { addExistingResidentSchema } from '../validators/allocationValidator.js'
import { checkPropertyAccess, createError } from './access.js'
import { addExistingResident, checkExistingResident } from './existingResidentService.js'

// Many residents at once from an Excel sheet. Each row goes through the same checks as adding one by hand; rows
// with a mistake are left out and the others are saved.

const prepare = async ({ user, propertyId, rows }) => {
  if (user.role !== 'BUSINESS_OWNER') throw createError('Only the owner can add residents from Excel.', 403)
  await checkPropertyAccess({ user, propertyId })
  const [rooms, beds] = await Promise.all([
    Room.find({ property: propertyId, organization: user.organization, deletedAt: null }).select('roomNumber').lean(),
    Bed.find({ property: propertyId, organization: user.organization, deletedAt: null }).select('room bedNumber').lean(),
  ])
  const roomByKey = new Map(rooms.map((r) => [placeKey(r.roomNumber, 'room'), r]))
  const bedByKey = new Map(beds.map((b) => [`${b.room}/${placeKey(b.bedNumber, 'bed')}`, b]))

  return rows.map((row) => {
    const { data, problems } = readRow(row)
    const room = roomByKey.get(placeKey(row.room, 'room'))
    const bed = room && bedByKey.get(`${room._id}/${placeKey(row.bed, 'bed')}`)
    if (!String(row.room ?? '').trim()) problems.unshift('Room is empty.')
    else if (!room) problems.unshift(`Room “${row.room}” is not in this property.`)
    else if (!String(row.bed ?? '').trim()) problems.unshift('Bed is empty.')
    else if (!bed) problems.unshift(`Room ${room.roomNumber} has no bed “${row.bed}”.`)
    let body = null
    if (!problems.length) {
      const parsed = addExistingResidentSchema.safeParse({ ...data, bedId: String(bed._id) })
      if (parsed.success) body = parsed.data
      else problems.push(...parsed.error.issues.map((i) => i.message))
    }
    return { line: row.line, name: data.name, room: room?.roomNumber || String(row.room ?? ''), bed: bed?.bedNumber || String(row.bed ?? ''), phone: data.phone, bedId: bed && String(bed._id), body, problems }
  })
}

const shown = ({ line, name, room, bed, problems }, more = {}) => ({ line, name, room, bed, problems, ok: !problems.length, ...more })
// A mistake in the row is told as it is; anything else is not the owner's to fix.
const reason = (error) => {
  if (error.statusCode && error.statusCode < 500) return error.message
  console.error('[import] row failed:', error.message)
  return 'This row could not be saved. Try it again.'
}

export const checkImport = async ({ user, propertyId, rows }) => {
  const list = await prepare({ user, propertyId, rows })
  // The same person or bed twice in the sheet.
  for (const [key, what] of [['phone', 'mobile number'], ['bedId', 'bed']]) {
    const first = new Map()
    for (const row of list) {
      if (!row[key]) continue
      if (first.has(row[key])) row.problems.push(`Row ${first.get(row[key])} has the same ${what}.`)
      else first.set(row[key], row.line)
    }
  }
  const out = []
  for (let i = 0; i < list.length; i += 10) {
    out.push(...await Promise.all(list.slice(i, i + 10).map(async (row) => {
      if (row.problems.length) return shown(row)
      try {
        const { months } = await checkExistingResident({ user, data: row.body })
        return shown(row, { months: months.length, due: months.length * row.body.monthlyRent, security: row.body.security?.amount || 0 })
      } catch (error) {
        row.problems.push(reason(error))
        return shown(row)
      }
    })))
  }
  return { rows: out }
}

export const saveImport = async ({ user, propertyId, rows }) => {
  const out = []
  for (const row of await prepare({ user, propertyId, rows })) {
    if (!row.problems.length) {
      try {
        const { tenantId } = await addExistingResident({ user, data: row.body })
        out.push(shown(row, { tenantId }))
        continue
      } catch (error) {
        row.problems.push(reason(error))
      }
    }
    out.push(shown(row))
  }
  return { rows: out }
}
