import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { countsOf } from '../services/accountsService.js'
import * as cash from '../services/cashService.js'
import { addDays } from '../utils/passRules.js'
import { handle, idParam, objectId } from '../utils/http.js'

const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a day.').refine((d) => addDays(d, 0) === d, 'Choose a day.')
const money = z.number({ message: 'Enter the amount.' }).int('Enter whole rupees.').max(10000000)

const router = express.Router()
router.use(protect)
router.get('/', handle((req) => cash.listCash(req.user)))
router.post('/handovers', validate(z.object({ userId: objectId.optional(), amount: money.min(1, 'Enter the amount.'), day, note: z.string().trim().max(200).optional() }).strict()), handle(
  (req) => cash.handOver({ user: req.user, ...req.body }), { status: 201, message: 'Saved.' }))
router.post('/handovers/:id/answer', validateParams(idParam()), validate(z.object({ received: z.boolean(), reason: z.string().trim().max(200).optional() }).strict()
  .refine((b) => b.received || (b.reason || '').length >= 3, { path: ['reason'], message: 'Write why.' })), handle(
  (req) => cash.answerHandover({ user: req.user, handoverId: req.params.id, ...req.body }), { message: 'Saved.' }))
router.post('/handovers/:id/cancel', validateParams(idParam()), handle((req) => cash.cancelHandover({ user: req.user, handoverId: req.params.id }), { message: 'Taken back.' }))
router.get('/:userId', validateParams(idParam('userId')), handle(async (req) => ({
  ...(await cash.getCashBook({ user: req.user, userId: req.params.userId })),
  counts: await countsOf(req.user.organization, req.params.userId), // what the accountant counted
})))
router.put('/:userId/start', validateParams(idParam('userId')), validate(z.object({ from: day, amount: money.min(0) }).strict()), handle(
  (req) => cash.startCash({ user: req.user, userId: req.params.userId, ...req.body }), { message: 'Saved.' }))

export default router
