import { z } from 'zod'

const objectId = z
  .string()
  .regex(
    /^[0-9a-fA-F]{24}$/,
    'Invalid ID'
  )

export const allocationIdParamSchema =
  z.object({
    allocationId: objectId,
  })

export const createAllocationSchema =
  z.object({
    tenantId: objectId,

    bedId: objectId,

    startDate: z.coerce.date({
      message: 'Enter a valid start date',
    }),

    notes: z
      .string()
      .trim()
      .max(
        500,
        'Notes cannot exceed 500 characters'
      )
      .optional()
      .or(z.literal('')),
  })

export const endAllocationSchema =
  z.object({
    endDate: z.coerce.date({
      message: 'Enter a valid end date',
    }),
  })

export const shiftAllocationSchema =
  z.object({
    tenantId: objectId,

    bedId: objectId,

    date: z.coerce.date({
      message: 'Enter a valid shifting date',
    }),
  })

const ymd = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Enter a valid date.')
const ym = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a valid month.')

// Rows of an Excel sheet, as they were typed. Mistakes inside a row are answered per row, not here.
const cell = z.union([z.string().max(200), z.number()]).nullable().optional()
export const importResidentsSchema = z.object({
  propertyId: objectId,
  rows: z.array(z.object({
    line: z.number().int().min(1).max(100000),
    room: cell, bed: cell, name: cell, phone: cell, gender: cell, moveInDate: cell, monthlyRent: cell, cycle: cell, billsFrom: cell,
    security: cell, securityAgreed: cell, securityOn: cell, securityMethod: cell,
  }).strict()).min(1, 'The sheet has no residents.').max(300, 'Add up to 300 residents at a time.'),
}).strict()

// A person who already lives in the property: their bed, rent cycle, rent, security and the date they shifted in.
export const addExistingResidentSchema = z.object({
  bedId: objectId,
  name: z.string().trim().min(2, 'Enter the resident’s name.').max(100),
  phone: z.string().trim().min(10, 'Enter a 10-digit mobile number.').max(15),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  moveInDate: ymd,
  cycle: z.enum(['1-7', '15-20'], { message: 'Choose the rent cycle.' }).optional(),
  monthlyRent: z.coerce.number().min(1, 'Enter the monthly rent.').max(1000000),
  billsFrom: ym.optional(),
  // Only when the resident has an agreement: everything the agreement needs.
  agreement: z.object({
    fatherName: z.string().trim().min(2).max(100),
    motherName: z.string().trim().min(2).max(100),
    permanentAddress: z.string().trim().min(5).max(400),
    idType: z.enum(['AADHAAR', 'PAN', 'DRIVING_LICENCE', 'PASSPORT', 'VOTER_ID', 'OTHER']),
    idLast4: z.string().trim().min(1).max(4),
    agreementMonths: z.coerce.number().int().min(1).max(60),
    lockInMonths: z.coerce.number().int().min(0).max(60),
  }).strict().nullable().optional(),
  security: z.object({
    amount: z.coerce.number().min(1, 'Enter the security amount.').max(10000000),
    // The full security agreed, when only part of it has been paid so far.
    agreed: z.coerce.number().min(1).max(10000000).optional(),
    receivedOn: ymd,
    method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']),
    reference: z.string().trim().max(100).optional(),
  }).strict().nullable().optional(),
}).strict()
