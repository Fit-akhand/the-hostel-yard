import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// The accountant counted a manager's cash. What the app said at that moment is kept beside it. A count changes
// nothing in the cash book.
const cashCountSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    day: { type: String, required: true }, // YYYY-MM-DD
    expected: { type: Number, required: true },
    waiting: { type: Number, default: 0 }, // part of `expected`, said to be with the owner but not confirmed
    counted: { type: Number, required: true, min: 0 },
    note: { type: String, trim: true, maxlength: 200, default: '' },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: '' },
  },
  { timestamps: true }
)

cashCountSchema.index({ organization: 1, user: 1, createdAt: -1 })

export default mongoose.model('CashCount', cashCountSchema)
