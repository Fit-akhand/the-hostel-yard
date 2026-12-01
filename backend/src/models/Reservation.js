import mongoose from 'mongoose'

export const RESERVATION_STATUSES = ['PENDING', 'APPROVING', 'APPROVED', 'REJECTED']

// A bed asked for from the public page, with a token already paid by UPI. Nothing is held until the owner or a
// manager has seen the money in the bank and approved it; then it becomes a booking.
const reservationSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 16 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, default: null },
    gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER', null], default: null },
    sharing: { type: String, enum: ['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY', 'ANY', null], default: null },
    moveInDate: { type: Date, required: true },
    // The token and the refund rules as they were shown when the person paid.
    amount: { type: Number, required: true, min: 1 },
    refundRules: { type: String, required: true, maxlength: 1000 },
    utr: { type: String, required: true, trim: true, maxlength: 12 },
    proof: { type: mongoose.Schema.Types.Mixed, default: undefined, select: false },
    hasProof: { type: Boolean, default: false },
    status: { type: String, enum: RESERVATION_STATUSES, default: 'PENDING' },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
    rejectReason: { type: String, trim: true, maxlength: 300, default: null },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedByName: { type: String, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// One transaction number pays for one reservation.
reservationSchema.index({ organization: 1, utr: 1 }, { unique: true })
reservationSchema.index({ organization: 1, property: 1, status: 1 })

export default mongoose.models.Reservation || mongoose.model('Reservation', reservationSchema)
