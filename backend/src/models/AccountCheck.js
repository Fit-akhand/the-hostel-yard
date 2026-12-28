import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// "This entry is right", said by the accountant. `version` is what the entry looked like then: when the entry
// changes, the two no longer agree and it has to be checked again.
const accountCheckSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    kind: { type: String, enum: ['EXPENSE'], required: true },
    entry: { type: ObjectId, required: true },
    version: { type: String, required: true },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  }
)

accountCheckSchema.index({ kind: 1, entry: 1 }, { unique: true })

export default mongoose.model('AccountCheck', accountCheckSchema)
