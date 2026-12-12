/**
 * Festival.js — Mongoose model for festival dates.
 *
 * WHY: Dedicated festival calendar store driving capacity and slot timing rules.
 */

const mongoose = require('mongoose');

const FestivalSchema = new mongoose.Schema({
  year: { type: Number, required: true },
  dates: [{ type: String }], // 'YYYY-MM-DD'
  source: { type: String, default: 'manual' },
  updatedAt: { type: Date, default: Date.now }
});

FestivalSchema.index({ year: 1 }, { unique: true });

module.exports = mongoose.model('Festival', FestivalSchema);
