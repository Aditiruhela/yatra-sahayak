/**
 * pinSecurityService.js — Access PIN hashing, weak-PIN rejection, constant-time
 * legacy verification, ownership proof enforcement, and brute-force lockout.
 */

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const User = require('../models/User');
const PinAttemptLock = require('../models/PinAttemptLock');
const { hashCredential, hashOtpCode, verifyHashConstantTime } = require('./otpSecurityService');

const PIN_MAX_FAILED_ATTEMPTS = 5;
const PIN_LOCK_WINDOW_MS = 15 * 60 * 1000;

const KNOWN_WEAK_PINS = new Set([
  '0000',
  '1234',
  '00000',
  '12345',
  '000000',
  '123456',
  '654321'
]);

function isPredictablePin(rawPin) {
  const clean = rawPin != null ? String(rawPin).trim() : '';
  if (!clean) return false;
  if (KNOWN_WEAK_PINS.has(clean)) return true;
  if (/^(\d)\1+$/.test(clean)) return true; // All identical digits (1111, 2222, ..., 9999)
  return false;
}

function validatePinFormat(rawPin, { required = false, disallowWeak = false } = {}) {
  const clean = rawPin != null ? String(rawPin).trim() : '';
  if (!clean) {
    if (required) {
      return { valid: false, clean: '', error: 'Please create a 4 to 6 digit numeric Access PIN.' };
    }
    return { valid: true, clean: '', error: '' };
  }
  if (!/^\d{4,6}$/.test(clean)) {
    return { valid: false, clean: '', error: 'Access PIN must be 4 to 6 numeric digits.' };
  }
  if (disallowWeak && isPredictablePin(clean)) {
    return {
      valid: false,
      clean: '',
      error: 'Please choose a stronger personal 4 to 6 digit Access PIN instead of common defaults like 1234 or repeated digits.'
    };
  }
  return { valid: true, clean, error: '' };
}

async function hashAccessPin(rawPin) {
  const clean = String(rawPin || '').trim();
  return bcrypt.hash(clean, 10);
}

/**
 * Determine whether a Family document only relies on an unhashed legacy
 * predictable/default PIN (e.g. '1234' or '0000') and therefore requires
 * additional verified ownership proof before retrieval/download/link/cancel.
 */
function requiresAdditionalOwnershipProof(family) {
  if (!family) return false;
  return !family.accessPinHash && Boolean(family.accessPin) && isPredictablePin(family.accessPin);
}

/**
 * Verify a candidate PIN against a Family document cleanly:
 * - Prefers bcrypt hash (`accessPinHash`) for all new/hashed records.
 * - Falls back to constant-time digest check against legacy plaintext `accessPin`
 *   ONLY when `accessPinHash` is absent (never mutates existing production records).
 */
async function verifyFamilyPin(family, candidatePin) {
  const clean = candidatePin != null ? String(candidatePin).trim() : '';
  if (!family || !clean) return false;

  if (family.accessPinHash) {
    try {
      return await bcrypt.compare(clean, family.accessPinHash);
    } catch {
      return false;
    }
  }

  if (family.accessPin) {
    const expectedDigest = hashCredential(`legacy_pin:${String(family.accessPin).trim()}`);
    const candidateDigest = hashCredential(`legacy_pin:${clean}`);
    return verifyHashConstantTime(expectedDigest, candidateDigest);
  }

  return false;
}

/**
 * Safely extract optional authenticated account user from cookie or Bearer header
 * without rejecting anonymous requests and ignoring booking-scoped tokens.
 */
function extractOptionalPilgrimUser(req) {
  let token = req?.cookies?.accessToken || null;
  if (!token && req?.headers?.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.slice(7).trim();
  }
  if (!token) return null;

  const fallbackSecret = env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  let decoded = null;
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  } catch {
    try {
      decoded = jwt.verify(token, fallbackSecret);
    } catch {
      return null;
    }
  }

  if (!decoded || decoded.scope === 'booking_access') return null;
  const role = decoded.role === 'visitor' ? 'pilgrim' : decoded.role;
  const id = decoded.id || decoded.userId || null;
  if (!id || role !== 'pilgrim') return null;

  return {
    id: String(id),
    role,
    email: decoded.email || null,
    phone: decoded.phone || null,
    familyCode: decoded.familyCode || null
  };
}

/**
 * Check whether an authenticated user session holds verified DB ownership for a Family.
 */
async function isVerifiedAccountOwner(actorId, family) {
  if (!actorId || !family) return false;
  if (family.userId && String(family.userId) === String(actorId)) return true;

  const user = await User.findById(actorId).lean();
  if (!user) return false;

  const notOwnedByOther = !family.userId || String(family.userId) === String(actorId);
  if (!notOwnedByOther) return false;

  if (user.isPhoneVerified && user.phone && family.leadPhone === user.phone) {
    return true;
  }
  if (user.isEmailVerified && user.email && family.ownerEmail && user.email.toLowerCase() === family.ownerEmail.toLowerCase()) {
    return true;
  }
  return false;
}

