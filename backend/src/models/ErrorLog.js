import mongoose from 'mongoose'

// A failure on the server, kept for 30 days so the short code a person was shown can be looked up. Only what
// is needed to find the fault: never what was typed, and links lose their secret part (see errorLog.js).
const schema = new mongoose.Schema(
  {
    code: { type: String, required: true, index: true },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    role: { type: String, default: null },
    method: { type: String, maxlength: 10 },
    path: { type: String, maxlength: 200 },
    name: { type: String, maxlength: 80 },
    message: { type: String, maxlength: 300 },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
)
schema.index({ organization: 1, createdAt: -1 })
schema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })

export default mongoose.models.ErrorLog || mongoose.model('ErrorLog', schema)
