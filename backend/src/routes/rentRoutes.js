import express from 'express'

import {
  createRentPlan,
  generateRentDue,
  generateMonthlyDues,
  getRentPlans,
  getRentDues,
  getTenantRentPaymentInfo,
} from '../controllers/rentController.js'

import { protect } from '../middlewares/authMiddleware.js'
import { z } from 'zod'
import { handle, idParam } from '../utils/http.js'
import { saveTenantRentPlan } from '../services/rentPlanEditService.js'

import {
  validate,
  validateParams,
} from '../middlewares/validateMiddleware.js'

import {
  createRentPlanSchema,
  rentPlanIdParamSchema,
  generateRentDueSchema,
  generateMonthlyDuesSchema,
  rentDueIdParamSchema,
} from '../validators/rentValidator.js'

const router = express.Router()


router.post(
  '/plans',
  protect,
  validate(createRentPlanSchema),
  createRentPlan
)

router.post(
  '/dues/generate',
  protect,
  validate(generateMonthlyDuesSchema),
  generateMonthlyDues
)

router.get(
  '/plans',
  protect,
  getRentPlans
)

// Change one resident's monthly rent and the day their rent cycle starts.
router.put(
  '/tenant/:tenantId/plan',
  protect,
  validateParams(idParam('tenantId')),
  validate(z.object({
    monthlyRent: z.number({ message: 'Enter the monthly rent.' }).min(1, 'Enter the monthly rent.').max(1000000),
    dueDay: z.number({ message: 'Choose the day the rent cycle starts.' }).int().min(1).max(28),
    updateBills: z.boolean().default(true),
  }).strict()),
  handle((req) => saveTenantRentPlan({ user: req.user, tenantId: req.params.tenantId, data: req.body }), { message: 'Rent saved.' })
)

router.post(
  '/plans/:rentPlanId/due',
  protect,
  validateParams(rentPlanIdParamSchema),
  validate(generateRentDueSchema),
  generateRentDue
)

// --------------------------------------------------
// TENANT RENT PAYMENT INFO
// --------------------------------------------------

router.get(
  '/dues/:rentDueId/payment-info',
  protect,
  validateParams(
    rentDueIdParamSchema
  ),
  getTenantRentPaymentInfo
)

router.get(
  '/dues',
  protect,
  getRentDues
)

export default router