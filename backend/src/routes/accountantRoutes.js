import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { rateLimit, MINUTE } from '../middlewares/rateLimit.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import * as svc from '../services/accountantService.js'
import { handle, idParam, objectId, phoneField } from '../utils/http.js'

const properties = z.array(objectId).min(1, 'Choose at least one property.').max(50)
const password = z.string().min(8, 'Password must be at least 8 characters').max(100, 'Password cannot exceed 100 characters')

const router = express.Router()

// The link the accountant opens, without a login. Limited per network, like the managers' links.
const linkLimit = rateLimit({ name: 'activate-ip', windowMs: 15 * MINUTE, max: 20 })
router.get('/invitations/:token', linkLimit, handle((req) => svc.readInvitation(req.params.token)))
router.post('/invitations/:token/activate', linkLimit,
  validate(z.object({ password, confirmPassword: z.string() }).refine((b) => b.password === b.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] })),
  handle((req) => svc.activate({ token: req.params.token, password: req.body.password }), { message: 'Your login is ready.' }))

router.use(protect, authorizeRoles('BUSINESS_OWNER'))
const byId = validateParams(idParam())
router.get('/', handle((req) => svc.listAccountants(req.user)))
router.post('/', validate(z.object({
  name: z.string().trim().min(2, 'Enter the name.').max(100),
  phone: phoneField,
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid e-mail.')]).optional(),
  propertyIds: properties,
}).strict()), handle((req) => svc.addAccountant({ owner: req.user, ...req.body }), { status: 201, message: 'Invitation ready.' }))
router.post('/:id/link', byId, handle((req) => svc.newLink({ owner: req.user, id: req.params.id }), { message: 'New link ready.' }))
router.put('/:id/properties', byId, validate(z.object({ propertyIds: properties }).strict()), handle((req) => svc.setProperties({ owner: req.user, id: req.params.id, ...req.body }), { message: 'Saved.' }))
router.put('/:id/active', byId, validate(z.object({ active: z.boolean() }).strict()), handle((req) => svc.setActive({ owner: req.user, id: req.params.id, ...req.body }), { message: 'Saved.' }))
router.delete('/:id', byId, handle((req) => svc.removeInvitation({ owner: req.user, id: req.params.id }), { message: 'Invitation removed.' }))

export default router
