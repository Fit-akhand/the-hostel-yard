import mongoose from 'mongoose'

export const EXTENSION_STATUSES = ['WAITING', 'RENEWING', 'DONE', 'DECLINED', 'WITHDRAWN']

// A resident asking to stay longer. `open` is true while it still needs an answer or signatures.
const extensionRequestSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    months: { type: Number, required: true, min: 1, max: 60 },
    message: { type: String, trim: true, maxlength: 500, default: '' },
    status: { type: String, enum: EXTENSION_STATUSES, default: 'WAITING' },
    open: { type: Boolean, default: true },
    // The renewal agreement made for this request.
    document: { type: mongoose.Schema.Types.ObjectId, ref: 'SignedDocument', default: null },
    reason: { type: String, trim: true, maxlength: 300, default: null },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedByName: { type: String, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// One waiting request per resident.
extensionRequestSchema.index({ tenant: 1 }, { unique: true, partialFilterExpression: { open: true } })

export default mongoose.models.ExtensionRequest || mongoose.model('ExtensionRequest', extensionRequestSchema)
