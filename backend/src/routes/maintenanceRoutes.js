import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, idParam } from '../utils/http.js'
import { maintenanceOverview, setMaintenanceAccess, viewableAccounts } from '../services/maintenanceService.js'

const router = express.Router()
router.use(protect)

router.get('/', handle((req) => maintenanceOverview(req.user)))
router.get('/accounts', handle((req) => viewableAccounts(req.user)))
router.post('/:id', validateParams(idParam()), validate(z.object({ active: z.boolean() }).strict()), handle(
  (req) => setMaintenanceAccess({ user: req.user, id: req.params.id, active: req.body.active }), { message: 'Saved.' }
))

export default router
