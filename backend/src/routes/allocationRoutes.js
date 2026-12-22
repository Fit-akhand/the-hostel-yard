import express from 'express'

import {
  createAllocation,
  getAllocations,
  getAllocationById,
  endAllocation,
  shiftAllocation,
} from '../controllers/allocationController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
} from '../middlewares/validateMiddleware.js'

import {
  createAllocationSchema,
  allocationIdParamSchema,
  endAllocationSchema,
  shiftAllocationSchema,
  addExistingResidentSchema,
  importResidentsSchema,
} from '../validators/allocationValidator.js'
import { addExistingResident } from '../services/existingResidentService.js'
import { checkImport, saveImport } from '../services/residentImportService.js'

const router = express.Router()

router.post(
  '/',
  protect,
  validate(createAllocationSchema),
  createAllocation
)

router.get(
  '/',
  protect,
  getAllocations
)

router.post(
  '/shift',
  protect,
  validate(shiftAllocationSchema),
  shiftAllocation
)

router.post('/existing', protect, validate(addExistingResidentSchema), async (req, res, next) => {
  try {
    const data = await addExistingResident({ user: req.user, data: req.body })
    res.status(201).json({ success: true, message: 'Resident added.', data })
  } catch (error) {
    next(error)
  }
})

// Many residents from Excel: look at the mistakes first, then save a few rows at a time.
router.post('/import/check', protect, validate(importResidentsSchema), (req, res, next) =>
  checkImport({ user: req.user, ...req.body }).then((data) => res.json({ success: true, data })).catch(next))
router.post('/import', protect, validate(importResidentsSchema), (req, res, next) =>
  saveImport({ user: req.user, ...req.body }).then((data) => res.json({ success: true, data })).catch(next))

router.get(
  '/:allocationId',
  protect,
  validateParams(allocationIdParamSchema),
  getAllocationById
)

router.post(
  '/:allocationId/end',
  protect,
  validateParams(allocationIdParamSchema),
  validate(endAllocationSchema),
  endAllocation
)

export default router