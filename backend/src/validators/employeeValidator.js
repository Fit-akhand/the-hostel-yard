import { z } from 'zod'
import { ATTENDANCE_STATUSES } from '../models/Attendance.js'

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
const monthText = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use the format YYYY-MM')
const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id')

const text = (max) => z.string().trim().max(max).nullable().optional()

const employeeBody = {
  propertyId: id,
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(20).optional().nullable(),
  designation: z.string().trim().min(2).max(60),
  payType: z.enum(['MONTHLY', 'DAILY']).default('MONTHLY'),
  salary: z.number().min(0).max(10_000_000).nullable(), // null: not confirmed yet
  weeklyOff: z.number().int().min(0).max(6).nullable().optional(),
  joinDate: dateText,
  address: text(300), dateOfBirth: dateText.nullable().optional(), emergencyName: text(100), emergencyPhone: text(20), notes: text(500),
  idType: z.enum(['AADHAAR', 'PAN', 'DRIVING_LICENCE', 'PASSPORT', 'VOTER_ID', 'OTHER']).nullable().optional(),
  idNumber: z.string().trim().min(4, 'Write the full ID number.').max(30).optional(),
}

const checkId = (data) => !(data.idType === 'AADHAAR' && data.idNumber) || data.idNumber.replace(/\D/g, '').length === 12
const BAD_ID = { path: ['idNumber'], message: 'An Aadhaar number has 12 digits.' }
const salaryDue = z.number().min(0).max(10_000_000).nullable().optional()
// Someone who has already left can be added too, so that their last salary can be paid.
export const createEmployeeSchema = z.object({ ...employeeBody, leftDate: dateText.optional(), salaryDue }).strict().refine(checkId, BAD_ID)
  .refine((d) => !d.leftDate || d.leftDate >= d.joinDate, { path: ['leftDate'], message: 'The leaving date is before the joining date.' })
export const updateEmployeeSchema = z.object({ ...employeeBody, payType: z.enum(['MONTHLY', 'DAILY']) }).partial().strict().refine(checkId, BAD_ID)
export const documentBodySchema = z.object({ kind: z.enum(['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN', 'POLICE', 'OTHER']), label: text(60) })
export const documentParamSchema = z.object({ id, documentId: id })

export const employeeStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'LEFT']),
  leftDate: dateText.optional(),
  salaryDue,
}).strict()

export const employeeListQuerySchema = z.object({
  propertyId: id.optional(),
  status: z.enum(['ACTIVE', 'LEFT']).optional(),
})

export const attendanceSheetQuerySchema = z.object({ propertyId: id.optional(), date: dateText })

export const saveAttendanceSchema = z.object({
  propertyId: id.optional(),
  date: dateText,
  entries: z.array(z.object({
    employeeId: id,
    status: z.enum(ATTENDANCE_STATUSES).nullable(),
    note: z.string().trim().max(200).optional().nullable(),
  })).min(1).max(500),
}).strict()

export const salariesDueQuerySchema = z.object({ propertyId: id.optional() })
export const attendanceRegisterQuerySchema = z.object({ propertyId: id.optional(), month: monthText })
export const monthAttendanceQuerySchema = z.object({ employeeId: id, month: monthText })

export const createAdjustmentSchema = z.object({
  employeeId: id,
  type: z.enum(['ADVANCE', 'DEDUCTION', 'BONUS']),
  amount: z.number().int().min(1).max(10_000_000),
  reason: z.string().trim().max(200).optional().nullable(),
  date: dateText,
  month: monthText.optional(),
  // How an advance was handed over. Bonuses and deductions are settled with the salary.
  paymentMethod: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).optional(),
  paidBy: z.string().trim().max(60).nullable().optional(), // a key from GET /expenses/payers
}).strict()

export const adjustmentListQuerySchema = z.object({ employeeId: id.optional(), month: monthText.optional(), type: z.enum(['ADVANCE', 'DEDUCTION', 'BONUS']).optional(), propertyId: id.optional() })

export const generatePayrollSchema = z.object({ month: monthText, propertyId: id.optional() }).strict()
export const payrollListQuerySchema = z.object({ month: monthText, propertyId: id.optional() })

export const payPayrollSchema = z.object({
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']),
  reference: z.string().trim().max(100).optional().nullable(),
  paidBy: z.string().trim().max(60).nullable().optional(), // a key from GET /expenses/payers
  paidOn: dateText.optional(),
}).strict()

export const idParamSchema = z.object({ id })
