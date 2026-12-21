/**
 * GateMovement.js — Append-only authoritative ledger of gate entries, exits,
 * partial family movements, emergency egress, and audited manual corrections.
 *
 * Enables real-time occupancy computation (`entries - exits`, strictly >= 0),
 * crash recovery on server restart, and clean separation across bookings & midnight spillover.
 */

const mongoose = require('mongoose');

const MOVEMENT_ACTIONS = [
  'entry',
  'exit',
  'reentry',
  'emergency_exit',
  'manual_entry_correction',
  'manual_exit_correction'
];

const GateMovementSchema = new mongoose.Schema({
  eventId: { type: String, required: true, unique: true },
  familyCode: { type: String, required: true, uppercase: true, index: true },
  bookingId: { type: String, required: true, index: true },
  visitDate: { type: String, required: true, index: true },
  slotId: { type: String, required: true },
  action: {
    type: String,
    enum: MOVEMENT_ACTIONS,
    required: true,
    index: true
  },
  scope: {
    type: String,
    enum: ['family', 'member'],
    default: 'family'
  },
  memberIndices: [{ type: Number, min: 0 }],
  memberNames: [{ type: String }],
  // Positive for entry/reentry/manual_entry_correction; negative for exit/emergency_exit/manual_exit_correction
  headcountDelta: { type: Number, required: true },
  absCount: { type: Number, required: true, min: 1 },
  source: {
    type: String,
    enum: ['qr', 'legacy', 'manual', 'emergency', 'lost_pass_recovery'],
    default: 'qr'
  },
  reason: { type: String, default: '' },
  actorId: { type: String, required: true },
  actorRole: { type: String, required: true },
  idempotencyKey: { type: String, unique: true, sparse: true, index: true },
  timestamp: { type: Date, required: true, default: Date.now, index: true }
});

GateMovementSchema.index({ visitDate: 1, timestamp: -1 });
GateMovementSchema.index({ bookingId: 1, timestamp: -1 });

module.exports = mongoose.model('GateMovement', GateMovementSchema);
module.exports.MOVEMENT_ACTIONS = MOVEMENT_ACTIONS;
