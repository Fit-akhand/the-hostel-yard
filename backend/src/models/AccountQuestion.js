import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// A question from the accountant about an expense, a manager's cash, a bank line, or something that is not in the app.
// OPEN waits for the manager or owner, ANSWERED waits for the accountant, CLOSED is settled.
const accountQuestionSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    property: { type: ObjectId, ref: 'Property', default: null },
    kind: { type: String, enum: ['EXPENSE', 'CASH', 'BANK', 'OTHER'], required: true },
    entry: { type: ObjectId, default: null }, // the expense or the bank line
    about: { type: String, trim: true, maxlength: 200, default: '' },
    // The manager who should answer. Null: the owner.
    to: { type: ObjectId, ref: 'User', default: null },
    toName: { type: String, default: '' },
    status: { type: String, enum: ['OPEN', 'ANSWERED', 'CLOSED'], default: 'OPEN' },
    askedBy: { type: ObjectId, ref: 'User', required: true },
    askedByName: { type: String, default: '' },
    messages: [
      {
        by: { type: ObjectId, ref: 'User', required: true },
        byName: { type: String, default: '' },
        text: { type: String, required: true, trim: true, maxlength: 500 },
        at: { type: Date, default: Date.now },
      },
    ],
    closedByName: { type: String, default: '' },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

accountQuestionSchema.index({ organization: 1, status: 1, updatedAt: -1 })
accountQuestionSchema.index({ kind: 1, entry: 1 })

export default mongoose.model('AccountQuestion', accountQuestionSchema)
