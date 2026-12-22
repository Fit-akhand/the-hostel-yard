import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle } from '../utils/http.js'
import { getMyTenancy, giveMyNotice, withdrawMyNotice } from '../services/residentService.js'
import { getResidentDashboard } from '../services/residentDashboardService.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { sendKycFile } from '../services/kycStorage.js'
import { myPicture, myPictureInfo, removeMyPicture, saveMyPicture } from '../services/profilePictureService.js'
import { getMenuForResident } from '../services/foodMenuService.js'
import { myMeals, saveMyMeals } from '../services/mealCountService.js'
import { MENU_MEALS } from '../models/FoodMenu.js'
import { tenantForUser } from '../services/access.js'
import { residentDocsRouter } from './residentDocsRouter.js'
import { cancelMine, decideMine, inviteGuest, listMyPasses } from '../services/guestPassService.js'
import { decisionSchema, visitSchema } from './guestPassRoutes.js'
import { askForExtension, getMyExtension, withdrawExtension } from '../services/extensionService.js'
import { askSecurityAdjust, getMySecurityAdjust, withdrawSecurityAdjust } from '../services/securityAdjustService.js'
import { askAccountDeletion, getMyDeletionRequest, withdrawAccountDeletion } from '../services/accountDeletionService.js'
import { idParam } from '../utils/http.js'

// Self-service for signed-in residents. Everything here works on the resident's own record only.
const router = express.Router()
router.use(protect, authorizeRoles('TENANT'))

router.get('/tenancy', handle((req) => getMyTenancy(req.user)))

router.get('/dashboard', handle((req) => getResidentDashboard(req.user)))

router.post(
  '/notice',
  validate(z.object({
    expectedMoveOutDate: z.coerce.date({ message: 'Choose your move-out date.' }),
    reason: z.string().trim().min(5, 'Tell us why you are leaving.').max(300),
  }).strict()),
  handle((req) => giveMyNotice(req.user, req.body), { message: 'Your notice has been sent to the management.' })
)

router.post('/notice/withdraw', handle((req) => withdrawMyNotice(req.user), { message: 'Your notice has been withdrawn.' }))

router.get('/food-menu', handle((req) => getMenuForResident(req.user)))

// Meals the resident will not eat, from tomorrow on.
router.get('/meals', handle((req) => myMeals(req.user)))
router.put(
  '/meals',
  validate(z.object({ day: z.iso.date('Choose a day.'), skip: z.array(z.enum(MENU_MEALS)).max(4) }).strict()),
  handle((req) => saveMyMeals(req.user, req.body), { message: 'Saved.' })
)

// The resident's own profile picture.
router.get('/photo/info', handle((req) => myPictureInfo(req.user)))
router.get('/photo', async (req, res, next) => {
  try {
    await sendKycFile(res, await myPicture(req.user))
  } catch (error) {
    next(error)
  }
})
router.post('/photo', kycUpload, handle((req) => saveMyPicture(req.user, req.file), { status: 201, message: 'Picture saved.' }))
router.delete('/photo', handle((req) => removeMyPicture(req.user), { message: 'Picture removed.' }))

// Asking to stay longer.
router.get('/extension', handle((req) => getMyExtension(req.user)))
router.post('/extension', validate(z.object({ months: z.coerce.number().int().min(1).max(60), message: z.string().trim().max(500).optional() }).strict()), handle(
  (req) => askForExtension(req.user, req.body), { status: 201, message: 'Request sent.' }
))
router.get('/security-adjust', handle((req) => getMySecurityAdjust(req.user)))
router.post('/security-adjust', validate(z.object({ message: z.string().trim().max(500).optional() }).strict()), handle((req) => askSecurityAdjust(req.user, req.body), { status: 201, message: 'Request sent.' }))
router.post('/security-adjust/:id/withdraw', validateParams(idParam()), handle((req) => withdrawSecurityAdjust(req.user, req.params.id), { message: 'Request taken back.' }))
router.post('/extension/:id/withdraw', validateParams(idParam()), handle((req) => withdrawExtension(req.user, req.params.id), { message: 'Request taken back.' }))

// Asking for the account to be deleted.
router.get('/deletion-request', handle((req) => getMyDeletionRequest(req.user)))
router.post('/deletion-request', validate(z.object({ message: z.string().trim().max(500).optional() }).strict()), handle((req) => askAccountDeletion(req.user, req.body), { status: 201, message: 'Request sent.' }))
router.post('/deletion-request/:id/withdraw', validateParams(idParam()), handle((req) => withdrawAccountDeletion(req.user, req.params.id), { message: 'Request taken back.' }))

// Guests: approve or decline requests, and invite your own guests.
router.get('/guests', handle((req) => listMyPasses(req.user)))
router.post('/guests', validate(visitSchema), handle((req) => inviteGuest(req.user, req.body), { status: 201, message: 'Guest pass created.' }))
router.post('/guests/:id/decision', validateParams(idParam()), validate(decisionSchema), handle((req) => decideMine(req.user, req.params.id, req.body), { message: 'Saved.' }))
router.post('/guests/:id/cancel', validateParams(idParam()), handle((req) => cancelMine(req.user, req.params.id), { message: 'Pass cancelled.' }))

// Resident form, ID upload and documents to sign, for signed-in residents.
router.use(residentDocsRouter({ resolveTenant: (req) => tenantForUser(req.user), verifiedBy: 'LOGIN' }))

export default router
