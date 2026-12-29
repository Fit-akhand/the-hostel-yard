import { z } from 'zod'
import { todayInIndia } from '../utils/passRules.js'

// An expense is money already spent, so its date cannot be after today (India time).
const notInFuture = (date) => !date || todayInIndia(date) <= todayInIndia()
const FUTURE = { message: 'The expense date cannot be after today.' }

// --------------------------------------------------
// EXPENSE ID
// --------------------------------------------------

export const expenseIdParamSchema = z.object({
  expenseId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid expense ID'
    ),
})

// --------------------------------------------------
// PROPERTY ID
// --------------------------------------------------

export const propertyIdParamSchema = z.object({
  propertyId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid property ID'
    ),
})

// The employee a Salary expense is for, from GET /expenses/employees.
const salaryMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose the month of the salary.').nullable().optional()
const employeeId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Choose the employee.').nullable().optional()

// Who paid: a key from GET /expenses/payers.
const paidBy = z.string().trim().max(60).nullable().optional()
const reference = z.string().trim().max(100, 'Keep the transaction number under 100 characters.').nullable().optional()

// --------------------------------------------------
// CREATE EXPENSE
// --------------------------------------------------

export const createExpenseSchema = z.object({
  propertyId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid property ID'
    ),

  category: z.enum([
    'ELECTRICITY',
    'WIFI',
    'VEGETABLES',
    'MILK',
    'GAS',
    'GROCERY',
    'MAINTENANCE',
    'SALARY',
    'CLEANING',
    'OTHER',
  ], {
    message: 'Invalid expense category',
  }),

  otherType: z.string().trim().max(120, 'Keep “What type” under 120 characters.').optional().nullable(),

  amount: z
    .number()
    .positive(
      'Expense amount must be greater than 0'
    ),

  paymentMethod: z.enum([
    'CASH',
    'UPI',
    'BANK_TRANSFER',
    'CARD',
    'OTHER',
  ], {
    message: 'Invalid payment method',
  }),

  expenseDate: z.coerce.date().refine(notInFuture, FUTURE),

  paidTo: z.string().trim().max(120, 'Keep “Paid to” under 120 characters.').optional().nullable(),

  employeeId,
  salaryMonth,
  paidBy,
  reference,

  description: z
    .string()
    .trim()
    .max(
      500,
      'Description cannot exceed 500 characters'
    )
    .optional()
    .nullable(),

  receiptUrl: z
    .string()
    .trim()
    .max(
      1000,
      'Receipt URL cannot exceed 1000 characters'
    )
    .optional()
    .nullable(),
})

// --------------------------------------------------
// UPDATE EXPENSE
// --------------------------------------------------

export const updateExpenseSchema = z
  .object({
    category: z
      .enum([
        'ELECTRICITY',
        'WATER',
        'INTERNET',
        'WIFI',
        'FOOD',
        'VEGETABLES',
        'MILK',
        'GAS',
        'GROCERY',
        'MAINTENANCE',
        'SALARY',
        'CLEANING',
        'SUPPLIES',
        'TAX',
        'MARKETING',
        'OTHER',
      ], {
        message: 'Invalid expense category',
      })
      .optional(),

    otherType: z.string().trim().max(120, 'Keep “What type” under 120 characters.').optional().nullable(),

    amount: z
      .number()
      .positive(
        'Expense amount must be greater than 0'
      )
      .optional(),

    paymentMethod: z
      .enum([
        'CASH',
        'UPI',
        'BANK_TRANSFER',
        'CARD',
        'OTHER',
      ], {
        message: 'Invalid payment method',
      })
      .optional(),

    expenseDate: z.coerce.date().refine(notInFuture, FUTURE).optional(),

    paidTo: z.string().trim().max(120, 'Keep “Paid to” under 120 characters.').optional().nullable(),

    employeeId,
  salaryMonth,
    paidBy,
    reference,

    description: z
      .string()
      .trim()
      .max(
        500,
        'Description cannot exceed 500 characters'
      )
      .optional()
      .nullable(),

    receiptUrl: z
      .string()
      .trim()
      .max(
        1000,
        'Receipt URL cannot exceed 1000 characters'
      )
      .optional()
      .nullable(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    {
      message:
        'At least one field is required to update the expense.',
    }
  )

// --------------------------------------------------
// VOID EXPENSE
// --------------------------------------------------

export const voidExpenseSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(
      1,
      'Void reason is required'
    )
    .max(
      500,
      'Void reason cannot exceed 500 characters'
    ),
})

// --------------------------------------------------
// EXPENSE LIST QUERY
// --------------------------------------------------

export const expenseListQuerySchema = z.object({
  propertyId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid property ID'
    )
    .optional(),

  category: z
    .enum([
      'ELECTRICITY',
      'WATER',
      'INTERNET',
      'WIFI',
      'FOOD',
      'VEGETABLES',
      'MILK',
      'GAS',
      'GROCERY',
      'MAINTENANCE',
      'SALARY',
      'CLEANING',
      'SUPPLIES',
      'TAX',
      'MARKETING',
      'OTHER',
    ])
    .optional(),

  paymentMethod: z
    .enum([
      'CASH',
      'UPI',
      'BANK_TRANSFER',
      'CARD',
      'OTHER',
    ])
    .optional(),

  status: z
    .enum([
      'ACTIVE',
      'VOIDED',
    ])
    .optional(),

  // A name from GET /expenses/payer-names, or NONE for entries without one.
  paidBy: z.string().trim().max(120).optional(),

  startDate: z.coerce.date().optional(),

  endDate: z.coerce.date().optional(),
})