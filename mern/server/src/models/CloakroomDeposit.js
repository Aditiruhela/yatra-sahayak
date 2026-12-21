/**
 * CloakroomDeposit.js — Embedded item-level deposit, policy snapshot,
 * locker allocation, extensions, waivers, and simulated payment receipts.
 *
 * Uses UTC timestamps internally and freezes the active StoragePolicy snapshot at
 * creation time so retroactive policy edits never mutate historical deposit dues.
 */

const mongoose = require('mongoose');

const ItemQuantitiesSchema = new mongoose.Schema({
  phone: { type: Number, default: 0, min: 0 },
  backpack: { type: Number, default: 0, min: 0 },
  luggage: { type: Number, default: 0, min: 0 },
  suitcase: { type: Number, default: 0, min: 0 }
}, { _id: false });

const StorageItemSchema = new mongoose.Schema({
  itemId: { type: String, required: true },
  category: {
    type: String,
    enum: ['phone', 'backpack', 'luggage', 'suitcase'],
    required: true
  },
  depositedQty: { type: Number, required: true, min: 1 },
  returnedQty: { type: Number, required: true, min: 0, default: 0 },
  pendingQty: { type: Number, required: true, min: 0 },
  conditionNote: { type: String, default: '' },
  lockerNumber: { type: String, default: null },
  visitorMemberIndex: { type: Number, default: null },
  visitorName: { type: String, default: '' },
  returnEvents: [{
    qty: { type: Number, required: true, min: 1 },
    returnedAt: { type: Date, required: true },
    staffId: { type: String, required: true },
    note: { type: String, default: '' }
  }]
}, { _id: false });

const ExtensionSchema = new mongoose.Schema({
  extensionId: { type: String, required: true },
  minutesAdded: { type: Number, required: true, min: 1, max: 1440 },
  reasonCategory: {
    type: String,
    enum: ['excessive_queue', 'temple_delay', 'medical_emergency', 'exceptional_closure'],
    required: true
  },
  reasonDetail: { type: String, required: true },
  grantedBy: { type: String, required: true },
  grantedRole: { type: String, required: true },
  grantedAt: { type: Date, required: true, default: Date.now }
}, { _id: false });

const WaiverSchema = new mongoose.Schema({
  waiverId: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  waiverType: { type: String, enum: ['partial', 'full', 'authorized_exception'], required: true },
  reason: { type: String, required: true },
  approvedBy: { type: String, required: true },
  approvedRole: { type: String, required: true },
  approvedAt: { type: Date, required: true, default: Date.now }
}, { _id: false });

const StoragePaymentSchema = new mongoose.Schema({
  paymentId: { type: String, required: true },
  idempotencyKey: { type: String, default: null },
  mode: { type: String, enum: ['DEMO_SIMULATED'], default: 'DEMO_SIMULATED' },
  method: { type: String, enum: ['simulated_upi', 'simulated_cash', 'simulated_card_demo'], default: 'simulated_cash' },
  amountPaise: { type: Number, required: true, min: 0 },
  reference: { type: String, required: true },
  receiptNumber: { type: String, required: true },
  settledBy: { type: String, required: true },
  settledRole: { type: String, required: true },
  settledAt: { type: Date, required: true, default: Date.now }
}, { _id: false });

const AuditEventSchema = new mongoose.Schema({
  action: { type: String, required: true },
  actorId: { type: String, required: true },
  actorRole: { type: String, required: true },
  reason: { type: String, default: '' },
  details: { type: mongoose.Schema.Types.Mixed, default: null },
  timestamp: { type: Date, required: true, default: Date.now }
}, { _id: false });

