import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { approveReservation, getReservationPhoto, listReservations, rejectReservation } from '../services/reservationService.js'
import { sendKycFile } from '../services/kycStorage.js'

const router = express.Router()
router.use(protect)
const one = validateParams(idParam())

router.get('/', validateQuery(z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'ALL']).optional(), propertyId: objectId.optional() })), handle(
  (req) => listReservations({ user: req.user, ...req.validatedQuery })
))
router.get('/:id/photo', one, async (req, res, next) => {
  try {
    await sendKycFile(res, await getReservationPhoto({ user: req.user, id: req.params.id }))
  } catch (error) {
    next(error)
  }
})
router.post('/:id/approve', one, validate(z.object({
  moneySeen: z.literal(true, { message: 'Confirm that you have seen the money in the bank.' }),
  roomId: objectId,
  bedId: objectId,
  moveInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict()), handle((req) => approveReservation({ user: req.user, id: req.params.id, data: req.body }), { message: 'Approved. The bed is held.' }))
router.post('/:id/reject', one, validate(z.object({ reason: z.string().trim().min(3, 'Say why, so they can be told.').max(300) }).strict()), handle(
  (req) => rejectReservation({ user: req.user, id: req.params.id, reason: req.body.reason }), { message: 'Not accepted.' }
))

export default router
