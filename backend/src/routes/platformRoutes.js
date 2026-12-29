import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate } from '../middlewares/validateMiddleware.js'
import { handle } from '../utils/http.js'
import { adminOverview, controlFor, setFeature, setSystem } from '../services/platformService.js'
import { SYSTEM_VALUES, FEATURE_KEYS } from '../utils/platformRules.js'

const router = express.Router()
router.use(protect)

// Any signed-in person may read the state, so the app can show the paused screen. No counts here.
router.get('/status', handle(async (req) => ({ ...(await controlFor(req.user.organization)) })))

router.get('/', handle((req) => adminOverview(req.user)))

const note = z.string().trim().max(300).optional()
router.post('/system', validate(z.object({ system: z.enum(SYSTEM_VALUES), note }).strict()), handle(
  (req) => setSystem({ user: req.user, system: req.body.system, note: req.body.note }), { message: 'Saved.' }
))
router.post('/feature', validate(z.object({ key: z.enum(FEATURE_KEYS), on: z.boolean(), note }).strict()), handle(
  (req) => setFeature({ user: req.user, key: req.body.key, on: req.body.on, note: req.body.note }), { message: 'Saved.' }
))

export default router