const CloakroomDepositSchema = new mongoose.Schema({
  depositId: { type: String, required: true, unique: true },
  familyCode: { type: String, required: true, uppercase: true, index: true },
  bookingId: { type: String, required: true, index: true },
  familyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Family', required: true },
  visitDate: { type: String, required: true, index: true },
  slotId: { type: String, required: true },
  slotLabel: { type: String, default: '' },
  depositorNames: [{ type: String }],
  depositorMemberIndices: [{ type: Number }],

  declaredItemsSnapshot: { type: ItemQuantitiesSchema, default: () => ({}) },
  actualItemsSnapshot: { type: ItemQuantitiesSchema, required: true },
  items: { type: [StorageItemSchema], required: true },

  assignedLockers: [{
    lockerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Locker', required: true },
    lockerNumber: { type: String, required: true },
    sizeCategory: { type: String, required: true },
    counterLocation: { type: String, default: '' },
    releasedAt: { type: Date, default: null }
  }],

  staffId: { type: String, required: true },
  staffName: { type: String, default: 'Mandir Sevadar' },
  correctionReason: { type: String, default: '' },
  conditionNotes: { type: String, default: '' },

  // Authoritative UTC timestamps
  depositedAt: { type: Date, required: true, default: Date.now },
  scheduledDeadlineUtc: { type: Date, required: true },
  queuePausedAt: { type: Date, default: null },
  collectionStartedAt: { type: Date, default: null },
  returnedAt: { type: Date, default: null },

  // Immutable policy snapshot frozen at creation
  policySnapshot: {
    policyVersion: { type: Number, required: true },
    freeUntilSlotEnd: { type: Boolean, default: true },
    gracePeriodMinutes: { type: Number, required: true, min: 0 },
    intervalMinutes: { type: Number, required: true, min: 1 },
    ratesPaise: {
      phone: { type: Number, required: true, min: 0 },
      backpack: { type: Number, required: true, min: 0 },
      luggage: { type: Number, required: true, min: 0 },
      suitcase: { type: Number, required: true, min: 0 }
    },
    maxChargeCapPaise: { type: Number, required: true, min: 0 }
  },

  // Secure collection credentials (hashed PIN + revocable JTI/version for QR; NEVER logged or exposed raw)
  collectionPinHash: { type: String, required: true },
  collectionQrVersion: { type: Number, required: true, default: 1 },
  collectionQrConsumedAt: { type: Date, default: null },
  pinAttemptCount: { type: Number, default: 0, min: 0 },
  pinLockedUntil: { type: Date, default: null },
  credentialHistory: [{
    version: { type: Number, required: true },
    issuedAt: { type: Date, required: true, default: Date.now },
    revokedAt: { type: Date, default: null },
    reason: { type: String, default: '' },
    issuedBy: { type: String, default: 'system' }
  }],

  status: {
    type: String,
    enum: ['active', 'queued_for_collection', 'partial_return', 'returned'],
    required: true,
    default: 'active',
    index: true
  },
  paymentStatus: {
    type: String,
    enum: ['no_dues', 'pending', 'simulated_paid', 'partially_waived', 'fully_waived', 'exception_released'],
    required: true,
    default: 'no_dues',
    index: true
  },

  extensions: { type: [ExtensionSchema], default: [] },
  waivers: { type: [WaiverSchema], default: [] },
  payments: { type: [StoragePaymentSchema], default: [] },
  auditEvents: { type: [AuditEventSchema], default: [] },

  // Prevents concurrent duplicate active deposits for the same booking; unset once fully returned
  activeBookingKey: {
    type: String,
    default: undefined,
    index: { unique: true, sparse: true }
  },
  idempotencyKey: {
    type: String,
    unique: true,
    sparse: true,
    index: true
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

CloakroomDepositSchema.index({ status: 1, scheduledDeadlineUtc: 1 });
CloakroomDepositSchema.index({ createdAt: -1 });
CloakroomDepositSchema.index({ 'payments.idempotencyKey': 1 });

CloakroomDepositSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  if (this.status === 'returned') {
    this.activeBookingKey = undefined;
  } else if (!this.activeBookingKey && this.bookingId) {
    this.activeBookingKey = this.bookingId;
  }
  next();
});

module.exports = mongoose.model('CloakroomDeposit', CloakroomDepositSchema);
