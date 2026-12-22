import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, idParam } from '../utils/http.js'
import { approveAccountDeletion, declineAccountDeletion, listDeletionRequests } from '../services/accountDeletionService.js'

// The owner answers residents who asked for their account to be deleted.
const router = express.Router()
router.use(protect)

router.get('/', handle((req) => listDeletionRequests(req.user)))
router.post('/:id/approve', validateParams(idParam()), validate(z.object({ deleteFiles: z.boolean().default(false) }).strict()), handle(
  (req) => approveAccountDeletion({ user: req.user, id: req.params.id, ...req.body }), { message: 'Account deleted.' }
))
router.post('/:id/decline', validateParams(idParam()), validate(z.object({ reason: z.string().trim().min(3, 'Write the reason.').max(300) }).strict()), handle(
  (req) => declineAccountDeletion({ user: req.user, id: req.params.id, ...req.body }), { message: 'Answer sent.' }
))

export default router
