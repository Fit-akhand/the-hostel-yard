import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// That a statement was read, and which days it covered. The file itself never reaches the server.
const bankStatementSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true },
    account: { type: ObjectId, ref: 'BankAccount', required: true },
    from: { type: String, required: true }, // YYYY-MM-DD
    to: { type: String, required: true },
    lines: { type: Number, required: true },
    by: { type: ObjectId, ref: 'User', required: true },
    byName: { type: String, default: '' },
  },
  { timestamps: true }
)

bankStatementSchema.index({ organization: 1, account: 1, from: -1 })

export default mongoose.model('BankStatement', bankStatementSchema)
