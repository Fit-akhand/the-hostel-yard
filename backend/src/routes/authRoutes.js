import express from 'express'

import {
  setupOwner,
  verifyOwnerSetup,
  login,
  demoLogin,
  getMe,
  updateMe,
  logout,
  refresh,
  ownerTest,
  forgotPassword,
  resetPassword,
} from '../controllers/authController.js'
import { z } from 'zod'
import { kycUpload } from '../middlewares/kycUpload.js'
import { sendKycFile } from '../services/kycStorage.js'
import { removeUserPicture, saveUserPicture, userPicture, userPictureInfo } from '../services/profilePictureService.js'

import { validate } from '../middlewares/validateMiddleware.js'
import { protect } from '../middlewares/authMiddleware.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { rateLimit, byIp, byBodyField, MINUTE, HOUR } from '../middlewares/rateLimit.js'

import {
  setupOwnerSchema,
  verifyOwnerSetupSchema,
  loginSchema,
  demoLoginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validators/authValidator.js'

const router = express.Router()

// Limits per network (IP address) and, where it helps, per account. Wrong passwords are also counted
// per account in the login controller.
const refreshLimit = rateLimit({ name: 'refresh-ip', windowMs: 15 * MINUTE, max: 300 })
const demoLimit = rateLimit({ name: 'demo-ip', windowMs: 15 * MINUTE, max: 40 })
const setupLimit = rateLimit({ name: 'setup-ip', windowMs: HOUR, max: 10 })
const forgotIpLimit = rateLimit({ name: 'forgot-ip', windowMs: HOUR, max: 10 })
const forgotEmailLimit = rateLimit({
  name: 'forgot-email',
  windowMs: HOUR,
  max: 3,
  key: byBodyField('email'),
  message: 'A reset link was already sent to this email recently. Please check your inbox and spam folder, or try again in an hour.',
})
const resetLimit = rateLimit({ name: 'reset-ip', windowMs: 15 * MINUTE, max: 10, key: byIp })

router.post(
  '/setup-owner',
  setupLimit,
  validate(setupOwnerSchema),
  setupOwner
)

router.post(
  '/verify-setup',
  setupLimit,
  validate(verifyOwnerSetupSchema),
  verifyOwnerSetup
)

router.post(
  '/login',
  validate(loginSchema),
  login
)

router.post(
  '/demo',
  demoLimit,
  validate(demoLoginSchema),
  demoLogin
)

router.post(
  '/forgot-password',
  forgotIpLimit,
  validate(forgotPasswordSchema),
  forgotEmailLimit,
  forgotPassword
)

router.post(
  '/reset-password',
  resetLimit,
  validate(resetPasswordSchema),
  resetPassword
)

router.get('/me', protect, getMe)
router.patch('/me', protect, validate(z.object({ name: z.string().trim().min(2, 'Enter at least 2 characters.').max(100), phone: z.string().trim().min(10).max(20).optional(), currentPassword: z.string().max(200).optional() }).strict()), updateMe)

router.get('/me/photo/info', protect, async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await userPictureInfo(req.user) })
  } catch (error) {
    next(error)
  }
})
router.get('/me/photo', protect, async (req, res, next) => {
  try {
    await sendKycFile(res, await userPicture(req.user))
  } catch (error) {
    next(error)
  }
})
router.post('/me/photo', protect, kycUpload, async (req, res, next) => {
  try {
    res.status(201).json({ success: true, message: 'Picture saved.', data: await saveUserPicture(req.user, req.file) })
  } catch (error) {
    next(error)
  }
})
router.delete('/me/photo', protect, async (req, res, next) => {
  try {
    res.status(200).json({ success: true, message: 'Picture removed.', data: await removeUserPicture(req.user) })
  } catch (error) {
    next(error)
  }
})

router.post('/refresh', refreshLimit, refresh)

// Works even when the access token has already run out.
router.post('/logout', logout)

router.get(
  '/owner-test',
  protect,
  authorizeRoles('BUSINESS_OWNER'),
  ownerTest
)


export default router