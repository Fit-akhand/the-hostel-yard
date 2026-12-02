import express from 'express'

import {
  createPayment,
  getPayments,
  getPaymentById,
  verifyPayment,
  rejectPayment,
  createTenantPayment,
  getTenantPaymentInformation,
  getTenantPaymentHistory,
} from '../controllers/paymentController.js'

import { protect } from '../middlewares/authMiddleware.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { addPaymentProof, getPaymentProof } from '../services/paymentProofService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { correctPayment, removePayment } from '../services/paymentCorrectionService.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  paymentIdParamSchema,
  createPaymentSchema,
  paymentListQuerySchema,
  rejectPaymentSchema,
  tenantPaymentHistoryQuerySchema,
} from '../validators/paymentValidator.js'

import {
  createTenantPaymentSchema,
} from '../validators/tenantPaymentValidator.js'

import { z } from 'zod'
import { handle, objectId } from '../utils/http.js'
import { listCollectable } from '../services/collectionService.js'

const router = express.Router()

// --------------------------------------------------
// GET PAYMENTS
// --------------------------------------------------

router.get(
  '/',
  protect,
  validateQuery(
    paymentListQuerySchema
  ),
  getPayments
)

// --------------------------------------------------
// CREATE PAYMENT
// --------------------------------------------------

router.post(
  '/',
  protect,
  validate(createPaymentSchema),
  createPayment
)

// --------------------------------------------------
// RENT THAT CAN BE COLLECTED NOW (declared before '/:paymentId')
// --------------------------------------------------

router.get('/collectable', protect, validateQuery(z.object({ propertyId: objectId.optional() })), handle(
  async (req) => ({ dues: await listCollectable({ user: req.user, ...req.validatedQuery }) })
))

// --------------------------------------------------
// TENANT PAYMENT INFORMATION
// --------------------------------------------------

router.get(
  '/tenant/summary',
  protect,
  getTenantPaymentInformation
)

// --------------------------------------------------
// TENANT SUBMIT RENT PAYMENT
// --------------------------------------------------

router.post(
  '/tenant',
  protect,
  validate(
    createTenantPaymentSchema
  ),
  createTenantPayment
)

router.get(
  '/tenant/history',
  protect,
  validateQuery(tenantPaymentHistoryQuerySchema),
  getTenantPaymentHistory
)

// --------------------------------------------------
// PAYMENT PHOTO (the payer and allowed staff only)
// --------------------------------------------------

router.post(
  '/:paymentId/proof',
  protect,
  validateParams(paymentIdParamSchema),
  kycUpload,
  handle((req) => addPaymentProof({ user: req.user, paymentId: req.params.paymentId, file: req.file }), { status: 201, message: 'Photo attached.' })
)

router.get('/:paymentId/proof', protect, validateParams(paymentIdParamSchema), async (req, res, next) => {
  try {
    await sendKycFile(res, await getPaymentProof({ user: req.user, paymentId: req.params.paymentId }))
  } catch (error) {
    next(error)
  }
})

// --------------------------------------------------
// GET PAYMENT BY ID
// --------------------------------------------------

router.get(
  '/:paymentId',
  protect,
  validateParams(
    paymentIdParamSchema
  ),
  getPaymentById
)

// --------------------------------------------------
// VERIFY PAYMENT
// --------------------------------------------------

router.post(
  '/:paymentId/verify',
  protect,
  validateParams(
    paymentIdParamSchema
  ),
  verifyPayment
)

// --------------------------------------------------
// REJECT PAYMENT
// --------------------------------------------------

router.post(
  '/:paymentId/reject',
  protect,
  validateParams(
    paymentIdParamSchema
  ),
  validate(rejectPaymentSchema),
  rejectPayment
)

// --------------------------------------------------
// PUT A WRONG ENTRY RIGHT (owner only)
// --------------------------------------------------

const reason = z.string().trim().min(3, 'Say why, in a few words.').max(200)

router.patch(
  '/:paymentId/correct',
  protect,
  validateParams(paymentIdParamSchema),
  validate(z.object({
    amount: z.number().positive('Enter the amount received.').max(10000000),
    method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER']).optional(),
    transactionReference: z.string().trim().max(100).optional().nullable(),
    paymentDate: z.coerce.date().optional(),
    // Move the payment to another rent month of the same resident.
    rentDueId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    reason,
  }).strict()),
  handle((req) => correctPayment({ user: req.user, paymentId: req.params.paymentId, ...req.body }), { message: 'Payment corrected.' })
)

router.post(
  '/:paymentId/remove',
  protect,
  validateParams(paymentIdParamSchema),
  validate(z.object({ reason }).strict()),
  handle((req) => removePayment({ user: req.user, paymentId: req.params.paymentId, ...req.body }), { message: 'Payment removed.' })
)

export default router