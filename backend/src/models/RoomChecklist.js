import mongoose from 'mongoose'
import { privatePhoto } from './privatePhoto.js'

export const CONDITIONS = ['GOOD', 'WORN', 'DAMAGED', 'MISSING']
const by = { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }

const side = (more = {}) => new mongoose.Schema({
  condition: { type: String, enum: [...CONDITIONS, null], default: null },
  note: { type: String, trim: true, maxlength: 300, default: '' },
  photo: { type: privatePhoto, default: undefined },
  ...more,
}, { _id: false })

const checklistSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, unique: true },

    // What was in the room when the resident came, and how the same things were when they left.
    items: {
      type: [{
        name: { type: String, required: true, trim: true, maxlength: 60 },
        count: { type: Number, min: 1, max: 50, default: 1 },
        moveIn: { type: side(), default: () => ({}) },
        // `cut` is what is taken from the security for this item.
        moveOut: { type: side({ cut: { type: Number, min: 0, max: 1000000, default: 0 } }), default: () => ({}) },
      }],
      default: [],
    },

    // Finished lists. The resident is shown the move-in list and agrees to it, or says what is wrong.
    moveInDone: { at: { type: Date, default: null }, by, byName: { type: String, default: '' } },
    moveOutDone: { at: { type: Date, default: null }, by, byName: { type: String, default: '' } },
    agreedAt: { type: Date, default: null },
    residentNote: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true, optimisticConcurrency: true }
)

export default mongoose.model('RoomChecklist', checklistSchema)
