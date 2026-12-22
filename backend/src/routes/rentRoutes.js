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
import { handle, idParam, objectId } from '../utils/http.js'
import { duesByMonth, getDue, listDuesPage } from '../services/moneyListService.js'
import { AT_ONCE, listToRemind, sendReminders } from '../services/rentReminderService.js'
import { saveTenantRentPlan } from '../services/rentPlanEditService.js'

import {
  validate,
  validateParams,
  validateQuery,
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

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional()
const pageQuery = {
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
}

// Reminders sent by hand.
router.get('/reminders', protect, validateQuery(z.object({ propertyId: objectId.optional() })), handle(
  (req) => listToRemind({ user: req.user, ...req.validatedQuery })
))
router.post(
  '/reminders',
  protect,
  validate(z.object({ tenantIds: z.array(objectId).min(1, 'Choose who to remind.').max(AT_ONCE) }).strict()),
  handle((req) => sendReminders({ user: req.user, tenantIds: req.body.tenantIds }), { message: 'Reminders sent.' })
)

router.get('/dues/months', protect, validateQuery(z.object({ propertyId: objectId.optional(), upto: month })), handle(
  (req) => duesByMonth({ user: req.user, ...req.validatedQuery })
))

// With `page` the answer is one page of the list; without it, every bill (used for one resident).
router.get(
  '/dues',
  protect,
  validateQuery(z.object({
    ...pageQuery,
    propertyId: objectId.optional(),
    tenantId: objectId.optional(),
    status: z.enum(['PENDING', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED']).optional(),
    month,
    upto: month,
    search: z.string().trim().max(100).optional(),
  })),
  (req, res, next) => (req.validatedQuery.page
    ? handle(() => listDuesPage({ user: req.user, ...req.validatedQuery }))(req, res, next)
    : getRentDues(req, res, next))
)

router.get('/dues/:rentDueId', protect, validateParams(rentDueIdParamSchema), handle(
  (req) => getDue({ user: req.user, rentDueId: req.params.rentDueId })
))

export default router