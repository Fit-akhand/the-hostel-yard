import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validateQuery } from '../middlewares/validateMiddleware.js'
import { handle } from '../utils/http.js'
import { listAllChanges, listProblems } from '../services/changeLogView.js'

const router = express.Router()
router.use(protect)

router.get('/', validateQuery(z.object({ area: z.enum(['PAYMENT_DETAILS', 'PRICE', 'MAINTENANCE', 'TENANT', 'RENT', 'SALARY']).optional() })),
  handle((req) => listAllChanges({ user: req.user, area: req.validatedQuery.area })))

// Failures on the server in the last 30 days, with the code the person was shown.
router.get('/problems', handle((req) => listProblems(req.user)))

export default router
