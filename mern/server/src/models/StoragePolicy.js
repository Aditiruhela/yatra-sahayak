/**
 * StoragePolicy.js — Admin-configurable cloakroom pricing, grace period,
 * caps, and operational extension rules with versioned change history.
 *
 * All monetary rates and caps are stored strictly in integer paise.
 */

const mongoose = require('mongoose');

const RatesPaiseSchema = new mongoose.Schema({
  phone: { type: Number, required: true, min: 0, default: 500 },      // INR 5 / interval
  backpack: { type: Number, required: true, min: 0, default: 1000 },  // INR 10 / interval
  luggage: { type: Number, required: true, min: 0, default: 1000 },   // INR 10 / interval
  suitcase: { type: Number, required: true, min: 0, default: 1500 }   // INR 15 / interval
}, { _id: false });

const PolicyHistorySchema = new mongoose.Schema({
  version: { type: Number, required: true },
  gracePeriodMinutes: { type: Number, required: true },
  intervalMinutes: { type: Number, required: true },
  ratesPaise: { type: RatesPaiseSchema, required: true },
  maxChargeCapPaise: { type: Number, required: true },
  updatedBy: { type: String, required: true },
  updatedRole: { type: String, required: true },
  reason: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now }
}, { _id: false });

const StoragePolicySchema = new mongoose.Schema({
  policyKey: {
    type: String,
    required: true,
    unique: true,
    default: 'default'
  },
  version: {
    type: Number,
    required: true,
    default: 1,
    min: 1
  },
  freeUntilSlotEnd: {
    type: Boolean,
    default: true
  },
  gracePeriodMinutes: {
    type: Number,
    required: true,
    min: 0,
    max: 1440,
    default: 15
  },
  intervalMinutes: {
    type: Number,
    required: true,
    min: 1,
    max: 1440,
    default: 15
  },
  ratesPaise: {
    type: RatesPaiseSchema,
    required: true,
    default: () => ({ phone: 500, backpack: 1000, luggage: 1000, suitcase: 1500 })
  },
  maxChargeCapPaise: {
    type: Number,
    required: true,
    min: 0,
    default: 50000 // INR 500 default configurable cap
  },
  waiverAllowedRoles: {
    type: [String],
    enum: ['staff', 'admin'],
    default: ['staff', 'admin']
  },
  staffMaxWaiverPaise: {
    type: Number,
    min: 0,
    default: 50000
  },
  allowedExtensionReasons: {
    type: [String],
    default: ['excessive_queue', 'temple_delay', 'medical_emergency', 'exceptional_closure']
  },
  updatedBy: {
    type: String,
    default: 'system'
  },
  updatedAt: {
    type: Date,
    default: Date.now
  },
  history: {
    type: [PolicyHistorySchema],
    default: []
  }
});

module.exports = mongoose.model('StoragePolicy', StoragePolicySchema);
