import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { declineExtension, getTenantExtension, listExtensionRequests } from '../services/extensionService.js'
import { createRenewal, previewRenewal } from '../services/renewalService.js'
import { listEndingAgreements } from '../services/agreementEndingService.js'

const router = express.Router()
router.use(protect)

router.get('/ending', validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => listEndingAgreements({ user: req.user, ...req.validatedQuery })))

// Requests to stay longer, and renewing with one question: how many months?
const months = z.coerce.number().int('Use whole months.').min(1, 'At least one month.').max(60)
const tenantId = validateParams(idParam('tenantId'))

router.get('/requests', validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => listExtensionRequests({ user: req.user, ...req.validatedQuery })))
router.get('/requests/tenant/:tenantId', tenantId, handle((req) => getTenantExtension({ user: req.user, tenantId: req.params.tenantId })))
router.post('/requests/:id/decline', validateParams(idParam()), validate(z.object({ reason: z.string().trim().min(3, 'Say why. The resident will see it.').max(300) }).strict()), handle(
  (req) => declineExtension({ user: req.user, id: req.params.id, reason: req.body.reason }), { message: 'Answer sent.' }
))
router.post('/renewal/:tenantId/preview', tenantId, validate(z.object({ months }).strict()), handle((req) => previewRenewal({ user: req.user, tenantId: req.params.tenantId, months: req.body.months })))
router.post('/renewal/:tenantId', tenantId, validate(z.object({ months }).strict()), handle(
  (req) => createRenewal({ user: req.user, tenantId: req.params.tenantId, months: req.body.months }), { status: 201, message: 'Renewal ready for signing.' }
))

export default router
