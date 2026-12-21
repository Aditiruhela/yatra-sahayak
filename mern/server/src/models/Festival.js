/**
 * Festival.js — Unified Mongoose model for festival dates by year.
 *
 * WHY: Dedicated per-year festival calendar store driving crowd prediction tiers,
 *      separately configurable extended darshan hours and special capacities,
 *      and persistent Admin overrides protected from external sync overwrites.
 */

const mongoose = require('mongoose');

const FestivalEntrySchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // 'YYYY-MM-DD'
    name: { type: String, default: 'Mandir Parv / Festival' },
    festivalNames: { type: [String], default: [] },
    crowdImpact: {
      type: String,
      enum: ['major', 'moderate', 'observance'],
      default: 'observance'
    },
    extendedHours: { type: Boolean, default: false },
    slotCapacity: { type: Number, default: null },
    suggestedExtendedHours: { type: Boolean, default: false },
    suggestedSlotCapacity: { type: Number, default: null },
    source: {
      type: String,
      enum: ['admin', 'verified_baseline', 'verified_regional', 'calculated', 'api', 'manual', 'migration'],
      default: 'verified_baseline'
    },
    needsReview: { type: Boolean, default: false },
    reviewReason: { type: String, default: null },
    approvedBy: { type: String, default: null },
    approvedAt: { type: Date, default: null },
    calculationNote: { type: String, default: null }
  },
  { _id: false }
);

const FestivalSchema = new mongoose.Schema({
  year: { type: Number, required: true },
  dates: [{ type: String }], // Sorted unique calendar dates 'YYYY-MM-DD'
  extendedDates: { type: [String], default: [] }, // Subset with extended 7 AM - 2 AM schedule
  festivals: { type: [FestivalEntrySchema], default: [] },
  excludedDates: { type: [String], default: [] }, // Admin-deleted dates preserved across syncs
  source: { type: String, default: 'manual' },
  lastSyncedAt: { type: Date, default: null },
  updatedAt: { type: Date, default: Date.now }
});

FestivalSchema.index({ year: 1 }, { unique: true });

module.exports = mongoose.model('Festival', FestivalSchema);
