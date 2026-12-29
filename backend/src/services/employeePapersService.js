// The photo and the documents of an employee. Private files, like residents' ID papers: they are kept without a
// public link and are sent only after the person asking is checked.
import Employee from '../models/Employee.js'
import { recordChange } from './changeLogService.js'
import { deleteKycFile, saveKycFile } from './kycStorage.js'
import { assertAccess, assertSee, canKeepPapers, fail } from './employeeAccess.js'

export const DOCUMENTS = { AADHAAR_FRONT: 'Aadhaar card, front', AADHAAR_BACK: 'Aadhaar card, back', PAN: 'PAN card', POLICE: 'Police verification', OTHER: 'Other document' }
const MOST = 15

const load = async (user, employeeId, { write = true } = {}) => {
  const employee = await Employee.findOne({ _id: employeeId, organization: user.organization }).select('+photo +documents')
  if (!employee) throw fail('Employee not found.', 404)
  if (write) await assertAccess(user, employee.property, { write })
  else await assertSee(user, employee)
  if (!employee.documents) employee.documents = [] // someone with no papers yet
  return employee
}
const store = async (user, employee, file) => ({
  ...(await saveKycFile({ organization: employee.organization, tenantId: `employee-${employee._id}`, buffer: file.buffer, mimeType: file.mimetype })),
  mimeType: file.mimetype, uploadedBy: user._id, uploadedAt: new Date(),
})
const plain = (file) => file?.toObject?.() || file
const note = (user, employee, action) => recordChange({ user, area: 'SALARY', property: employee.property, action }).catch(() => {})

export const papersOf = (employee) => (employee.documents || []).map((d) => ({ _id: d._id, kind: d.kind, name: d.kind === 'OTHER' && d.label ? d.label : DOCUMENTS[d.kind], uploadedAt: d.file?.uploadedAt || null }))

export const setPhoto = async ({ user, employeeId, file }) => {
  if (!file) throw fail('Choose a photo.')
  if (!file.mimetype.startsWith('image/')) throw fail('The photo has to be a picture, not a PDF.')
  const employee = await load(user, employeeId)
  const old = plain(employee.photo)
  employee.photo = await store(user, employee, file)
  employee.hasPhoto = true
  await employee.save()
  if (old) await deleteKycFile(old)
  return { hasPhoto: true }
}

export const removePhoto = async ({ user, employeeId }) => {
  const employee = await load(user, employeeId)
  const old = plain(employee.photo)
  employee.photo = undefined
  employee.hasPhoto = false
  await employee.save()
  if (old) await deleteKycFile(old)
  return { hasPhoto: false }
}

// Anyone who may see the team may see the face. Documents are only for those who keep them.
export const getPhoto = async ({ user, employeeId }) => {
  const employee = await load(user, employeeId, { write: false })
  if (!employee.photo) throw fail('No photo is saved.', 404)
  return employee.photo
}

export const addDocument = async ({ user, employeeId, file, kind, label }) => {
  if (!file) throw fail('Choose the photo or PDF of the document.')
  const employee = await load(user, employeeId)
  // One of each kind: a new Aadhaar photo takes the place of the old one.
  const old = kind === 'OTHER' ? null : employee.documents.find((d) => d.kind === kind)
  if (!old && employee.documents.length >= MOST) throw fail(`Only ${MOST} documents can be kept for one person.`, 409)
  const before = plain(old?.file)
  const saved = await store(user, employee, file)
  if (old) old.file = saved
  else employee.documents.push({ kind, label: kind === 'OTHER' ? label || null : null, file: saved })
  await employee.save()
  if (before) await deleteKycFile(before)
  await note(user, employee, `${before ? 'Changed' : 'Added'} ${kind === 'OTHER' && label ? label : DOCUMENTS[kind]} of ${employee.name}.`)
  return { documents: papersOf(employee) }
}

export const getDocument = async ({ user, employeeId, documentId }) => {
  const employee = await load(user, employeeId)
  const found = employee.documents.id(documentId)
  if (!found) throw fail('Document not found.', 404)
  return found.file
}

export const removeDocument = async ({ user, employeeId, documentId }) => {
  const employee = await load(user, employeeId)
  const found = employee.documents.id(documentId)
  if (!found) throw fail('Document not found.', 404)
  const file = plain(found.file)
  const name = papersOf({ documents: [found] })[0].name
  found.deleteOne()
  await employee.save()
  await deleteKycFile(file)
  await note(user, employee, `Removed ${name} of ${employee.name}.`)
  return { documents: papersOf(employee) }
}

export const listPapers = async ({ user, employee }) => {
  if (!(await canKeepPapers(user, employee.property?._id || employee.property))) return null
  return papersOf(await Employee.findById(employee._id).select('+documents').lean())
}
