import mongoose from 'mongoose'

// One per business. The platform admin sets it; nobody else can read or change it.
const platformControlSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, unique: true },
    system: { type: String, enum: ['ON', 'READ_ONLY', 'OFF'], default: 'ON' },
    // { newBookings: true, onlinePayments: true, ... }
    features: { type: mongoose.Schema.Types.Mixed, default: {} },
    reason: { type: String, default: null, maxlength: 300 },
    updatedByName: { type: String, default: null },
    history: {
      type: [{ what: String, byName: String, note: String, at: Date }],
      default: [],
    },
  },
  { timestamps: true }
)

const PlatformControl = mongoose.model('PlatformControl', platformControlSchema)
export default PlatformControl
