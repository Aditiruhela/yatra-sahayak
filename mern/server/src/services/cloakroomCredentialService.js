/**
 * cloakroomCredentialService.js — Collection PIN & Single-Use Collection QR security.
 *
 * Security invariants:
 * - Separate credential namespace from Booking QR (`type: 'CLOAKROOM_COLLECTION'`).
 * - A Darshan Booking QR alone can NEVER release physical belongings.
 * - Collection PINs are 6-digit random secrets avoiding predictable defaults, stored ONLY
 *   as bcrypt hashes (never plaintext in DB, logs, or analytics).
 * - Collection QR tokens embed `jti` + `credVersion`; each QR release consumes its `jti`
 *   via `ConsumedCredential`, and regenerating a receipt revokes prior `credVersion`s.
 * - Failed collection PIN attempts trigger temporary lockout on the deposit record.
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const ConsumedCredential = require('../models/ConsumedCredential');
const { isPredictablePin } = require('./pinSecurityService');

const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCK_DURATION_MS = 15 * 60 * 1000;
const COLLECTION_QR_TTL_SECONDS = 72 * 3600;

function generateStrongCollectionPin() {
  for (let i = 0; i < 30; i += 1) {
    const candidate = String(crypto.randomInt(100000, 1000000));
    if (!isPredictablePin(candidate)) {
      return candidate;
    }
  }
  return String(crypto.randomInt(102489, 987651));
}

async function hashCollectionPin(pin) {
  return bcrypt.hash(String(pin).trim(), 10);
}

/**
 * Generate a revocable, single-use HMAC-SHA256 signed Collection QR for physical release.
 */
function generateCollectionQr({
  depositId,
  familyCode,
  bookingId,
  credVersion = 1,
  ttlSeconds = COLLECTION_QR_TTL_SECONDS
}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    type: 'CLOAKROOM_COLLECTION',
    depositId: String(depositId).trim(),
    familyCode: String(familyCode || '').toUpperCase().trim(),
    bookingId: String(bookingId || '').trim(),
    credVersion: Number(credVersion || 1),
    jti: crypto.randomUUID(),
    issuedAt: nowSec,
    expiresAt: nowSec + ttlSeconds
  };

  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  const sig = crypto
    .createHmac('sha256', env.QR_HMAC_SECRET)
    .update(canonical)
    .digest('hex');

  return {
    data: payload,
    sig,
    qrString: JSON.stringify({ data: payload, sig })
  };
}

