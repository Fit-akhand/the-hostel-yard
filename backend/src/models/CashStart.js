import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// The day from which one manager's cash is counted, and what they already held when that day began.
const cashStartSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    user: { type: ObjectId, ref: 'User', required: true, unique: true },
    from: { type: String, required: true }, // YYYY-MM-DD
    amount: { type: Number, required: true, min: 0, default: 0 },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: '' },
  },
  { timestamps: true }
)

export default mongoose.model('CashStart', cashStartSchema)
