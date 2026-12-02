import mongoose from 'mongoose'

export const ADVANCE_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']

const money = { type: Number, min: 0, default: 0 }
const person = { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, byName: { type: String, default: '' }, at: { type: Date, default: Date.now } }

// Rent taken before it is due. It pays unpaid months, oldest first, and each new month as it is raised.
// What is left = amount − used − refunded.
const advanceRentSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    amount: { type: Number, required: true, min: 1 },
    method: { type: String, enum: ADVANCE_METHODS, required: true },
    receivedOn: { type: Date, required: true },
    // Transaction or slip number.
    reference: { type: String, trim: true, maxlength: 60, default: null },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    // The month this advance is for. It pays that month's rent first, then later months, never older ones.
    forMonth: { type: String, match: /^\d{4}-\d{2}$/, default: null },
    // Every time the entry was put right: who, when, and what it was before.
    edits: [{ _id: false, at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }],
    receiptNumber: { type: String, required: true },
    takenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    takenByName: { type: String, default: '' },
    status: { type: String, enum: ['ACTIVE', 'CANCELLED'], default: 'ACTIVE' },
    used: money,
    refunded: money,
    applications: [{
      _id: false,
      due: { type: mongoose.Schema.Types.ObjectId, ref: 'RentDue', required: true },
      billingMonth: { type: String, required: true },
      amount: { type: Number, required: true },
      payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true },
      at: { type: Date, default: Date.now },
    }],
    refunds: [{
      _id: false,
      amount: { type: Number, required: true },
      method: { type: String, enum: ADVANCE_METHODS, required: true },
      reference: { type: String, trim: true, maxlength: 60, default: null },
      note: { type: String, trim: true, maxlength: 300, default: '' },
      ...person,
    }],
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledByName: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, maxlength: 300, default: null },
  },
  { timestamps: true }
)

advanceRentSchema.index({ organization: 1, property: 1, receivedOn: -1 })

export default mongoose.models.AdvanceRent || mongoose.model('AdvanceRent', advanceRentSchema)
