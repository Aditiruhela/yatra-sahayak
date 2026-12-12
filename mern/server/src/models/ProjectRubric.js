/**
 * ProjectRubric.js — Mongoose model for project-specific evaluation criteria.
 *
 * WHY: Each project task can have a different rubric (set of checks).
 *      Rubrics are machine-readable so the audit engine can evaluate repos
 *      against deterministic criteria without human intervention.
 *
 * Example checks:
 *   - "package.json must exist at repo root"
 *   - "src/index.js must export a function named 'main'"
 *   - "At least 3 test files must exist in __tests__/"
 *   - "README.md must contain a 'Setup' section"
 */

const mongoose = require('mongoose');

/**
 * A single evaluation check within a rubric.
 * Each check is deterministic and machine-evaluable.
 */
const CheckSchema = new mongoose.Schema({
  // Unique key for this check (e.g. "has_package_json", "has_readme_setup")
  checkKey: { type: String, required: true, trim: true },

  // Human-readable description shown in audit results
  label: { type: String, required: true, trim: true },

  // Type of check the audit engine should run
  // - file_exists: check if a file/glob pattern exists in the repo
  // - file_contains: check if a file contains a specific string/regex
  // - file_count_min: check that at least N files match a glob pattern
  // - dir_exists: check if a directory exists
  // - custom: evaluated by the AI/LLM analysis (semantic check)
  checkType: {
    type: String,
    required: true,
    enum: ['file_exists', 'file_contains', 'file_count_min', 'dir_exists', 'custom']
  },

  // Target file path or glob pattern (for file-based checks)
  target: { type: String, default: null },

  // Expected content string or regex pattern (for file_contains)
  expected: { type: String, default: null },

  // Minimum file count (for file_count_min)
  minCount: { type: Number, default: null },

  // Weight of this check (higher = more important for pass/fail)
  weight: { type: Number, default: 1 },

  // Whether this check must pass for the entire audit to pass
  required: { type: Boolean, default: true },

  // AI prompt hint for 'custom' type checks
  aiPrompt: { type: String, default: null }
}, { _id: false });

const ProjectRubricSchema = new mongoose.Schema({
  // Unique slug matching the project name (e.g. "todo-app-project")
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },

  // Display title for the rubric
  title: { type: String, required: true, trim: true },

  // Description of what this project is about
  description: { type: String, default: '' },

  // Ordered list of checks the audit engine evaluates
  checks: [CheckSchema],

  // Minimum percentage of weighted checks that must pass (0-100)
  passThreshold: { type: Number, default: 100, min: 0, max: 100 },

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

ProjectRubricSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

module.exports = mongoose.model('ProjectRubric', ProjectRubricSchema);