/**
 * Evaluate additional verified ownership proof for legacy predictable-PIN bookings:
 * Accepts:
 *  1. Verified authenticated owner session (`userId`, verified phone, or verified ownerEmail)
 *  2. Live verified Phone.Email widget credential (`phoneVerification`) matching `family.leadPhone`
 *  3. Exact multi-factor reservation receipt proof (Family Code + Lead Phone + Booking ID + Visit Date + Visitor Name)
 */
async function verifyLegacyOwnershipProof({
  req,
  family,
  phoneVerification = null,
  recoveryProof = null,
  verifyPhoneEmailCredentialFn = null
}) {
  if (!family) return { verified: false };

  // 1. Verified authenticated account session
  const optUser = extractOptionalPilgrimUser(req);
  if (optUser && (await isVerifiedAccountOwner(optUser.id, family))) {
    return { verified: true, method: 'verified_account_session' };
  }

  // 2. Live Phone.Email OTP verification proof matching exact leadPhone
  if (
    phoneVerification &&
    (phoneVerification.user_json_url || phoneVerification.userJsonUrl || phoneVerification.phtoken) &&
    typeof verifyPhoneEmailCredentialFn === 'function'
  ) {
    const verifiedPhone = await verifyPhoneEmailCredentialFn({
      userJsonUrl: phoneVerification.user_json_url || phoneVerification.userJsonUrl,
      phtoken: phoneVerification.phtoken
    });
    if (verifiedPhone?.success && verifiedPhone.cleanPhone === family.leadPhone) {
      return { verified: true, method: 'phone_otp_verified' };
    }
  }

  // 3. Multi-factor reservation receipt proof (requires all 5 independent reservation fields)
  if (recoveryProof && typeof recoveryProof === 'object') {
    const pCode = String(recoveryProof.familyCode || '').toUpperCase().trim();
    const pPhone = String(recoveryProof.phone || recoveryProof.leadPhone || '').trim();
    const pBookingId = String(recoveryProof.bookingId || '').trim();
    const pVisitDate = String(recoveryProof.visitDate || '').trim();
    const pVisitorName = String(recoveryProof.visitorName || '').trim().toLowerCase();

    const codeMatches = Boolean(pCode && pCode === String(family.familyCode || '').toUpperCase());
    const phoneMatches = Boolean(/^\d{10}$/.test(pPhone) && pPhone === String(family.leadPhone || '').trim());
    const bookingMatches = Boolean(
      pBookingId &&
        pVisitDate &&
        (family.bookings || []).some(b => b.bookingId === pBookingId && b.visitDate === pVisitDate)
    );
    const visitorMatches = Boolean(
      pVisitorName &&
        (family.members || []).some(m => String(m.name || '').trim().toLowerCase() === pVisitorName)
    );

    if (codeMatches && phoneMatches && bookingMatches && visitorMatches) {
      return { verified: true, method: 'reservation_receipt_verified' };
    }
  }

  return { verified: false };
}

function buildPinLockKey(req, identifier) {
  const ip = (req?.ip || req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || 'local').toString();
  const normalized = String(identifier || '').trim().toUpperCase();
  return hashOtpCode({ channel: 'pin', target: `${ip}:${normalized}`, type: 'visitor_verify', code: normalized });
}

async function checkPinAttemptLock(keyHash) {
  const existing = await PinAttemptLock.findOne({ keyHash }).lean();
  if (!existing) return { blocked: false, retryAfterSeconds: 0 };

  if (existing.lockedUntil && new Date(existing.lockedUntil).getTime() > Date.now()) {
    const retryAfterSeconds = Math.max(1, Math.ceil((new Date(existing.lockedUntil).getTime() - Date.now()) / 1000));
    return { blocked: true, retryAfterSeconds };
  }
  return { blocked: false, retryAfterSeconds: 0 };
}

async function recordFailedPinAttempt(keyHash) {
  const now = Date.now();
  const expiresAt = new Date(now + PIN_LOCK_WINDOW_MS);
  const updated = await PinAttemptLock.findOneAndUpdate(
    { keyHash },
    {
      $inc: { failedCount: 1 },
      $set: { expiresAt }
    },
    { upsert: true, new: true }
  );

  if (updated && updated.failedCount >= PIN_MAX_FAILED_ATTEMPTS) {
    const lockedUntil = new Date(now + PIN_LOCK_WINDOW_MS);
    await PinAttemptLock.updateOne({ _id: updated._id }, { $set: { lockedUntil, expiresAt } });
    return { locked: true, attemptsRemaining: 0 };
  }

  return {
    locked: false,
    attemptsRemaining: Math.max(0, PIN_MAX_FAILED_ATTEMPTS - (updated?.failedCount || 1))
  };
}

async function clearPinAttemptLock(keyHash) {
  await PinAttemptLock.deleteOne({ keyHash }).catch(() => {});
}

module.exports = {
  PIN_MAX_FAILED_ATTEMPTS,
  PIN_LOCK_WINDOW_MS,
  KNOWN_WEAK_PINS,
  isPredictablePin,
  validatePinFormat,
  hashAccessPin,
  requiresAdditionalOwnershipProof,
  verifyFamilyPin,
  extractOptionalPilgrimUser,
  isVerifiedAccountOwner,
  verifyLegacyOwnershipProof,
  buildPinLockKey,
  checkPinAttemptLock,
  recordFailedPinAttempt,
  clearPinAttemptLock
};
