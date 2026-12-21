/**
 * cloakroomPolicyService.js — Admin-configurable storage policy management with
 * validation, immutable history logging, and safe defaults.
 */

const StoragePolicy = require('../models/StoragePolicy');
const AuditLog = require('../models/AuditLog');

const DEFAULT_STORAGE_POLICY = Object.freeze({
  policyKey: 'default',
  version: 1,
  freeUntilSlotEnd: true,
  gracePeriodMinutes: 15,
  intervalMinutes: 15,
  ratesPaise: {
    phone: 500,     // INR 5 / interval
    backpack: 1000, // INR 10 / interval
    luggage: 1000,  // INR 10 / interval
    suitcase: 1500  // INR 15 / interval
  },
  maxChargeCapPaise: 50000, // INR 500 default configurable cap
  waiverAllowedRoles: ['staff', 'admin'],
  staffMaxWaiverPaise: 50000,
  allowedExtensionReasons: ['excessive_queue', 'temple_delay', 'medical_emergency', 'exceptional_closure']
});

async function getActiveStoragePolicy() {
  const existing = await StoragePolicy.findOne({ policyKey: 'default' }).lean();
  if (existing) {
    return existing;
  }
  return {
    ...DEFAULT_STORAGE_POLICY,
    ratesPaise: { ...DEFAULT_STORAGE_POLICY.ratesPaise },
    history: []
  };
}

async function ensureStoragePolicyDoc() {
  await StoragePolicy.updateOne(
    { policyKey: 'default' },
    {
      $setOnInsert: {
        policyKey: 'default',
        version: DEFAULT_STORAGE_POLICY.version,
        freeUntilSlotEnd: DEFAULT_STORAGE_POLICY.freeUntilSlotEnd,
        gracePeriodMinutes: DEFAULT_STORAGE_POLICY.gracePeriodMinutes,
        intervalMinutes: DEFAULT_STORAGE_POLICY.intervalMinutes,
        ratesPaise: DEFAULT_STORAGE_POLICY.ratesPaise,
        maxChargeCapPaise: DEFAULT_STORAGE_POLICY.maxChargeCapPaise,
        waiverAllowedRoles: DEFAULT_STORAGE_POLICY.waiverAllowedRoles,
        staffMaxWaiverPaise: DEFAULT_STORAGE_POLICY.staffMaxWaiverPaise,
        allowedExtensionReasons: DEFAULT_STORAGE_POLICY.allowedExtensionReasons,
        updatedBy: 'system',
        updatedAt: new Date(),
        history: []
      }
    },
    { upsert: true }
  );
  return StoragePolicy.findOne({ policyKey: 'default' });
}

function buildPolicySnapshot(policy) {
  const src = policy || DEFAULT_STORAGE_POLICY;
  return {
    policyVersion: Number(src.version || 1),
    freeUntilSlotEnd: src.freeUntilSlotEnd !== false,
    gracePeriodMinutes: Number(src.gracePeriodMinutes ?? DEFAULT_STORAGE_POLICY.gracePeriodMinutes),
    intervalMinutes: Math.max(1, Number(src.intervalMinutes ?? DEFAULT_STORAGE_POLICY.intervalMinutes)),
    ratesPaise: {
      phone: Number(src.ratesPaise?.phone ?? DEFAULT_STORAGE_POLICY.ratesPaise.phone),
      backpack: Number(src.ratesPaise?.backpack ?? DEFAULT_STORAGE_POLICY.ratesPaise.backpack),
      luggage: Number(src.ratesPaise?.luggage ?? DEFAULT_STORAGE_POLICY.ratesPaise.luggage),
      suitcase: Number(src.ratesPaise?.suitcase ?? DEFAULT_STORAGE_POLICY.ratesPaise.suitcase)
    },
    maxChargeCapPaise: Number(src.maxChargeCapPaise ?? DEFAULT_STORAGE_POLICY.maxChargeCapPaise)
  };
}

function validateNonNegInt(val, label, { min = 0, max = 1000000 } = {}) {
  const n = Number(val);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
    return { valid: false, error: `${label} must be an integer between ${min} and ${max}.` };
  }
  return { valid: true, value: n };
}

