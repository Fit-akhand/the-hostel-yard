import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// One line of a bank statement: the day, the amount and its transaction numbers. Whether it is in the app is
// worked out each time it is shown, so a payment entered later clears its line by itself. Only what a person
// decided is kept: the entries they chose, or why the line is not in the app.
const bankLineSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    account: { type: ObjectId, ref: 'BankAccount', required: true },
    // The statements it was on. Overlapping files give one line, and it goes when the last of them is removed.
    statements: { type: [ObjectId], default: [] },
    day: { type: String, required: true }, // YYYY-MM-DD
    direction: { type: String, enum: ['IN', 'OUT'], required: true },
    amount: { type: Number, required: true, min: 0.01 },
    // Tells apart lines of the same day and amount.
    n: { type: Number, required: true },
    refs: { type: [String], default: [] },

    links: { type: [String], default: [] },
    reason: { type: String, default: null },
    note: { type: String, trim: true, maxlength: 200, default: '' },
    byName: { type: String, default: '' },
    at: { type: Date, default: null },
  },
  { timestamps: true }
)

bankLineSchema.index({ account: 1, day: 1, direction: 1, amount: 1, n: 1 }, { unique: true })
bankLineSchema.index({ organization: 1, day: 1 })

export default mongoose.model('BankLine', bankLineSchema)