function parseCollectionQrRaw(rawInput) {
  if (!rawInput) return null;
  if (typeof rawInput === 'object') return rawInput;
  const trimmed = String(rawInput).trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function verifyCollectionQrStructure(rawInput, expectedDeposit) {
  const parsed = parseCollectionQrRaw(rawInput);
  if (!parsed || !parsed.data || !parsed.sig) {
    return {
      valid: false,
      code: 'INVALID_COLLECTION_QR',
      error: 'Valid Collection QR receipt is required. Booking passes alone cannot release belongings.'
    };
  }

  if (parsed.data.type !== 'CLOAKROOM_COLLECTION') {
    return {
      valid: false,
      code: 'BOOKING_QR_NOT_COLLECTION_PROOF',
      error: 'Darshan Booking QR alone cannot release physical belongings. Present your Cloakroom Collection QR or Collection PIN.'
    };
  }

  const canonical = JSON.stringify(parsed.data, Object.keys(parsed.data).sort());
  const expectedSig = crypto
    .createHmac('sha256', env.QR_HMAC_SECRET)
    .update(canonical)
    .digest('hex');

  let match = false;
  try {
    match = crypto.timingSafeEqual(
      Buffer.from(String(parsed.sig), 'hex'),
      Buffer.from(expectedSig, 'hex')
    );
  } catch {
    match = false;
  }

  if (!match) {
    return {
      valid: false,
      code: 'TAMPERED_COLLECTION_QR',
      error: 'Tampered or forged Collection QR rejected.'
    };
  }

  if (expectedDeposit) {
    if (String(parsed.data.depositId) !== String(expectedDeposit.depositId)) {
      return {
        valid: false,
        code: 'DEPOSIT_MISMATCH',
        error: 'Collection QR belongs to a different deposit receipt.'
      };
    }
    if (Number(parsed.data.credVersion) !== Number(expectedDeposit.collectionQrVersion || 1)) {
      return {
        valid: false,
        code: 'REVOKED_COLLECTION_QR',
        error: 'This older Collection QR has been revoked after receipt regeneration. Present the latest receipt.'
      };
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!parsed.data.expiresAt || Number(parsed.data.expiresAt) <= nowSec) {
    return {
      valid: false,
      code: 'EXPIRED_COLLECTION_QR',
      error: 'Collection QR has expired. Ask cloakroom staff to regenerate receipt or verify via Collection PIN.'
    };
  }

  return {
    valid: true,
    data: parsed.data
  };
}

/**
 * Verify physical collection authorization atomically (QR replay check OR PIN with lockout OR
 * audited staff-assisted recovery when visitor has no phone and lost receipt).
 */
async function verifyAndConsumeCollectionAuthorization({
  deposit,
  collectionPin,
  collectionQr,
  staffAssistedRecovery,
  actor,
  family
}) {
  if (!deposit) {
    return { authorized: false, status: 404, error: 'Deposit not found.' };
  }

  // 1. Collection QR proof (single-use JTI replay protection)
  if (collectionQr) {
    const check = verifyCollectionQrStructure(collectionQr, deposit);
    if (!check.valid) {
      return { authorized: false, status: 403, code: check.code, error: check.error };
    }

    const credHash = crypto
      .createHash('sha256')
      .update(`cloakroom_qr:${deposit.depositId}:${check.data.jti}`)
      .digest('hex');

    try {
      await ConsumedCredential.create({
        provider: 'phone_email',
        credentialHash: credHash,
        identifier: deposit.depositId,
        expiresAt: new Date(Number(check.data.expiresAt) * 1000 + 86400000)
      });
    } catch (err) {
      if (err.code === 11000) {
        return {
          authorized: false,
          status: 409,
          code: 'REPLAYED_COLLECTION_QR',
          error: 'This single-use Collection QR has already been consumed. Use your new receipt or Collection PIN.'
        };
      }
      throw err;
    }

    return {
      authorized: true,
      method: 'collection_qr',
      usedJti: check.data.jti
    };
  }

  // 2. Collection PIN proof (with lockout protection)
  if (collectionPin !== undefined && collectionPin !== null && String(collectionPin).trim() !== '') {
    if (deposit.pinLockedUntil && new Date(deposit.pinLockedUntil).getTime() > Date.now()) {
      const waitMins = Math.ceil((new Date(deposit.pinLockedUntil).getTime() - Date.now()) / 60000);
      return {
        authorized: false,
        status: 429,
        code: 'COLLECTION_PIN_LOCKED',
        error: `Too many incorrect Collection PIN attempts. Try again in ${waitMins} minute(s) or use staff-assisted recovery.`
      };
    }

    const cleanPin = String(collectionPin).trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      return { authorized: false, status: 400, error: 'Collection PIN must be 4 to 6 digits.' };
    }

    const pinMatch = await bcrypt.compare(cleanPin, deposit.collectionPinHash);
    if (!pinMatch) {
      const nextCount = (deposit.pinAttemptCount || 0) + 1;
      const updates = { pinAttemptCount: nextCount };
      if (nextCount >= PIN_MAX_ATTEMPTS) {
        updates.pinLockedUntil = new Date(Date.now() + PIN_LOCK_DURATION_MS);
      }
      await deposit.constructor.updateOne({ _id: deposit._id }, { $set: updates });

      if (nextCount >= PIN_MAX_ATTEMPTS) {
        return {
          authorized: false,
          status: 429,
          code: 'COLLECTION_PIN_LOCKED',
          error: 'Collection PIN temporarily locked after 5 failed attempts. Use Collection QR or staff-assisted verified recovery.'
        };
      }
      return {
        authorized: false,
        status: 403,
        code: 'INVALID_COLLECTION_PIN',
        error: `Incorrect Collection PIN (${PIN_MAX_ATTEMPTS - nextCount} attempts remaining).`
      };
    }

    // Valid PIN clears attempt counter
    if (deposit.pinAttemptCount > 0 || deposit.pinLockedUntil) {
      await deposit.constructor.updateOne(
        { _id: deposit._id },
        { $set: { pinAttemptCount: 0, pinLockedUntil: null } }
      );
    }

    return { authorized: true, method: 'collection_pin' };
  }

  // 3. Staff-assisted verified recovery (phone-free / lost receipt)
  if (staffAssistedRecovery && ['staff', 'admin'].includes(actor?.role)) {
    const { verifiedPhoneOrLeadName, governmentIdLast4, recoveryReason } = staffAssistedRecovery;
    if (!recoveryReason || String(recoveryReason).trim().length < 5) {
      return {
        authorized: false,
        status: 400,
        error: 'Staff-assisted recovery requires a detailed verification reason (min 5 chars).'
      };
    }
    if (!governmentIdLast4 || String(governmentIdLast4).trim().length < 4) {
      return {
        authorized: false,
        status: 400,
        error: 'Staff-assisted recovery requires verified ID reference (last 4 digits / document note).'
      };
    }

    const challenge = String(verifiedPhoneOrLeadName || '').trim().toLowerCase();
    const expectedPhone = String(family?.leadPhone || '').trim().toLowerCase();
    const expectedFamily = String(family?.familyName || '').trim().toLowerCase();
    const memberNames = Array.isArray(family?.members)
      ? family.members.map(m => String(m.name || '').trim().toLowerCase())
      : [];

    const matchesIdentity = Boolean(
      challenge &&
      (challenge === expectedPhone ||
       expectedFamily.includes(challenge) ||
       memberNames.some(n => n === challenge || n.includes(challenge)))
    );

    if (!matchesIdentity) {
      return {
        authorized: false,
        status: 403,
        code: 'RECOVERY_IDENTITY_MISMATCH',
        error: 'Staff-assisted recovery failed: visitor identity details do not match this booking.'
      };
    }

    return {
      authorized: true,
      method: 'staff_assisted_recovery',
      recoveryNote: `Verified ID (${String(governmentIdLast4).trim()}): ${String(recoveryReason).trim()}`
    };
  }

  return {
    authorized: false,
    status: 403,
    code: 'COLLECTION_PROOF_REQUIRED',
    error: 'Physical release requires your separate Cloakroom Collection QR, Collection PIN, or staff-assisted identity verification.'
  };
}

/**
 * Helper to verify optional JWT check when validating devotee access.
 */
function sanitizeDepositForDevotee(depObj, billing) {
  if (!depObj) return null;
  const safe = { ...depObj };
  delete safe.collectionPinHash;
  return {
    depositId: safe.depositId,
    familyCode: safe.familyCode,
    bookingId: safe.bookingId,
    visitDate: safe.visitDate,
    slotId: safe.slotId,
    slotLabel: safe.slotLabel,
    status: safe.status,
    paymentStatus: safe.paymentStatus,
    depositedAt: safe.depositedAt,
    scheduledDeadlineUtc: safe.scheduledDeadlineUtc,
    queuePausedAt: safe.queuePausedAt,
    returnedAt: safe.returnedAt,
    assignedLockers: (safe.assignedLockers || []).map(l => ({
      lockerNumber: l.lockerNumber,
      sizeCategory: l.sizeCategory,
      counterLocation: l.counterLocation,
      releasedAt: l.releasedAt || null
    })),
    items: (safe.items || []).map(i => ({
      itemId: i.itemId,
      category: i.category,
      depositedQty: i.depositedQty,
      returnedQty: i.returnedQty,
      pendingQty: i.pendingQty,
      conditionNote: i.conditionNote,
      lockerNumber: i.lockerNumber
    })),
    extensions: safe.extensions || [],
    waivers: safe.waivers || [],
    payments: (safe.payments || []).map(p => ({
      paymentId: p.paymentId,
      mode: p.mode,
      method: p.method,
      amountPaise: p.amountPaise,
      reference: p.reference,
      receiptNumber: p.receiptNumber,
      settledAt: p.settledAt
    })),
    collectionQrVersion: safe.collectionQrVersion,
    billing
  };
}

module.exports = {
  PIN_MAX_ATTEMPTS,
  PIN_LOCK_DURATION_MS,
  generateStrongCollectionPin,
  hashCollectionPin,
  generateCollectionQr,
  verifyCollectionQrStructure,
  verifyAndConsumeCollectionAuthorization,
  sanitizeDepositForDevotee
};
