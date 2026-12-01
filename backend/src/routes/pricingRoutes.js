import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { applyToResidents, getPricing, priceHistory, residentPrices, setPropertyPricing, setRoomPricing } from '../services/pricingService.js'

// An empty box means "no price".
const amount = (max) => z.union([z.literal(''), z.null(), z.coerce.number().int('Use whole rupees.').min(0).max(max)]).transform((v) => (v === '' ? null : v))
const pricingSchema = z
  .object({
    monthlyRent: amount(1000000).optional(),
    deposit: amount(10000000).optional(),
    facilities: z.array(z.string().trim().max(40)).max(30).optional(),
  })
  .strict()

const router = express.Router()
router.use(protect)
const property = validateParams(idParam('propertyId'))
const asPost = { message: 'Prices saved.' }

router.get('/property/:propertyId', property, handle((req) => getPricing({ user: req.user, propertyId: req.params.propertyId })))
router.put('/property/:propertyId', property, validate(pricingSchema), handle((req) => setPropertyPricing({ user: req.user, propertyId: req.params.propertyId, data: req.body }), asPost))
router.put('/room/:roomId', validateParams(idParam('roomId')), validate(pricingSchema), handle((req) => setRoomPricing({ user: req.user, roomId: req.params.roomId, data: req.body }), asPost))
router.get('/property/:propertyId/residents', property, handle((req) => residentPrices({ user: req.user, propertyId: req.params.propertyId })))
router.post(
  '/property/:propertyId/residents',
  property,
  validate(z.object({
    confirm: z.literal(true, { message: 'Confirm the change.' }),
    residents: z.array(z.object({ tenantId: objectId, rent: z.number().int().positive() }).strict()).min(1, 'Choose at least one resident.').max(500),
  }).strict()),
  handle((req) => applyToResidents({ user: req.user, propertyId: req.params.propertyId, choices: req.body.residents }), { message: 'Rent updated.' })
)
router.get('/property/:propertyId/history', property, handle((req) => priceHistory({ user: req.user, propertyId: req.params.propertyId })))

export default router
