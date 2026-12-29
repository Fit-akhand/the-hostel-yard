import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import * as bank from '../services/bankService.js'
import * as svc from '../services/accountsService.js'
import * as months from '../services/monthService.js'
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

// ── Bank ──
const accountName = z.string().trim().min(2, 'Enter a name.').max(60).refine((v) => !/\d{6,}/.test(v.replace(/[\s-]/g, '')), 'Use a name such as "HDFC main", not the account number.')
const bankLine = z.object({
  day: z.iso.date('A day in this file could not be read.'),
  direction: z.enum(['IN', 'OUT']),
  amount: z.number().positive().max(100000000).transform((v) => Math.round(v * 100) / 100),
  refs: z.array(z.string().max(40)).max(8),
}).strict()
router.get('/bank', validateQuery(z.object({ month, propertyId, accountId: objectId.optional(), show: z.enum(bank.SHOWS).optional() })), handle((req) => bank.getBank({ user: req.user, ...req.validatedQuery })))
router.post('/bank/accounts', validate(z.object({ name: accountName }).strict()), handle((req) => bank.addAccount({ user: req.user, ...req.body }), { status: 201, message: 'Bank account added.' }))
router.put('/bank/accounts/:id', byId, validate(z.object({ name: accountName.optional(), active: z.boolean().optional() }).strict()), handle((req) => bank.updateAccount({ user: req.user, accountId: req.params.id, ...req.body }), { message: 'Saved.' }))
router.post('/bank/statements', validate(z.object({ accountId: objectId, lines: z.array(bankLine).min(1, 'This file has no lines.').max(1000, 'Choose a statement of up to 1,000 lines.') }).strict()), handle((req) => bank.saveStatement({ user: req.user, ...req.body }), { status: 201, message: 'Statement read.' }))
router.delete('/bank/statements/:id', byId, handle((req) => bank.removeStatement({ user: req.user, statementId: req.params.id }), { message: 'Statement removed.' }))
router.get('/bank/lines/:id', byId, handle((req) => bank.getLine({ user: req.user, lineId: req.params.id })))
router.post('/bank/lines/:id/link', byId, validate(z.object({ keys: z.array(z.string().max(80)).min(1).max(20) }).strict()), handle((req) => bank.linkLine({ user: req.user, lineId: req.params.id, ...req.body }), { message: 'Matched.' }))
router.post('/bank/lines/:id/explain', byId, validate(z.object({ reason: z.string().max(30), note: z.string().trim().max(200).optional() }).strict()
  .refine((b) => b.reason !== 'OTHER' || (b.note || '').length >= 3, { path: ['note'], message: 'Write what it was.' })), handle((req) => bank.explainLine({ user: req.user, lineId: req.params.id, ...req.body }), { message: 'Saved.' }))
router.post('/bank/lines/:id/reset', byId, handle((req) => bank.resetLine({ user: req.user, lineId: req.params.id }), { message: 'Taken back.' }))

const byMonth = validateParams(z.object({ month: month.unwrap() }))
const moved = (note) => validate(z.object({ propertyIds: z.array(objectId).min(1).max(100), note }).strict())
const step = (path, run, note, message) => router.post(`/months/:month/${path}`, byMonth, moved(note), handle((req) => run({ user: req.user, month: req.params.month, ...req.body }), { message }))
const maybeNote = z.string().trim().max(500).optional()
router.get('/months', validateQuery(z.object({ month, propertyId })), handle((req) => months.listMonth({ user: req.user, ...req.validatedQuery })))
router.get('/months/:month/export', byMonth, validateQuery(z.object({ propertyId })), handle((req) => months.exportMonth({ user: req.user, month: req.params.month, ...req.validatedQuery })))
router.get('/months/:month/:propertyId', validateParams(z.object({ month: month.unwrap(), propertyId: objectId })), handle((req) => months.getMonth({ user: req.user, ...req.params })))
step('send', months.sendMonth, maybeNote, 'Sent to the owner.')
step('take-back', months.takeBackMonth, maybeNote, 'Taken back.')
step('approve', months.approveMonth, maybeNote, 'Month closed.')
step('send-back', months.sendBackMonth, text, 'Sent back.')
step('reopen', months.reopenMonth, text, 'Opened again.')

router.get('/questions', validateQuery(z.object({ status: z.enum(['OPEN', 'ANSWERED', 'CLOSED']).optional() })), handle((req) => svc.listQuestions({ user: req.user, ...req.validatedQuery })))
router.post('/questions', validate(z.object({ kind: z.enum(['EXPENSE', 'CASH', 'BANK', 'OTHER']), expenseId: objectId.optional(), lineId: objectId.optional(), userId: objectId.optional(), propertyId, text }).strict()
  .refine((b) => b.kind !== 'EXPENSE' || b.expenseId, { path: ['expenseId'], message: 'Choose the expense.' })
  .refine((b) => b.kind !== 'BANK' || b.lineId, { path: ['lineId'], message: 'Choose the bank line.' })),
  handle((req) => svc.askQuestion({ user: req.user, ...req.body }), { status: 201, message: 'Question sent.' }))
router.post('/questions/:id/answer', byId, validate(z.object({ text }).strict()), handle((req) => svc.answerQuestion({ user: req.user, questionId: req.params.id, ...req.body }), { message: 'Sent.' }))
router.post('/questions/:id/close', byId, handle((req) => svc.closeQuestion({ user: req.user, questionId: req.params.id }), { message: 'Settled.' }))

export default router
