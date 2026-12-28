import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// Someone who checks the accounts: who they are, which properties the owner chose for them, and their joining link.
// `user` is set once they have made their password.
const accountantSchema = new mongoose.Schema(
  {
    organization: { type: ObjectId, ref: 'Organization', required: true, index: true },
    user: { type: ObjectId, ref: 'User', default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: null },
    properties: [{ type: ObjectId, ref: 'Property' }],
    status: { type: String, enum: ['INVITED', 'ACTIVE', 'SUSPENDED'], default: 'INVITED' },
    linkHash: { type: String, default: null, select: false, index: true },
    linkExpiresAt: { type: Date, default: null },
    addedBy: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
)

accountantSchema.index({ organization: 1, phone: 1 }, { unique: true })

export default mongoose.model('Accountant', accountantSchema)
