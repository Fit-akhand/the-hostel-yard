import mongoose from 'mongoose'

const paymentSchema = new mongoose.Schema(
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

    rentDue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RentDue',
      required: true,
      index: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 1,
    },

    method: {
      type: String,
      enum: ['CASH', 'UPI', 'ONLINE', 'BANK_TRANSFER', 'ADVANCE'],
      required: true,
    },

    status: {
      type: String,
      enum: [
        'PENDING',
        'VERIFIED',
        'REJECTED',
      ],
      default: 'PENDING',
      index: true,
    },

    // An optional photo of the payment. Read only through the signed-in route that checks who is asking.
    proof: {
      type: new mongoose.Schema({
        storage: { type: String, enum: ['cloudinary', 'database'], required: true },
        publicId: String,
        resourceType: String,
        format: String,
        fileId: mongoose.Schema.Types.ObjectId,
        mimeType: String,
        bytes: Number,
        uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        uploadedAt: Date,
      }, { _id: false }),
      default: undefined,
      select: false,
    },
    hasProof: {
      type: Boolean,
      default: false,
    },

    // Every time a wrong entry was put right: what it was, what it became, who did it and why.
    corrections: {
      type: [new mongoose.Schema({
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        byName: String,
        reason: { type: String, trim: true, maxlength: 200 },
        removed: { type: Boolean, default: false },
        from: { type: mongoose.Schema.Types.Mixed },
        to: { type: mongoose.Schema.Types.Mixed },
      }, { _id: false })],
      default: undefined,
    },

    // Issued when the payment is verified, e.g. THY-2026-000123.
    receiptNumber: {
      type: String,
      default: null,
    },

    transactionReference: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },

    // Sent by the form, the same on every retry, so one payment is never saved twice.
    idempotencyKey: {
      type: String,
      select: false,
    },

    paymentDate: {
      type: Date,
      required: true,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    verifiedAt: {
      type: Date,
      default: null,
    },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    rejectedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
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

paymentSchema.index({
  organization: 1,
  property: 1,
  tenant: 1,
})

paymentSchema.index(
  { organization: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
)

paymentSchema.index({
  rentDue: 1,
  status: 1,
})

// Reports and the dashboard read payments by the day they came in.
paymentSchema.index({ organization: 1, property: 1, paymentDate: -1 })
// The payments list, newest first.
paymentSchema.index({ organization: 1, createdAt: -1 })

const Payment = mongoose.model(
  'Payment',
  paymentSchema
)

export default Payment