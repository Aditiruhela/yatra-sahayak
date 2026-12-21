/**
 * Locker.js — Physical smart cloakroom locker inventory and atomic assignment state.
 *
 * Uses unique `lockerNumber` and a non-unique indexed `activeDepositId` so multi-locker
 * deposits can reference the same `depositId` while atomic `status: 'available'` claims
 * prevent double locker assignment.
 */

const mongoose = require('mongoose');

const LOCKER_SIZES = ['small', 'medium', 'large', 'xl'];
const ITEM_CATEGORIES = ['phone', 'backpack', 'luggage', 'suitcase'];

const LockerSchema = new mongoose.Schema({
  lockerNumber: {
    type: String,
    required: true,
    uppercase: true,
    trim: true,
    unique: true
  },
  counterLocation: {
    type: String,
    required: true,
    trim: true,
    default: 'Gate 1 Cloakroom'
  },
  sizeCategory: {
    type: String,
    enum: LOCKER_SIZES,
    required: true,
    default: 'medium'
  },
  compatibleCategories: {
    type: [String],
    enum: ITEM_CATEGORIES,
    default: ['phone', 'backpack', 'luggage']
  },
  maxItems: {
    type: Number,
    required: true,
    min: 1,
    max: 50,
    default: 4
  },
  status: {
    type: String,
    enum: ['available', 'occupied', 'maintenance'],
    required: true,
    default: 'available',
    index: true
  },
  activeDepositId: {
    type: String,
    default: undefined,
    index: true
  },
  assignedFamilyCode: {
    type: String,
    uppercase: true,
    default: null
  },
  assignedBookingId: {
    type: String,
    default: null
  },
  maintenanceNote: {
    type: String,
    default: ''
  },
  updatedBy: {
    type: String,
    default: 'system'
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

LockerSchema.index({ status: 1, sizeCategory: 1, counterLocation: 1 });

LockerSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  if (this.status !== 'occupied') {
    this.activeDepositId = undefined;
    this.assignedFamilyCode = null;
    this.assignedBookingId = null;
  }
  next();
});

module.exports = mongoose.model('Locker', LockerSchema);
module.exports.LOCKER_SIZES = LOCKER_SIZES;
module.exports.ITEM_CATEGORIES = ITEM_CATEGORIES;
