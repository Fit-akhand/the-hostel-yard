import mongoose from 'mongoose'

// One sign-in. The access token lasts minutes; this record lets it be renewed until the sign-in ends (1 day, or
// 15 days when asked). Only fingerprints of refresh tokens are stored.
const sessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true },
    // Fingerprints already exchanged. Seeing one again means a copy of it is in use.
    usedHashes: { type: [String], default: [] },
    rotatedAt: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    rememberMe: { type: Boolean, default: false },
    app: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// MongoDB removes a session by itself once it has ended.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export default mongoose.models.Session || mongoose.model('Session', sessionSchema)
