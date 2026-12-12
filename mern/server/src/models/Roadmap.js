/**
 * Roadmap.js — Mongoose model for a learning roadmap.
 *
 * WHY: A roadmap is a named collection of ordered tasks (modules/stages)
 *      that users follow sequentially. Some tasks are "projects" that
 *      require a GitHub submission and automated audit before the user
 *      can progress to the next task.
 */

const mongoose = require('mongoose');

/**
 * Each task within the roadmap. Tasks are ordered by `order` field.
 * Tasks with `requiresProject: true` block progression until their
 * associated project is submitted and passes automated audit.
 */
const TaskSchema = new mongoose.Schema({
  // Unique slug for this task within the roadmap (e.g. "html-basics", "todo-app-project")
  taskSlug: { type: String, required: true, trim: true },

  // Human-readable title shown in the UI
  title: { type: String, required: true, trim: true },

  // Brief description of what the learner should do
  description: { type: String, default: '' },

  // Sort order within the roadmap (lower = earlier)
  order: { type: Number, required: true },

  // If true, the user must submit a GitHub repo and pass the audit to unlock the next task
  requiresProject: { type: Boolean, default: false },

  // Reference to the rubric used for auditing (only relevant when requiresProject is true)
  rubricId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjectRubric', default: null },

  // Estimated time to complete (display only)
  estimatedMinutes: { type: Number, default: null }
}, { _id: true });

const RoadmapSchema = new mongoose.Schema({
  // URL-friendly identifier (e.g. "frontend-fundamentals")
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },

  // Display title
  title: { type: String, required: true, trim: true },

  // Short description shown on the roadmap card
  description: { type: String, default: '' },

  // Ordered list of tasks within this roadmap
  tasks: [TaskSchema],

  // Whether this roadmap is published and visible to users
  isPublished: { type: Boolean, default: false },

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Auto-update the updatedAt timestamp on save
RoadmapSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

module.exports = mongoose.model('Roadmap', RoadmapSchema);
