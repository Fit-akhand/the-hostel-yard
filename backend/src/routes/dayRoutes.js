import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import * as days from '../services/dayService.js'
import { addDays } from '../utils/passRules.js'
import { handle, objectId } from '../utils/http.js'

const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a day.').refine((d) => addDays(d, 0) === d, 'Choose a day.')
const one = z.object({ day, propertyId: objectId })
const list = z.object({ day: day.optional(), propertyId: objectId.optional() })
const close = z.object({
  counted: z.number({ message: 'Enter the cash you counted.' }).int('Enter whole rupees.').min(0).max(10000000).optional(),
  reason: z.string().trim().max(300).optional(), note: z.string().trim().max(500).optional(),
  times: z.number().int().min(0), // how often it was closed when the page was opened
}).strict()

const router = express.Router()
router.use(protect)
router.get('/', handle((req) => {
  const asked = list.safeParse(req.query)
  if (!asked.success) throw Object.assign(new Error('Choose a day.'), { statusCode: 400 })
  return days.listDay({ user: req.user, ...asked.data })
}))
router.get('/:day/:propertyId', validateParams(one), handle((req) => days.getDay({ user: req.user, ...req.params })))
router.post('/:day/:propertyId/close', validateParams(one), validate(close), handle((req) => days.closeDay({ user: req.user, ...req.params, ...req.body }), { message: 'Day closed.' }))

export default router
