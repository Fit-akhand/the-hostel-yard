import mongoose from 'mongoose'

// Where a private photo is kept (see services/kycStorage.js). Never sent to the browser.
export const privatePhoto = new mongoose.Schema(
  {
    storage: { type: String, enum: ['cloudinary', 'database'], required: true },
    publicId: String, resourceType: String, format: String, fileId: mongoose.Schema.Types.ObjectId,
    mimeType: String, bytes: Number, uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, uploadedAt: Date,
  },
  { _id: false }
)
