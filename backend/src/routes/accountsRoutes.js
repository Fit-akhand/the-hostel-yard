import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import * as svc from '../services/accountsService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { handle, idParam, objectId } from '../utils/http.js'

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional()
const propertyId = objectId.optional()
const text = z.string().trim().min(3, 'Write a few words.').max(500)
const byId = validateParams(idParam())

const router = express.Router()
router.use(protect)

router.get('/home', validateQuery(z.object({ month, propertyId })), handle((req) => svc.getHome({ user: req.user, ...req.validatedQuery })))
router.get('/people', validateQuery(z.object({ propertyId })), handle((req) => svc.listPeople({ user: req.user, ...req.validatedQuery })))

router.get('/expenses', validateQuery(z.object({ month, propertyId, show: z.enum(svc.SHOWS).optional() })), handle((req) => svc.listExpenses({ user: req.user, ...req.validatedQuery })))
router.post('/expenses/check', validate(z.object({ entries: z.array(z.object({ id: objectId, version: z.string().max(400) }).strict()).min(1).max(300) }).strict()),
  handle((req) => svc.checkExpenses({ user: req.user, ...req.body }), { message: 'Checked.' }))
router.get('/expenses/:id', byId, handle((req) => svc.getExpense({ user: req.user, expenseId: req.params.id })))
router.post('/expenses/:id/uncheck', byId, handle((req) => svc.uncheckExpense({ user: req.user, expenseId: req.params.id }), { message: 'Taken back.' }))
router.get('/expenses/:id/bill', byId, async (req, res, next) => {
  try {
    await sendKycFile(res, await svc.getExpenseBill({ user: req.user, expenseId: req.params.id }))
  } catch (error) {
    next(error)
  }
})

router.get('/cash', validateQuery(z.object({ propertyId })), handle((req) => svc.listCashToCount({ user: req.user, ...req.validatedQuery })))
router.get('/cash/:id', byId, handle((req) => svc.getCashToCount({ user: req.user, userId: req.params.id })))
router.post('/cash/:id/counts', byId, validate(z.object({ counted: z.number({ message: 'Enter the cash you counted.' }).int('Enter whole rupees.').min(0).max(10000000), note: z.string().trim().max(200).optional() }).strict()),
  handle((req) => svc.countCash({ user: req.user, userId: req.params.id, ...req.body }), { status: 201, message: 'Saved.' }))

router.get('/questions', validateQuery(z.object({ status: z.enum(['OPEN', 'ANSWERED', 'CLOSED']).optional() })), handle((req) => svc.listQuestions({ user: req.user, ...req.validatedQuery })))
router.post('/questions', validate(z.object({ kind: z.enum(['EXPENSE', 'CASH', 'OTHER']), expenseId: objectId.optional(), userId: objectId.optional(), propertyId, text }).strict()
  .refine((b) => b.kind !== 'EXPENSE' || b.expenseId, { path: ['expenseId'], message: 'Choose the expense.' })),
  handle((req) => svc.askQuestion({ user: req.user, ...req.body }), { status: 201, message: 'Question sent.' }))
router.post('/questions/:id/answer', byId, validate(z.object({ text }).strict()), handle((req) => svc.answerQuestion({ user: req.user, questionId: req.params.id, ...req.body }), { message: 'Sent.' }))
router.post('/questions/:id/close', byId, handle((req) => svc.closeQuestion({ user: req.user, questionId: req.params.id }), { message: 'Settled.' }))

export default router
