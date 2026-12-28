import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// A bank account whose statement is matched. Only a name to tell them apart: never the account number.
const bankAccountSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    active: { type: Boolean, default: true },
    createdBy: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
)

export default mongoose.model('BankAccount', bankAccountSchema)
