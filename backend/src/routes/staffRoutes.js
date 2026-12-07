import express from 'express'

import {
  createStaff,
  getStaffList,
  getStaffDetails,
  updateStaffDetails,
  updateStaffStatus,
  getStaffInvitationDetails,
  activateStaffAccount,
} from '../controllers/staffController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  createStaffSchema,
  staffIdParamSchema,
  updateStaffSchema,
  staffStatusSchema,
  staffListQuerySchema,
  activateStaffSchema,
} from '../validators/staffValidator.js'
import { rateLimit, MINUTE } from '../middlewares/rateLimit.js'
import { reinviteStaff as reinviteStaffService } from '../services/staffService.js'

const router =
  express.Router()

// Public links: limited per network so invitation tokens cannot be guessed at speed.
const activationLimit = rateLimit({ name: 'activate-ip', windowMs: 15 * MINUTE, max: 20 })


/*
|--------------------------------------------------------------------------
| Public invitation routes
|--------------------------------------------------------------------------
*/

router.get(
  '/invitations/:token',
  activationLimit,
  getStaffInvitationDetails
)

router.post(
  '/invitations/activate',
  activationLimit,
  validate(activateStaffSchema),
  activateStaffAccount
)


/*
|--------------------------------------------------------------------------
| Protected staff management routes
|--------------------------------------------------------------------------
*/

router.use(protect)


router.post(
  '/',
  validate(createStaffSchema),
  createStaff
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
  validateParams(staffIdParamSchema),
  async (req, res, next) => {
    try {
      const data = await reinviteStaffService({ user: req.user, staffId: req.params.staffId })
      res.status(200).json({ success: true, message: 'Old password erased. New invitation link created.', data })
    } catch (error) {
      next(error)
    }
  }
)

router.post(
  '/invitations/activate',
  validate(activateStaffSchema),
  activateStaffAccount
)


export default router