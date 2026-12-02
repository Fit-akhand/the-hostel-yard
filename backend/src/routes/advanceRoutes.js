import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, idParam } from '../utils/http.js'
import { ADVANCE_METHODS } from '../models/AdvanceRent.js'
import { cancelAdvance, listMyAdvances, listTenantAdvances, recordAdvance, refundAdvance, updateAdvance } from '../services/advanceService.js'

const money = {
  amount: z.coerce.number().int('Use whole rupees.').positive('Enter the amount.').max(10000000),
  method: z.enum(ADVANCE_METHODS),
  reference: z.string().trim().max(60).optional(),
  note: z.string().trim().max(300).optional(),
}

const router = express.Router()
router.use(protect)
const tenant = validateParams(idParam('tenantId'))

router.get('/me', handle((req) => listMyAdvances(req.user)))
router.get('/tenant/:tenantId', tenant, handle((req) => listTenantAdvances({ user: req.user, tenantId: req.params.tenantId })))
router.post(
  '/tenant/:tenantId',
  tenant,
  validate(z.object({ ...money, receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date.'), forMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose the month.').optional().nullable() }).strict()),
  handle((req) => recordAdvance({ user: req.user, tenantId: req.params.tenantId, data: req.body }), { status: 201, message: 'Advance saved.' })
)
// Put a wrongly entered advance right: amount, date, how, number, note, or the month it is for.
router.patch(
  '/:id',
  validateParams(idParam()),
  validate(z.object({
    amount: money.amount.optional(),
    method: money.method.optional(),
    receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date.').optional(),
    reference: z.string().trim().max(60).optional().nullable(),
    note: money.note,
    forMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose the month.').optional().nullable(),
  }).strict()),
  handle((req) => updateAdvance({ user: req.user, id: req.params.id, data: req.body }), { message: 'Advance saved.' })
)
router.post('/:id/refund', validateParams(idParam()), validate(z.object(money).strict()), handle((req) => refundAdvance({ user: req.user, id: req.params.id, data: req.body }), { message: 'Money given back recorded.' }))
router.post('/:id/cancel', validateParams(idParam()), validate(z.object({ reason: z.string().trim().min(3, 'Say why.').max(300) }).strict()), handle((req) => cancelAdvance({ user: req.user, id: req.params.id, reason: req.body.reason }), { message: 'Entry cancelled.' }))

export default router
