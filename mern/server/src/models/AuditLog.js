/**
 * AuditLog.js — Immutable log for administrative actions.
 *
 * WHY: Records critical actions (check-ins, cancellations, config changes, quota repairs)
 *      for security and audit trail compliance.
 * Indexed by: (timestamp, actorId).
 */

const mongoose = require('mongoose');

const AuditLogSchema = new mongoose.Schema({
  actorId: { type: String, required: true },
  actorEmail: { type: String, default: 'staff@yatrasahayak.in' },
  actorRole: { type: String, required: true },
  action: { type: String, required: true },
  targetType: { type: String },
  targetId: { type: String },
  details: { type: mongoose.Schema.Types.Mixed },
  timestamp: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
});

// Index by (timestamp, actorId) per Phase 8 specification
AuditLogSchema.index({ timestamp: -1, actorId: 1 });
AuditLogSchema.index({ createdAt: -1, actorId: 1 });
AuditLogSchema.index({ actorId: 1 });
AuditLogSchema.index({ action: 1 });

module.exports = mongoose.model('AuditLog', AuditLogSchema);
