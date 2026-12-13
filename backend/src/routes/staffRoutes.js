import express from 'express'

import {
  getStaffList,
  getStaffDetails,
  updateStaffDetails,
  updateStaffStatus,
} from '../controllers/staffController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  staffIdParamSchema,
  updateStaffSchema,
  staffStatusSchema,
  staffListQuerySchema,
} from '../validators/staffValidator.js'
import { rateLimit, MINUTE } from '../middlewares/rateLimit.js'

const router =
  express.Router()

// Public links: limited per network so invitation tokens cannot be guessed at speed.
const activationLimit = rateLimit({ name: 'activate-ip', windowMs: 15 * MINUTE, max: 20 })

/*
|--------------------------------------------------------------------------
| Public invitation routes
|--------------------------------------------------------------------------
*/

// Staff sign-ins are no longer used: the team is managers (who sign in) and employees (payroll only).
// New staff cannot be invited or activated; the old routes answer clearly instead of a 404.
const gone = (req, res) => res.status(410).json({ success: false, message: 'Staff sign-ins are no longer used. Add the person as an employee, or as a manager if they need to sign in.' })

router.get(
  '/invitations/:token',
  activationLimit,
  gone
)

router.post(
  '/invitations/activate',
  activationLimit,
  gone
)

/*
|--------------------------------------------------------------------------
| Protected staff management routes
|--------------------------------------------------------------------------
*/

router.use(protect)

router.post(
  '/',
  gone
)

router.get(
  '/',
  validateQuery(
    staffListQuerySchema
  ),
  getStaffList
)

router.get(
  '/:staffId',
  validateParams(
    staffIdParamSchema
  ),
  getStaffDetails
)

router.patch(
  '/:staffId',
  validateParams(
    staffIdParamSchema
  ),
  validate(updateStaffSchema),
  updateStaffDetails
)

router.patch(
  '/:staffId/status',
  validateParams(
    staffIdParamSchema
  ),
  validate(staffStatusSchema),
  updateStaffStatus
)

router.post(
  '/:staffId/reinvite',
  gone
)

export default router