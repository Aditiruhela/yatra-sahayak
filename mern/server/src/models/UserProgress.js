/**
 * UserProgress.js — Mongoose model tracking a user's progress through a roadmap.
 *
 * WHY: Each user+roadmap combination has exactly one UserProgress document.
 *      It records which tasks are completed and which are unlocked.
 *      Task unlocking is enforced server-side — the client cannot fake progress.
 */

const mongoose = require('mongoose');

/**
 * Completion record for a single task within the roadmap.
 */
const TaskCompletionSchema = new mongoose.Schema({
  // References the task._id within the Roadmap.tasks array
  taskId: { type: mongoose.Schema.Types.ObjectId, required: true },

  // Current status of this task for the user
  // - locked: user has not reached this task yet
  // - unlocked: user can work on this task
  // - completed: task is done (non-project tasks are manually marked; project tasks require audit)
  status: {
    type: String,
    enum: ['locked', 'unlocked', 'completed'],
    default: 'locked'
  },

  // When this task was completed (null if not yet completed)
  completedAt: { type: Date, default: null }
}, { _id: false });

const UserProgressSchema = new mongoose.Schema({
  // The user working through the roadmap
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  // The roadmap being followed
  roadmapId: { type: mongoose.Schema.Types.ObjectId, ref: 'Roadmap', required: true, index: true },

  // Per-task completion state (populated when user starts the roadmap)
  taskProgress: [TaskCompletionSchema],

  // Total number of completed tasks (denormalized for fast queries)
  completedCount: { type: Number, default: 0 },

  // Whether the entire roadmap is complete
  isComplete: { type: Boolean, default: false },

  startedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// One progress record per user per roadmap
UserProgressSchema.index({ userId: 1, roadmapId: 1 }, { unique: true });

UserProgressSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

module.exports = mongoose.model('UserProgress', UserProgressSchema);
