import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// One month of one property. OPEN is being worked on, SENT waits for the owner, CLOSED is final until the owner
// opens it again. While it is SENT or CLOSED no money entry dated in that month can be added or changed.
const monthCloseSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', required: true },
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    status: { type: String, enum: ['OPEN', 'SENT', 'CLOSED'], default: 'OPEN' },
    // The figures as they were when it was sent.
    figures: { type: mongoose.Schema.Types.Mixed, default: null },
    // What was still open then, so the owner sees what they approve.
    open: { type: [{ _id: false, kind: String, count: Number, amount: Number }], default: [] },
    history: [
      {
        _id: false,
        what: { type: String, enum: ['SENT', 'TAKEN_BACK', 'APPROVED', 'SENT_BACK', 'REOPENED'], required: true },
        by: { type: ObjectId, ref: 'User', required: true },
        byName: { type: String, default: '' },
        note: { type: String, trim: true, maxlength: 500, default: '' },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true, minimize: false }
)

monthCloseSchema.index({ property: 1, month: 1 }, { unique: true })
monthCloseSchema.index({ organization: 1, month: 1 })

export default mongoose.model('MonthClose', monthCloseSchema)
