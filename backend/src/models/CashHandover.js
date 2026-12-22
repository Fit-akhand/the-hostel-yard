import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// Cash a manager gave to the owner. It leaves the manager's hands only once the owner says it was received.
const cashHandoverSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true, min: 1 },
    day: { type: String, required: true }, // YYYY-MM-DD
    note: { type: String, trim: true, maxlength: 200, default: '' },
    status: { type: String, enum: ['WAITING', 'CONFIRMED', 'REFUSED', 'CANCELLED'], default: 'WAITING' },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: '' },
    answeredBy: { type: ObjectId, ref: 'User', default: null },
    answeredByName: { type: String, default: '' },
    answeredAt: { type: Date, default: null },
    reason: { type: String, trim: true, maxlength: 200, default: '' },
  },
  { timestamps: true }
)
cashHandoverSchema.index({ organization: 1, user: 1, day: -1 })
cashHandoverSchema.index({ organization: 1, status: 1 })

export default mongoose.model('CashHandover', cashHandoverSchema)
