import express from 'express'
import { addComplaintMessage, answerComplaint, getComplaintPhoto, listAssignees } from '../services/complaintService.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { sendKycFile } from '../services/kycStorage.js'

import {
  createComplaint,
  getComplaints,
  getComplaintById,
  updateComplaint,
  deleteComplaint,
  assignComplaint,
  changeComplaintStatus,
} from '../controllers/complaintController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  createComplaintSchema,
  updateComplaintSchema,
  complaintIdParamSchema,
  complaintListQuerySchema,
  assignComplaintSchema,
  changeComplaintStatusSchema,
  complaintAnswerSchema,
  complaintMessageSchema,
} from '../validators/complaintValidator.js'

const router = express.Router()

/*
|--------------------------------------------------------------------------
| Complaints
|--------------------------------------------------------------------------
*/

// Create
router.post(
  '/',
  protect,
  validate(createComplaintSchema),
  createComplaint
)

// List
router.get(
  '/',
  protect,
  validateQuery(complaintListQuerySchema),
  getComplaints
)

// Get one
router.get(
  '/:complaintId',
  protect,
  validateParams(complaintIdParamSchema),
  getComplaintById
)

// Update
router.patch(
  '/:complaintId',
  protect,
  validateParams(complaintIdParamSchema),
  validate(updateComplaintSchema),
  updateComplaint
)

// Who a complaint can be given to
router.get(
  '/:complaintId/assignees',
  protect,
  validateParams(complaintIdParamSchema),
  (req, res, next) => listAssignees({ user: req.user, complaintId: req.params.complaintId }).then((data) => res.json({ success: true, data })).catch(next)
)

// Assign
router.post(
  '/:complaintId/assign',
  protect,
  validateParams(complaintIdParamSchema),
  validate(assignComplaintSchema),
  assignComplaint
)

// change status
router.post(
  '/:complaintId/status',
  protect,
  validateParams(complaintIdParamSchema),
  validate(changeComplaintStatusSchema),
  changeComplaintStatus
)

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next)
const send = async (res, complaint, message, status = 200) => res.status(status).json({ success: true, message, complaint: await complaint })
const one = [protect, validateParams(complaintIdParamSchema)]

// The resident says whether it is fixed
router.post('/:complaintId/answer', ...one, validate(complaintAnswerSchema), wrap((req, res) =>
  send(res, answerComplaint({ user: req.user, complaintId: req.params.complaintId, ...req.body }), 'Answer saved.')))

// Messages and photos
router.post('/:complaintId/messages', ...one, validate(complaintMessageSchema), wrap((req, res) =>
  send(res, addComplaintMessage({ user: req.user, complaintId: req.params.complaintId, text: req.body.text }), 'Message sent.', 201)))
router.post('/:complaintId/photo', ...one, kycUpload, wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Choose the photo to add.' })
  const text = String(req.body?.text || '').trim().slice(0, 1000)
  return send(res, addComplaintMessage({ user: req.user, complaintId: req.params.complaintId, text, file: req.file }), 'Photo added.', 201)
}))
router.get('/:complaintId/photo/:eventId', protect, wrap(async (req, res) => {
  if (![req.params.complaintId, req.params.eventId].every((id) => /^[a-f\d]{24}$/i.test(id))) return res.status(404).json({ success: false, message: 'Photo not found.' })
  return sendKycFile(res, await getComplaintPhoto({ user: req.user, ...req.params }))
}))

// Delete
router.delete(
  '/:complaintId',
  protect,
  validateParams(complaintIdParamSchema),
  deleteComplaint
)

export default router