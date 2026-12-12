/**
 * Slot.js — Mongoose model for darshan time-slots.
 *
 * WHY: Defines available capacity per slot. Unique compound index on (date, slotCode)
 *      prevents duplicate slot documents and overselling race conditions.
 */

const mongoose = require('mongoose');

const SlotSchema = new mongoose.Schema({
  slotKey: { type: String, unique: true, sparse: true, index: true }, // e.g. "2026-09-25_n_slot1"
  date: { type: String, required: true, index: true },
  slotCode: { type: String }, // e.g. "n_slot1"
  slotId: { type: String },   // backward compatibility alias
  capacity: { type: Number, required: true, default: 370 },
  onlineCapacity: { type: Number, default: 240 },
  counterCapacity: { type: Number, default: 130 },
  bookedCount: { type: Number, required: true, default: 0 },
  counterBookedCount: { type: Number, required: true, default: 0 },
  isFestival: { type: Boolean, default: false },
  hour: { type: Number },
  label: { type: String },
  updatedAt: { type: Date, default: Date.now }
});

// Sync slotCode and slotId if either is populated
SlotSchema.pre('validate', function(next) {
  if (this.slotCode && !this.slotId) this.slotId = this.slotCode;
  if (this.slotId && !this.slotCode) this.slotCode = this.slotId;
  if (!this.slotKey && this.date && (this.slotCode || this.slotId)) {
    this.slotKey = `${this.date}_${this.slotCode || this.slotId}`;
  }
  next();
});

// Phase 1 requirement: Slot unique index on (date, slotCode)
SlotSchema.index({ date: 1, slotCode: 1 }, { unique: true });

module.exports = mongoose.model('Slot', SlotSchema);
