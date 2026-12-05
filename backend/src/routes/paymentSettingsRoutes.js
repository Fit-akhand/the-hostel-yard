import express from 'express'

import {
  createPaymentSettings,
  getPaymentSettings,
  updatePaymentSettings,
  enablePaymentSettings,
  disablePaymentSettings,
} from '../controllers/paymentSettingsController.js'

import { protect } from '../middlewares/authMiddleware.js'
import { handle } from '../utils/http.js'
import { applyToAllProperties, getPaymentHistory, removePaymentQr, uploadPaymentQr } from '../services/paymentSettingsService.js'
import { kycUpload } from '../middlewares/kycUpload.js'

import {
  validate,
  validateParams,
} from '../middlewares/validateMiddleware.js'

import {
  propertyIdParamSchema,
  createPaymentSettingsSchema,
  updatePaymentSettingsSchema,
} from '../validators/paymentSettingsValidator.js'

const router = express.Router()

// --------------------------------------------------
// GET PAYMENT SETTINGS
// --------------------------------------------------

router.get(
  '/property/:propertyId',
  protect,
  validateParams(
    propertyIdParamSchema
  ),
  getPaymentSettings
)

// --------------------------------------------------
// CREATE PAYMENT SETTINGS
// --------------------------------------------------

router.post(
  '/property/:propertyId',
  protect,
  validateParams(
    propertyIdParamSchema
  ),
  validate(
    createPaymentSettingsSchema
  ),
  createPaymentSettings
)

// --------------------------------------------------
// UPDATE PAYMENT SETTINGS
// --------------------------------------------------

router.put(
  '/property/:propertyId',
  protect,
  validateParams(
    propertyIdParamSchema
  ),
  validate(
    updatePaymentSettingsSchema
  ),
  updatePaymentSettings
)

// --------------------------------------------------
// ENABLE
// --------------------------------------------------

router.patch(
  '/property/:propertyId/enable',
  protect,
  validateParams(
    propertyIdParamSchema
  ),
  enablePaymentSettings
)

// --------------------------------------------------
// DISABLE
// --------------------------------------------------

router.patch(
  '/property/:propertyId/disable',
  protect,
  validateParams(
    propertyIdParamSchema
  ),
  disablePaymentSettings
)

// --------------------------------------------------
// USE FOR ALL PROPERTIES, AND CHANGE RECORD (owner only)
// --------------------------------------------------

// The owner's QR picture.
router.post(
  '/property/:propertyId/qr',
  protect,
  validateParams(propertyIdParamSchema),
  kycUpload,
  handle((req) => uploadPaymentQr({ user: req.user, propertyId: req.params.propertyId, file: req.file }).then(() => ({ saved: true })), { status: 201, message: 'QR picture saved.' })
)

router.delete(
  '/property/:propertyId/qr',
  protect,
  validateParams(propertyIdParamSchema),
  handle((req) => removePaymentQr({ user: req.user, propertyId: req.params.propertyId }).then(() => ({ removed: true })), { message: 'QR picture removed.' })
)

router.post(
  '/property/:propertyId/apply-all',
  protect,
  validateParams(propertyIdParamSchema),
  handle((req) => applyToAllProperties({ user: req.user, propertyId: req.params.propertyId }), { message: 'Copied to your other properties.' })
)

router.get(
  '/property/:propertyId/history',
  protect,
  validateParams(propertyIdParamSchema),
  handle((req) => getPaymentHistory({ user: req.user, propertyId: req.params.propertyId }))
)

export default router