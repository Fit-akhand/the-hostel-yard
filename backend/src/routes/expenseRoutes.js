import express from 'express'
import { z } from 'zod'

import {
  createExpense,
  getExpenses,
  getExpenseById,
  updateExpense,
  voidExpense,
} from '../controllers/expenseController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  expenseIdParamSchema,
  createExpenseSchema,
  updateExpenseSchema,
  voidExpenseSchema,
  expenseListQuerySchema,
} from '../validators/expenseValidator.js'
import { getExpenseSummary } from '../services/expenseSummaryService.js'
import { handle, objectId } from '../utils/http.js'

import { kycUpload } from '../middlewares/kycUpload.js'
import { addExpenseBill, getExpenseBill } from '../services/expenseBillService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { listPayerNames, listPayers } from '../services/expensePayerService.js'
import { listPayees } from '../services/expensePayeeService.js'
import { getExpenseReport } from '../services/expenseReportService.js'
import { RANGES } from '../utils/expensePeriods.js'

const router = express.Router()

// --------------------------------------------------
// GET EXPENSES
// --------------------------------------------------

router.get(
  '/',
  protect,
  validateQuery(
    expenseListQuerySchema
  ),
  getExpenses
)

// Who can be chosen as "Paid by" for this property, and the names used so far.
router.get('/payers', protect, validateQuery(z.object({ propertyId: objectId })), handle((req) => listPayers({ user: req.user, ...req.validatedQuery })))
// Who a salary can be paid to at this property.
router.get('/employees', protect, validateQuery(z.object({ propertyId: objectId })), handle((req) => listPayees({ user: req.user, ...req.validatedQuery })))
router.get('/payer-names', protect, handle((req) => listPayerNames(req.user)))

// One month, day by day. Declared before '/:expenseId' so "summary" is not read as an id.
router.get(
  '/summary',
  protect,
  validateQuery(z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional(),
    propertyId: objectId.optional(),
    category: expenseListQuerySchema.shape.category,
    paidBy: expenseListQuerySchema.shape.paidBy,
  })),
  handle((req) => getExpenseSummary({ user: req.user, ...req.validatedQuery }))
)

// Totals for a period, for the summary screen, Excel and printing.
router.get(
  '/report',
  protect,
  validateQuery(z.object({
    range: z.enum(RANGES).optional(),
    from: z.string().max(10).optional(),
    to: z.string().max(10).optional(),
    propertyId: objectId.optional(),
  })),
  handle((req) => getExpenseReport({ user: req.user, ...req.validatedQuery }))
)

// --------------------------------------------------
// CREATE EXPENSE
// --------------------------------------------------

router.post(
  '/',
  protect,
  validate(createExpenseSchema),
  createExpense
)

// --------------------------------------------------
// GET EXPENSE BY ID
// --------------------------------------------------

router.get(
  '/:expenseId',
  protect,
  validateParams(
    expenseIdParamSchema
  ),
  getExpenseById
)

// --------------------------------------------------
// PHOTO OF THE BILL
// --------------------------------------------------

router.post(
  '/:expenseId/bill',
  protect,
  validateParams(expenseIdParamSchema),
  kycUpload,
  handle((req) => addExpenseBill({ user: req.user, expenseId: req.params.expenseId, file: req.file }), { status: 201, message: 'Bill attached.' })
)

router.get('/:expenseId/bill', protect, validateParams(expenseIdParamSchema), async (req, res, next) => {
  try {
    await sendKycFile(res, await getExpenseBill({ user: req.user, expenseId: req.params.expenseId }))
  } catch (error) {
    next(error)
  }
})

// --------------------------------------------------
// UPDATE EXPENSE
// --------------------------------------------------

router.put(
  '/:expenseId',
  protect,
  validateParams(
    expenseIdParamSchema
  ),
  validate(updateExpenseSchema),
  updateExpense
)

// --------------------------------------------------
// VOID EXPENSE
// --------------------------------------------------

router.post(
  '/:expenseId/void',
  protect,
  validateParams(
    expenseIdParamSchema
  ),
  validate(voidExpenseSchema),
  voidExpense
)

export default router