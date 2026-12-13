import mongoose from 'mongoose'

// Who changed an important setting, and when. Bank and payment details are recorded by field name only,
// never by value. Prices keep the old and new amounts in `details`.
const changeLogSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', default: null },
    room: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', default: null },
    area: { type: String, required: true, enum: ['PAYMENT_DETAILS', 'PRICE', 'MAINTENANCE', 'TENANT', 'RENT', 'SALARY'] },
    action: { type: String, required: true, trim: true, maxlength: 120 },
    fields: { type: [String], default: [] },
    details: { type: mongoose.Schema.Types.Mixed, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    byName: { type: String, trim: true, maxlength: 120, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

changeLogSchema.index({ organization: 1, area: 1, createdAt: -1 })

export default mongoose.models.ChangeLog || mongoose.model('ChangeLog', changeLogSchema)
