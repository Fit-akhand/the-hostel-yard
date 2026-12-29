import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// One day of one property, closed by its manager. It locks nothing: what changes later is shown as changed.
const dayCloseSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    day: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/ },
    // The figures as they were when it was closed.
    figures: { type: mongoose.Schema.Types.Mixed, required: true },
    // Payments that were still waiting to be verified then.
    waiting: { count: { type: Number, default: 0 }, amount: { type: Number, default: 0 } },
    // The closing manager's own cash, over all their properties. Null when their cash is not counted in the app.
    cash: { type: { _id: false, expected: Number, counted: Number, reason: { type: String, trim: true, maxlength: 300, default: '' } }, default: null },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: '' },
    at: { type: Date, default: Date.now },
    // Goes up each time the day is closed again, so two people cannot overwrite each other.
    times: { type: Number, default: 1 },
    history: [{ _id: false, byName: String, at: Date, in: Number, spent: Number, expected: Number, counted: Number, reason: String, note: String }],
  },
  { timestamps: true }
)

dayCloseSchema.index({ property: 1, day: 1 }, { unique: true })
dayCloseSchema.index({ organization: 1, by: 1, day: 1 })

export default mongoose.model('DayClose', dayCloseSchema)
