import mongoose from 'mongoose'

export const ADJUST_STATUSES = ['WAITING', 'APPROVED', 'DECLINED', 'WITHDRAWN']

// A resident leaving asks for the security to be adjusted: against any rent still due, with the rest refunded.
// `open` is true while the management still has to answer.
const schema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    message: { type: String, trim: true, maxlength: 500, default: '' },
    status: { type: String, enum: ADJUST_STATUSES, default: 'WAITING' },
    open: { type: Boolean, default: true },
    reason: { type: String, trim: true, maxlength: 300, default: null },
    // What the management settled when they said yes.
    result: { rentAdjusted: Number, refundAmount: Number, stillOwed: Number },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedByName: { type: String, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// One waiting request per resident.
schema.index({ tenant: 1 }, { unique: true, partialFilterExpression: { open: true } })

export default mongoose.models.SecurityAdjustRequest || mongoose.model('SecurityAdjustRequest', schema)
