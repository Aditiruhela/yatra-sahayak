/**
 * ReviewReport.js — Mongoose model for user-filed review issue reports.
 *
 * WHY: When a user disagrees with an automated audit result (e.g. a false
 *      negative), they can file a report explaining why they believe the
 *      audit was incorrect. Admins can review these reports and manually
 *      override the audit if needed.
 */

const mongoose = require('mongoose');

const ReviewReportSchema = new mongoose.Schema({
  // The user filing the report
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  // The audit being disputed
  auditId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjectAudit', required: true },

  // User's explanation of why the audit result is wrong
  reason: { type: String, required: true, trim: true, maxlength: 2000 },

  // Which specific checks the user disagrees with (optional)
  disputedChecks: [{ type: String }],

  // Admin resolution status
  status: {
    type: String,
    enum: ['open', 'reviewed', 'resolved', 'dismissed'],
    default: 'open',
    index: true
  },

  // Admin notes when resolving
  adminNotes: { type: String, default: null },

  // Admin who resolved the report
  resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  resolvedAt: { type: Date, default: null },

  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ReviewReport', ReviewReportSchema);