async function updateActiveStoragePolicy(payload = {}, actor = {}) {
  const doc = await ensureStoragePolicyDoc();

  const nextGrace = payload.gracePeriodMinutes !== undefined
    ? validateNonNegInt(payload.gracePeriodMinutes, 'gracePeriodMinutes', { min: 0, max: 1440 })
    : { valid: true, value: doc.gracePeriodMinutes };
  if (!nextGrace.valid) return nextGrace;

  const nextInterval = payload.intervalMinutes !== undefined
    ? validateNonNegInt(payload.intervalMinutes, 'intervalMinutes', { min: 1, max: 1440 })
    : { valid: true, value: doc.intervalMinutes };
  if (!nextInterval.valid) return nextInterval;

  const nextCap = payload.maxChargeCapPaise !== undefined
    ? validateNonNegInt(payload.maxChargeCapPaise, 'maxChargeCapPaise', { min: 0, max: 5000000 })
    : { valid: true, value: doc.maxChargeCapPaise };
  if (!nextCap.valid) return nextCap;

  const rawRates = payload.ratesPaise || {};
  const nextRates = { ...doc.ratesPaise.toObject ? doc.ratesPaise.toObject() : doc.ratesPaise };
  for (const cat of ['phone', 'backpack', 'luggage', 'suitcase']) {
    if (rawRates[cat] !== undefined) {
      const check = validateNonNegInt(rawRates[cat], `ratesPaise.${cat}`, { min: 0, max: 100000 });
      if (!check.valid) return check;
      nextRates[cat] = check.value;
    }
  }

  let nextStaffMaxWaiver = doc.staffMaxWaiverPaise;
  if (payload.staffMaxWaiverPaise !== undefined) {
    const check = validateNonNegInt(payload.staffMaxWaiverPaise, 'staffMaxWaiverPaise', { min: 0, max: 5000000 });
    if (!check.valid) return check;
    nextStaffMaxWaiver = check.value;
  }

  let nextWaiverRoles = doc.waiverAllowedRoles;
  if (Array.isArray(payload.waiverAllowedRoles)) {
    const filtered = payload.waiverAllowedRoles.filter(r => ['staff', 'admin'].includes(r));
    if (filtered.length === 0) {
      return { valid: false, error: 'waiverAllowedRoles must include at least "admin" or "staff".' };
    }
    nextWaiverRoles = Array.from(new Set(filtered));
  }

  const nextVersion = (doc.version || 1) + 1;
  const actorId = String(actor.id || actor.userId || 'admin');
  const actorRole = String(actor.role || 'admin');
  const reason = String(payload.reason || 'Admin storage policy update').trim();

  doc.history.push({
    version: doc.version,
    gracePeriodMinutes: doc.gracePeriodMinutes,
    intervalMinutes: doc.intervalMinutes,
    ratesPaise: doc.ratesPaise.toObject ? doc.ratesPaise.toObject() : doc.ratesPaise,
    maxChargeCapPaise: doc.maxChargeCapPaise,
    updatedBy: actorId,
    updatedRole: actorRole,
    reason,
    updatedAt: new Date()
  });

  doc.version = nextVersion;
  if (payload.freeUntilSlotEnd !== undefined) {
    doc.freeUntilSlotEnd = Boolean(payload.freeUntilSlotEnd);
  }
  doc.gracePeriodMinutes = nextGrace.value;
  doc.intervalMinutes = nextInterval.value;
  doc.ratesPaise = nextRates;
  doc.maxChargeCapPaise = nextCap.value;
  doc.waiverAllowedRoles = nextWaiverRoles;
  doc.staffMaxWaiverPaise = nextStaffMaxWaiver;
  doc.updatedBy = actorId;
  doc.updatedAt = new Date();

  await doc.save();

  await AuditLog.create({
    actorId,
    actorEmail: actor.email || actor.username || 'admin@yatrasahayak.in',
    actorRole,
    action: 'CLOAKROOM_POLICY_UPDATE',
    targetType: 'StoragePolicy',
    targetId: String(nextVersion),
    details: {
      version: nextVersion,
      gracePeriodMinutes: doc.gracePeriodMinutes,
      intervalMinutes: doc.intervalMinutes,
      ratesPaise: nextRates,
      maxChargeCapPaise: doc.maxChargeCapPaise,
      reason
    },
    timestamp: new Date()
  }).catch(() => {});

  return { valid: true, policy: doc.toObject() };
}

module.exports = {
  DEFAULT_STORAGE_POLICY,
  getActiveStoragePolicy,
  ensureStoragePolicyDoc,
  buildPolicySnapshot,
  updateActiveStoragePolicy
};
