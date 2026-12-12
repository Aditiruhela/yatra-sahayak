/**
 * qrService.js — QR Generation, HMAC Signing, and Verification Service.
 *
 * WHY:
 * 1. Security: Signs QR data with HMAC-SHA256 (QR_HMAC_SECRET) so devotees cannot
 *    forge or tamper with booking dates, headcount, or family codes.
 * 2. Cutover Backward Compatibility: Accepts legacy un-signed QRs for staff scans
 *    only, since devotees holding older paper/mobile passes must not be turned away.
 */

const crypto = require('crypto');
const { env } = require('../config/env');

function createCanonicalData(data) {
  // Sort keys alphabetically to ensure consistent signature generation
  return JSON.stringify(data, Object.keys(data).sort());
}

/**
 * Generate HMAC-SHA256 signed QR payload for a booking.
 */
function generateSignedQr(bookingData) {
  const payload = {
    familyCode: (bookingData.familyCode || '').toUpperCase().trim(),
    bookingId: bookingData.bookingId,
    visitDate: bookingData.visitDate,
    slotId: bookingData.slotId || bookingData.slotCode || 'slot1',
    headcount: bookingData.headcount || 1,
    issuedAt: bookingData.issuedAt || Math.floor(Date.now() / 1000)
  };

  const canonical = createCanonicalData(payload);
  const sig = crypto.createHmac('sha256', env.QR_HMAC_SECRET).update(canonical).digest('hex');

  return {
    data: payload,
    sig,
    qrString: JSON.stringify({ data: payload, sig })
  };
}

/**
 * Verify incoming QR payload.
 *
 * Rules:
 * 1. If payload contains { data, sig }, verify HMAC against QR_HMAC_SECRET.
 *    Any mismatch -> reject with TAMPERED_QR.
 * 2. If payload is legacy (raw 6-char familyCode or unsigned JSON):
 *    - Allowed for staff / admin scans during cutover.
 *    - Rejected for unauthenticated / non-staff scans.
 */
function verifyQr(rawInput, isStaff = false) {
  if (!rawInput) {
    return { valid: false, error: 'EMPTY_INPUT', message: 'No QR data provided.' };
  }

  let parsed = null;
  if (typeof rawInput === 'object') {
    parsed = rawInput;
  } else {
    const trimmed = String(rawInput).trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        parsed = JSON.parse(trimmed);
      } catch (e) {
        parsed = null;
      }
    }
  }

  // 1. Signed QR payload: { data, sig }
  if (parsed && parsed.data && parsed.sig) {
    const canonical = createCanonicalData(parsed.data);
    const expectedSig = crypto.createHmac('sha256', env.QR_HMAC_SECRET).update(canonical).digest('hex');

    let match = false;
    try {
      match = crypto.timingSafeEqual(
        Buffer.from(parsed.sig, 'hex'),
        Buffer.from(expectedSig, 'hex')
      );
    } catch {
      match = false;
    }

    if (!match) {
      return {
        valid: false,
        error: 'TAMPERED_QR',
        message: 'Tampered QR signature detected. Pass rejected for security reasons.'
      };
    }

    return {
      valid: true,
      isLegacy: false,
      familyCode: (parsed.data.familyCode || '').toUpperCase().trim(),
      bookingId: parsed.data.bookingId,
      visitDate: parsed.data.visitDate,
      data: parsed.data
    };
  }

  // 2. Legacy QR payload (raw code or legacy JSON without sig)
  let legacyCode = null;
  if (parsed && parsed.familyCode && !parsed.sig) {
    legacyCode = String(parsed.familyCode).toUpperCase().trim();
  } else if (typeof rawInput === 'string') {
    const clean = rawInput.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().trim();
    if (clean.length >= 6) {
      legacyCode = clean.slice(0, 6);
    }
  }

  if (legacyCode) {
    // Legacy payload is accepted for staff scans ONLY during the cutover
    if (!isStaff) {
      return {
        valid: false,
        error: 'LEGACY_NOT_ALLOWED',
        message: 'Legacy QR payload accepted for staff only. Devotees must present signed passes.'
      };
    }

    return {
      valid: true,
      isLegacy: true,
      familyCode: legacyCode,
      bookingId: parsed ? parsed.bookingId : null
    };
  }

  return {
    valid: false,
    error: 'INVALID_FORMAT',
    message: 'Invalid QR format.'
  };
}

module.exports = {
  generateSignedQr,
  verifyQr,
  createCanonicalData
};
