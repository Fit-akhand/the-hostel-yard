import mongoose from 'mongoose'

// A resident asks for their account to be deleted. The owner answers once they have moved out.
// `open` is true while the owner still has to answer.
const schema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', default: null },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    message: { type: String, trim: true, maxlength: 500, default: '' },
    status: { type: String, enum: ['WAITING', 'DONE', 'DECLINED', 'WITHDRAWN'], default: 'WAITING' },
    open: { type: Boolean, default: true },
    reason: { type: String, trim: true, maxlength: 300, default: null },
    filesDeleted: { type: Boolean, default: false },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// One waiting request per resident.
schema.index({ tenant: 1 }, { unique: true, partialFilterExpression: { open: true } })

export default mongoose.models.AccountDeletionRequest || mongoose.model('AccountDeletionRequest', schema)
