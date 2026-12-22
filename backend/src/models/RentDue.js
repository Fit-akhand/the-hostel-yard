import mongoose from 'mongoose'

const rentDueSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },

    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Property',
      required: true,
      index: true,
    },

    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },

    allocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BedAllocation',
      required: true,
      index: true,
    },

    rentPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RentPlan',
      required: true,
      index: true,
    },

    billingMonth: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },

    dueDate: {
      type: Date,
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    // Discounts and corrections, each with the reason. `amount` is what is asked now; this is how it got there.
    adjustments: {
      type: [{
        kind: { type: String, enum: ['DISCOUNT', 'ADJUSTMENT'], required: true },
        change: { type: Number, required: true },
        note: { type: String, trim: true, maxlength: 300, required: true },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        byName: { type: String, default: '' },
        at: { type: Date, default: Date.now },
      }],
      default: [],
    },

    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    status: {
      type: String,
      enum: [
        'PENDING',
        'PARTIAL',
        'PAID',
        'OVERDUE',
        'CANCELLED',
      ],
      default: 'PENDING',
    },

    // Late fee already added to `amount` by the daily job (so amount = rent + lateFee).
    lateFee: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Amounts taken off this month's rent, such as a referral reward. `amount` is already reduced.
    credits: [
      {
        amount: { type: Number, required: true, min: 1 },
        reason: { type: String, trim: true, maxlength: 200 },
        enquiry: { type: mongoose.Schema.Types.ObjectId, ref: 'Enquiry', default: null },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: null },
        at: { type: Date, default: Date.now },
      },
    ],
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
  },
  {
    timestamps: true,
  }
)

rentDueSchema.index(
  {
    organization: 1,
    tenant: 1,
    billingMonth: 1,
  },
  {
    unique: true,
  }
)

rentDueSchema.index({
  organization: 1,
  property: 1,
  status: 1,
})

rentDueSchema.index({
  tenant: 1,
  dueDate: 1,
})

// Reports read one month's bills for a set of properties.
rentDueSchema.index({ organization: 1, property: 1, billingMonth: 1 })
// The rent list, newest first.
rentDueSchema.index({ organization: 1, dueDate: -1 })

const RentDue = mongoose.model(
  'RentDue',
  rentDueSchema
)

export default RentDue