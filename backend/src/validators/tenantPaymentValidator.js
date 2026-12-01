import { z } from 'zod'

const objectIdRegex =
  /^[0-9a-fA-F]{24}$/

export const createTenantPaymentSchema =
  z.object({
    rentDueId: z
      .string()
      .regex(
        objectIdRegex,
        'Invalid rent due ID'
      ),

    amount: z
      .number()
      .positive(
        'Payment amount must be greater than zero'
      ),

    method: z
      .enum(['UPI', 'BANK_TRANSFER']),

    // Checked below: the rule depends on how the money was sent.
    transactionReference: z
      .string()
      .trim()
      .toUpperCase(),

    paymentDate: z
      .string()
      .datetime()
      .or(
        z.string().date()
      ),

    notes: z
      .string()
      .trim()
      .max(
        500,
        'Notes cannot exceed 500 characters'
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    // A UPI reference (UTR) is always 12 digits. GPay, PhonePe, Paytm and every bank show the same number.
    // Bank transfers (IMPS, NEFT, RTGS) give 12 to 22 letters and digits.
    const upi = data.method === 'UPI'
    if (!(upi ? /^\d{12}$/ : /^[A-Z0-9]{12,22}$/).test(data.transactionReference)) {
      ctx.addIssue({
        code: 'custom',
        path: ['transactionReference'],
        message: upi ? 'Enter the 12 digit UPI reference number (UTR) from your payment app' : 'Enter the 12 to 22 character reference number of your bank transfer',
      })
    }
  })