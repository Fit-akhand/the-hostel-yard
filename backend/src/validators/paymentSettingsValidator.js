import { z } from 'zod'

const objectIdRegex =
  /^[0-9a-fA-F]{24}$/

export const propertyIdParamSchema =
  z.object({
    propertyId: z
      .string()
      .regex(
        objectIdRegex,
        'Invalid property ID'
      ),
  })

// A box left empty means "no value".
const blankToNull = (schema) => z.preprocess((value) => (typeof value === 'string' && !value.trim() ? null : value), schema.nullable())

// name@bank, as shown in every UPI app.
const upiId = blankToNull(z.string().trim().max(100).regex(/^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/, 'Enter a UPI ID like name@bank.'))
const accountName = blankToNull(z.string().trim().max(150))
// A link to a QR picture; it must be a secure web address.
const qrImageUrl = blankToNull(z.string().trim().max(1000, 'QR image URL cannot exceed 1000 characters').url('Enter the full link to the QR picture.').startsWith('https://', 'The QR picture link must start with https://'))

// All four are needed together, or none (null removes the bank account).
export const bankSchema = z
  .object({
    holder: z.string().trim().min(2, 'Enter the account holder name.').max(100),
    accountNumber: z.string().transform((v) => v.replace(/\s/g, '')).pipe(z.string().regex(/^\d{9,18}$/, 'The account number has 9 to 18 digits.')),
    ifsc: z.string().transform((v) => v.trim().toUpperCase()).pipe(z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC is 11 characters: 4 letters, a zero, then 6 letters or digits.')),
    bankName: z.string().trim().min(2, 'Enter the bank name.').max(100),
  })
  .strict()
  .nullable()

const fields = {
  upiId: upiId.optional(),
  accountName: accountName.optional(),
  qrImageUrl: qrImageUrl.optional(),
  bank: bankSchema.optional(),
  paymentInstructions: z
    .string()
    .trim()
    .max(500, 'Payment instructions cannot exceed 500 characters')
    .optional(),
  isEnabled: z.boolean().optional(),
}

export const createPaymentSettingsSchema = z
  .object(fields)
  .strict()
  .refine((data) => data.upiId || data.qrImageUrl || data.bank, { message: 'Add a UPI ID, a QR picture or a bank account.' })

export const updatePaymentSettingsSchema = z.object(fields).strict()
