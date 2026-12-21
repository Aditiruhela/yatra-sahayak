/**
 * Family.js — Mongoose model for family darshan registration.
 *
 * WHY: Contains family lead contact, pilgrims array, and embedded booking subdocs.
 *      Indexes: unique familyCode, NON-unique leadPhone (old data has duplicates),
 *      and multikey bookings.visitDate for date-filtered lookups.
 */

const mongoose = require('mongoose');

const MemberSchema = new mongoose.Schema({
  name: { type: String, required: true },
  hasPhone: { type: Boolean, default: false },
  lastLocation: { type: mongoose.Schema.Types.Mixed, default: null },
  lastCheckpoint: { type: String, default: null },
  lastSeen: { type: String, default: null },
  trackingConsent: { type: Boolean, default: false }
}, { _id: false });

const BookingSchema = new mongoose.Schema({
  bookingId: { type: String, required: true },
  visitDate: { type: String, required: true },
  slotId: { type: String, required: true },
  channel: { type: String, enum: ['online', 'counter'], default: 'online' },
  status: { type: String, enum: ['confirmed', 'cancelled'], default: 'confirmed' },
  checkStatus: { type: String, enum: [null, 'checked_in', 'checked_out'], default: null },
  bookedAt: { type: String, default: () => new Date().toISOString() },
  cancelledAt: { type: String, default: null },
  checkInAt: { type: String, default: null },
  checkOutAt: { type: String, default: null },
  idempotencyKey: { type: String, default: null }
}, { _id: false });

const FamilySchema = new mongoose.Schema({
  familyCode: { type: String, required: true, uppercase: true },
  familyName: { type: String, required: true },
  leadPhone: { type: String, required: true }, // NON-unique: old data has duplicates
  ownerEmail: { type: String, lowercase: true, trim: true, default: null, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  accessPin: { type: String, default: null },
  accessPinHash: { type: String, default: null },
  members: [MemberSchema],
  bookings: [BookingSchema],
  source: { type: String, enum: ['web', 'counter', 'migrated'], default: 'web' },
  idempotencyKey: { type: String, unique: true, sparse: true, index: true },
  activeBookingKey: { type: String, unique: true, sparse: true, index: true },
  createdAt: { type: Date, default: Date.now }
});

// Phase 1 requirement: Family unique code (familyCode)
FamilySchema.index({ familyCode: 1 }, { unique: true });

// Phase 1 requirement: Family NON-unique leadPhone
FamilySchema.index({ leadPhone: 1 }, { unique: false });

// Phase 1 requirement: multikey index on bookings.visitDate
FamilySchema.index({ 'bookings.visitDate': 1 });

module.exports = mongoose.model('Family', FamilySchema);
