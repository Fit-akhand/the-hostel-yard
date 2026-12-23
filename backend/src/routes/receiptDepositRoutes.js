import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { validate } from '../middlewares/validateMiddleware.js'
import { getReceipt } from '../services/receiptService.js'
import * as deposits from '../services/depositService.js'
import { addDepositProof, getDepositProof } from '../services/depositProofService.js'
import { approveSecurityAdjust, declineSecurityAdjust, listSecurityAdjustRequests } from '../services/securityAdjustService.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { sendKycFile } from '../services/kycStorage.js'

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id')
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const send = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data })
const wrap = (fn) => async (req, res, next) => { try { await fn(req, res) } catch (error) { next(error) } }

export const receiptRouter = express.Router()
receiptRouter.get('/:paymentId', protect, wrap(async (req, res) => {
  if (!id.safeParse(req.params.paymentId).success) return res.status(400).json({ success: false, message: 'Invalid payment id.' })
  send(res, { receipt: await getReceipt({ user: req.user, paymentId: req.params.paymentId }) })
}))

// `amount` is what has come so far; 0 is allowed while the agreed security is still to come.
const depositBody = z.object({
  amount: z.number().int().min(0).max(10_000_000),
  agreedAmount: z.number().int().min(1).max(10_000_000).optional().nullable(),
  receivedOn: dateText,
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).default('CASH'),
  notes: z.string().trim().max(300).optional().nullable(),
}).strict()
  .refine((d) => d.amount > 0 || d.agreedAmount, { path: ['amount'], message: 'Enter the security received, or the full security that is still to come.' })
  .refine((d) => !d.agreedAmount || d.agreedAmount >= d.amount, { path: ['agreedAmount'], message: 'The full security cannot be less than what was received.' })
const deductions = z.array(z.object({ reason: z.string().trim().min(2).max(200), amount: z.number().int().min(1).max(10_000_000) })).max(20)
const settleBody = z.object({
  deductions: deductions.default([]),
  keepSecurity: z.boolean().optional(),
  refundMethod: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).optional(),
  settledOn: dateText.optional(),
}).strict()

export const depositRouter = express.Router()
depositRouter.use(protect)
depositRouter.get('/', wrap(async (req, res) => send(res, { deposits: await deposits.listDeposits({ user: req.user, propertyId: req.query.propertyId }) })))
depositRouter.get('/tenant/:tenantId', wrap(async (req, res) => send(res, { deposit: await deposits.getTenantDeposit({ user: req.user, tenantId: req.params.tenantId }) })))
// Residents who are leaving and ask for their security to be adjusted.
depositRouter.get('/adjust-requests', wrap(async (req, res) => send(res, await listSecurityAdjustRequests({ user: req.user, propertyId: req.query.propertyId }))))
depositRouter.post('/adjust-requests/:id/approve', validate(z.object({ deductions: deductions.default([]), refundMethod: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).optional(), keepSecurity: z.boolean().optional() }).strict()), wrap(async (req, res) => {
  if (!id.safeParse(req.params.id).success) return res.status(400).json({ success: false, message: 'Invalid id.' })
  send(res, await approveSecurityAdjust({ user: req.user, id: req.params.id, ...req.body }), 'Security adjusted.')
}))
depositRouter.post('/adjust-requests/:id/decline', validate(z.object({ reason: z.string().trim().min(3).max(300) }).strict()), wrap(async (req, res) => {
  if (!id.safeParse(req.params.id).success) return res.status(400).json({ success: false, message: 'Invalid id.' })
  send(res, await declineSecurityAdjust({ user: req.user, id: req.params.id, reason: req.body.reason }), 'Answer sent.')
}))
depositRouter.post('/tenant/:tenantId/proof', kycUpload, wrap(async (req, res) => {
  if (!id.safeParse(req.params.tenantId).success) return res.status(400).json({ success: false, message: 'Invalid id.' })
  send(res, await addDepositProof({ user: req.user, tenantId: req.params.tenantId, file: req.file }), 'Photo attached.', 201)
}))
depositRouter.get('/tenant/:tenantId/proof', wrap(async (req, res) => {
  if (!id.safeParse(req.params.tenantId).success) return res.status(400).json({ success: false, message: 'Invalid id.' })
  await sendKycFile(res, await getDepositProof({ user: req.user, tenantId: req.params.tenantId }))
}))
depositRouter.put('/tenant/:tenantId', validate(depositBody), wrap(async (req, res) => send(res, { deposit: await deposits.saveDeposit({ user: req.user, tenantId: req.params.tenantId, data: req.body }) }, 'Deposit saved.')))
// A preview changes nothing, so it is a GET (the demo guests, who are read-only, can use it too).
depositRouter.get('/tenant/:tenantId/preview', wrap(async (req, res) => {
  let raw = []
  try { raw = req.query.deductions ? JSON.parse(String(req.query.deductions)) : [] } catch { /* handled by validation below */ }
  const parsed = deductions.safeParse(raw)
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Invalid deductions.' })
  send(res, await deposits.previewSettlement({ user: req.user, tenantId: req.params.tenantId, deductions: parsed.data, keepSecurity: req.query.keepSecurity === 'true' }))
}))
depositRouter.post('/tenant/:tenantId/settle', validate(settleBody), wrap(async (req, res) => send(res, { deposit: await deposits.settleDeposit({ user: req.user, tenantId: req.params.tenantId, ...req.body }) }, 'Deposit settled.')))
