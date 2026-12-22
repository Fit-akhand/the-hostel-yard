import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { CONDITIONS } from '../models/RoomChecklist.js'
import * as checklists from '../services/checklistService.js'
import { sendKycFile } from '../services/kycStorage.js'

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id')
const condition = z.enum(CONDITIONS).nullable().default(null)
const note = z.string().trim().max(300).default('')
const moveInBody = z.object({
  items: z.array(z.object({ _id: id.optional(), name: z.string().trim().min(2, 'Enter the item’s name.').max(60), count: z.number().int().min(1).max(50).default(1), condition, note }).strict()).max(40, 'A list can have 40 items.'),
  finish: z.boolean().default(false),
}).strict()
const moveOutBody = z.object({
  items: z.array(z.object({ _id: id, condition, note, cut: z.number().int().min(0).max(1000000).default(0) }).strict()).max(40),
  finish: z.boolean().default(false),
}).strict()
const answerBody = z.object({ agree: z.boolean(), note: z.string().trim().max(500).optional(), shownAt: z.iso.datetime() }).strict()
  .refine((b) => b.agree || (b.note || '').length >= 3, { path: ['note'], message: 'Write what is wrong.' })

const router = express.Router()
const send = (fn, message) => (req, res, next) => fn(req).then((data) => res.json({ success: true, message, data })).catch(next)
const tenantParam = validateParams(z.object({ tenantId: id }))
const photoParams = validateParams(z.object({ tenantId: id, itemId: id, stage: z.enum(['moveIn', 'moveOut']) }))

router.use(protect)
router.get('/me', send((req) => checklists.getMyChecklist(req.user)))
router.post('/me/answer', validate(answerBody), send((req) => checklists.answerMyChecklist({ user: req.user, ...req.body }), 'Answer sent.'))
router.get('/:tenantId', tenantParam, send((req) => checklists.getChecklist({ user: req.user, tenantId: req.params.tenantId })))
router.put('/:tenantId/move-in', tenantParam, validate(moveInBody), send((req) => checklists.saveMoveIn({ user: req.user, tenantId: req.params.tenantId, ...req.body }), 'List saved.'))
router.put('/:tenantId/move-out', tenantParam, validate(moveOutBody), send((req) => checklists.saveMoveOut({ user: req.user, tenantId: req.params.tenantId, ...req.body }), 'List saved.'))
router.post('/:tenantId/:stage/:itemId/photo', photoParams, kycUpload, send((req) => checklists.addChecklistPhoto({ user: req.user, ...req.params, file: req.file }), 'Photo added.'))
router.get('/:tenantId/:stage/:itemId/photo', photoParams, (req, res, next) =>
  checklists.getChecklistPhoto({ user: req.user, ...req.params }).then((photo) => sendKycFile(res, photo)).catch(next))

export default router
