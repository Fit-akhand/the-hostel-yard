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
import { listPaymentsPage } from '../services/moneyListService.js'
import { listCollectable } from '../services/collectionService.js'
import { collectMany } from '../services/lumpPaymentService.js'
import { readIdempotencyKey } from '../services/paymentOnce.js'
import { adjustDue, adjustFromSecurity } from '../services/dueAdjustmentService.js'
import { utrSummary } from '../services/utrService.js'
import { listRecordedReferences } from '../services/recordedReferenceService.js'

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
  (req, res, next) => (req.validatedQuery.page
    ? handle(() => listPaymentsPage({ user: req.user, ...req.validatedQuery }))(req, res, next)
    : getPayments(req, res, next))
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

// One amount for several months, a discount or adjustment on a month, security used for rent, and a transaction number's total.
const money = z.number().positive().max(10000000)
router.post('/collect-many', protect, validate(z.object({
  tenantId: objectId, amount: money, method: z.enum(['CASH', 'UPI']), transactionReference: z.string().trim().max(100).optional().nullable(),
  paymentDate: z.coerce.date(), notes: z.string().trim().max(300).optional().nullable(), verify: z.boolean().optional(),
}).strict()), handle((req) => collectMany({ user: req.user, ...req.body, idempotencyKey: readIdempotencyKey(req) }), { status: 201, message: 'Payment saved.' }))
router.post('/dues/:dueId/adjust', protect, validate(z.object({ kind: z.enum(['DISCOUNT', 'ADJUSTMENT']), amount: z.number().refine((n) => n !== 0).refine((n) => Math.abs(n) <= 10000000), note: z.string().trim().min(3, 'Write a note saying why.').max(300) }).strict()), handle((req) => adjustDue({ user: req.user, dueId: req.params.dueId, ...req.body }), { message: 'Saved.' }))
router.post('/dues/:dueId/from-security', protect, validate(z.object({ amount: money, note: z.string().trim().min(3, 'Write a note saying why.').max(300) }).strict()), handle((req) => adjustFromSecurity({ user: req.user, dueId: req.params.dueId, ...req.body }), { message: 'Security adjusted.' }))
router.get('/recorded-references', protect, handle((req) => listRecordedReferences({ user: req.user })))
router.get('/utr', protect, validateQuery(z.object({ reference: z.string().trim().min(4).max(100) })), handle((req) => utrSummary({ user: req.user, reference: req.validatedQuery.reference })))

// --------------------------------------------------
// RENT THAT CAN BE COLLECTED NOW (declared before '/:paymentId')
// --------------------------------------------------

router.get('/collectable', protect, validateQuery(z.object({ propertyId: objectId.optional() })), handle(
  (req) => listCollectable({ user: req.user, ...req.validatedQuery })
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