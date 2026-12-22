import mongoose from 'mongoose'
import { privatePhoto } from './privatePhoto.js'

const complaintSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },

    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Property',
      required: true,
      index: true,
    },

    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },

    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      index: true,
    },

    bed: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Bed',
      required: true,
      index: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },

    category: {
      type: String,
      enum: [
        'ELECTRICAL',
        'PLUMBING',
        'CLEANING',
        'FURNITURE',
        'AC',
        'WIFI',
        'SECURITY',
        'MAINTENANCE',
        'OTHER',
      ],
      required: true,
      index: true,
    },

    priority: {
      type: String,
      enum: [
        'LOW',
        'MEDIUM',
        'HIGH',
        'URGENT',
      ],
      default: 'MEDIUM',
      index: true,
    },

    status: {
      type: String,
      enum: [
        'OPEN',
        'ASSIGNED',
        'IN_PROGRESS',
        'RESOLVED',
        'CLOSED',
        'CANCELLED',
      ],
      default: 'OPEN',
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    resolvedAt: {
      type: Date,
      default: null,
    },

    resolutionNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },

    // When it should be fixed by, from its priority (see utils/complaintRules.js).
    dueBy: { type: Date, default: null },

    // When the resident said it is fixed, and how many times they said it was not.
    confirmedAt: { type: Date, default: null },
    reopened: { type: Number, default: 0 },

    // Everything that happened, oldest first: messages, photos and changes.
    events: {
      type: [{
        kind: { type: String, enum: ['RAISED', 'MESSAGE', 'STATUS', 'ASSIGNED', 'CONFIRMED', 'NOT_FIXED'], required: true },
        text: { type: String, trim: true, maxlength: 1000, default: '' },
        status: { type: String, default: null },
        photo: { type: privatePhoto, default: undefined },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        byName: { type: String, default: '' },
        fromResident: { type: Boolean, default: false },
        at: { type: Date, default: Date.now },
      }],
      default: [],
    },
  },
  {
    timestamps: true,
  }
)

complaintSchema.index({
  organization: 1,
  property: 1,
  status: 1,
})

complaintSchema.index({
  organization: 1,
  tenant: 1,
  status: 1,
})

complaintSchema.index({
  organization: 1,
  property: 1,
  priority: 1,
})

const Complaint = mongoose.model(
  'Complaint',
  complaintSchema
)

export default Complaint