import SignedDocument from '../models/SignedDocument.js'
import Tenant from '../models/Tenant.js'
import { addDays, todayInIndia } from '../utils/passRules.js'
import { renewalTerms, termDifferences } from '../utils/renewalRules.js'
import { createError, isOwner } from './access.js'
import { linkRenewal } from './extensionService.js'
import { createAgreement, previewAgreement, suggestedTerms } from './signingService.js'

// "How many months?" is the only question: everything else comes from the old agreement and how things are now.
const build = async (user, tenantId, months) => {
  if (!isOwner(user) && user.role !== 'PROPERTY_MANAGER') throw createError('Only the owner or a manager can renew an agreement.', 403)
  const tenant = await Tenant.findOne({ _id: tenantId, organization: user.organization }).populate('property', 'name address city state pincode')
  if (!tenant) throw createError('Resident not found.', 404)
  if (tenant.status === 'LEFT') throw createError('This resident has moved out.', 400)
  if (tenant.status === 'NOTICE_PERIOD') throw createError('This resident has given move-out notice. Withdraw it before renewing.', 409)
  const previous = await SignedDocument.findOne({ tenant: tenant._id, kind: 'AGREEMENT', status: 'COMPLETED' }).sort({ completedAt: -1 }).lean()
  if (!previous?.data?.terms || !tenant.agreementEndDate) throw createError('There is no signed agreement to renew. Make the agreement from the usual screen.', 400)

  const old = previous.data.terms
  const startDate = addDays(todayInIndia(tenant.agreementEndDate), 1)
  const terms = renewalTerms({ old, current: await suggestedTerms(tenant), months, startDate })
  return { terms, differences: termDifferences(old, terms), previousEnd: todayInIndia(tenant.agreementEndDate) }
}

export const previewRenewal = async ({ user, tenantId, months }) => {
  const { terms, differences, previousEnd } = await build(user, tenantId, months)
  return { ...(await previewAgreement({ user, tenantId, terms })), differences, previousEnd }
}

export const createRenewal = async ({ user, tenantId, months }) => {
  const { terms } = await build(user, tenantId, months)
  const document = await createAgreement({ user, tenantId, terms })
  await linkRenewal({ tenantId, documentId: document._id, user })
  return { documentId: document._id }
}
