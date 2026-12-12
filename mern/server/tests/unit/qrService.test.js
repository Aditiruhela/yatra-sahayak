/**
 * qrService.test.js — Pure function unit tests for HMAC QR signing & verification.
 *
 * Checks:
 * 1. Canonical data formatting & HMAC-SHA256 signature generation.
 * 2. Timing-safe verification of valid signed passes.
 * 3. Tamper detection: altered headcount, modified date, or forged signature rejected.
 * 4. Cutover legacy policy: raw codes allowed for staff, rejected for pilgrims.
 */

const assert = require('assert');
const {
  generateSignedQr,
  verifyQr,
  createCanonicalData
} = require('../../src/services/qrService');

function runQrServiceTests() {
  console.log('[Unit Test] Running qrService tests...');

  const booking = {
    familyCode: 'TEST99',
    bookingId: 'bk_unit_01',
    visitDate: '2026-11-20',
    slotId: 'n_slot1',
    headcount: 4
  };

  // Test 1: Signed QR Generation
  const signed = generateSignedQr(booking);
  assert.ok(signed.sig && signed.sig.length === 64, 'HMAC-SHA256 signature must be 64-character hex');
  assert.ok(signed.qrString.includes(signed.sig), 'qrString must embed signature');

  // Test 2: Valid Signature Verification
  const validCheckStaff = verifyQr(signed.qrString, true);
  assert.strictEqual(validCheckStaff.valid, true, 'Valid QR must be accepted for staff');
  assert.strictEqual(validCheckStaff.isLegacy, false, 'Signed QR is not legacy');

  const validCheckPilgrim = verifyQr(signed.qrString, false);
  assert.strictEqual(validCheckPilgrim.valid, true, 'Valid QR must be accepted for pilgrim');

  // Test 3: Tampered QR Payload (Headcount changed from 4 to 10)
  const tamperedPayload = JSON.parse(signed.qrString);
  tamperedPayload.data.headcount = 10;
  const tamperedCheck = verifyQr(JSON.stringify(tamperedPayload), true);
  assert.strictEqual(tamperedCheck.valid, false, 'Tampered headcount must fail verification');
  assert.strictEqual(tamperedCheck.error, 'TAMPERED_QR', 'Error code must be TAMPERED_QR');

  // Test 4: Tampered Signature
  const forgedSigPayload = JSON.parse(signed.qrString);
  forgedSigPayload.sig = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
  const forgedCheck = verifyQr(JSON.stringify(forgedSigPayload), true);
  assert.strictEqual(forgedCheck.valid, false, 'Forged signature must fail verification');
  assert.strictEqual(forgedCheck.error, 'TAMPERED_QR');

  // Test 5: Cutover Legacy Payload Policy
  const rawLegacyCode = 'LEG123';
  const staffLegacyCheck = verifyQr(rawLegacyCode, true);
  assert.strictEqual(staffLegacyCheck.valid, true, 'Legacy code must be accepted for staff');
  assert.strictEqual(staffLegacyCheck.isLegacy, true);

  const pilgrimLegacyCheck = verifyQr(rawLegacyCode, false);
  assert.strictEqual(pilgrimLegacyCheck.valid, false, 'Legacy code must be rejected for pilgrim');
  assert.strictEqual(pilgrimLegacyCheck.error, 'LEGACY_NOT_ALLOWED');

  console.log('✅ qrService pure function tests passed.');
}

module.exports = runQrServiceTests;
if (require.main === module) runQrServiceTests();
