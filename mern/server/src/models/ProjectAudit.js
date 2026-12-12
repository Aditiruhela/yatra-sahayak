/**
 * ProjectAudit.js — Mongoose model for GitHub project audit submissions.
 *
 * WHY: Tracks every submission a user makes for a project task, including
 *      the repo URL, commit SHA at audit time, audit status, individual
 *      check results, and actionable feedback. Preserves full history
 *      across resubmissions for traceability.
 *
 * Audit states:
 *   NOT_SUBMITTED → PENDING → AUDITING → ACCEPTED | CHANGES_REQUIRED | AUDIT_FAILED
 *
 * Server-side only: the client can read audit results but never set the status.
 */

const mongoose = require('mongoose');

// Valid audit lifecycle states
const AUDIT_STATES = [
  'NOT_SUBMITTED',  // No submission yet
  'PENDING',        // URL submitted, awaiting audit
  'AUDITING',       // Audit engine is currently evaluating
  'ACCEPTED',       // All required checks passed — task is complete
  'CHANGES_REQUIRED', // Some checks failed — user must fix and resubmit
  'AUDIT_FAILED'    // System error during audit (not the user's fault)
];

/**
 * Result of a single rubric check evaluation.
 */
const CheckResultSchema = new mongoose.Schema({
  // The checkKey from the rubric (e.g. "has_package_json")
  checkKey: { type: String, required: true },

  // Human-readable label of the check
  label: { type: String, required: true },

  // Whether the check passed
  passed: { type: Boolean, required: true },

  // Evidence or detail about why it passed/failed
  evidence: { type: String, default: '' },

  // Actionable feedback for the user if the check failed
  feedback: { type: String, default: '' }
}, { _id: false });

const ProjectAuditSchema = new mongoose.Schema({
  // The user who submitted the project
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  // The roadmap containing the task
  roadmapId: { type: mongoose.Schema.Types.ObjectId, ref: 'Roadmap', required: true },

  // The specific task within the roadmap
  taskId: { type: mongoose.Schema.Types.ObjectId, required: true },

  // GitHub repository URL submitted by the user
  repoUrl: { type: String, required: true, trim: true },

  // Commit SHA at the time of audit (pinned for version consistency)
  commitSha: { type: String, default: null },

  // Current audit status
  status: {
    type: String,
    enum: AUDIT_STATES,
    default: 'PENDING',
    index: true
  },

  // Individual check results from the rubric evaluation
  checkResults: [CheckResultSchema],

  // Summary feedback (AI-generated or templated)
  summaryFeedback: { type: String, default: '' },

  // Number of checks that passed out of total
  passedChecks: { type: Number, default: 0 },
  totalChecks: { type: Number, default: 0 },

  // How many times the user has resubmitted for this task (0 = first attempt)
  attemptNumber: { type: Number, default: 1 },

  // Timestamp when the audit engine started processing
  auditStartedAt: { type: Date, default: null },

  // Timestamp when the audit engine finished
  auditCompletedAt: { type: Date, default: null },

  // Error message if audit failed due to system error
  systemError: { type: String, default: null },

  submittedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Index for looking up audits by user+task combination
ProjectAuditSchema.index({ userId: 1, roadmapId: 1, taskId: 1 });

// Index for finding the latest audit per user+task
ProjectAuditSchema.index({ userId: 1, taskId: 1, submittedAt: -1 });

ProjectAuditSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

// Export both the model and the states enum for use in controllers
module.exports = mongoose.model('ProjectAudit', ProjectAuditSchema);
module.exports.AUDIT_STATES = AUDIT_STATES;
