import mongoose from 'mongoose'

import { MENU_MEALS } from './FoodMenu.js'

// The meals a resident will not eat on one day. No record means they eat everything.
const mealSkipSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    meals: { type: [{ type: String, enum: MENU_MEALS }], required: true },
  },
  { timestamps: true }
)
mealSkipSchema.index({ tenant: 1, day: 1 }, { unique: true })
mealSkipSchema.index({ property: 1, day: 1 })

export default mongoose.models.MealSkip || mongoose.model('MealSkip', mealSkipSchema)
