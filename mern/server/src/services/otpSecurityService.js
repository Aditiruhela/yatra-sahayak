/**
 * otpSecurityService.js — Cryptographic OTP Generation, Keyed Hashing, Masking & Atomic Consumption.
 *
 * Security guarantees:
 * - Uses Node `crypto.randomInt` (CSPRNG) for 6-digit codes (never Math.random).
 * - Stores HMAC-SHA256 keyed hashes (`codeHash`), never plaintext OTPs.
 * - Uses `crypto.timingSafeEqual` for hash comparison.
 * - Enforces single-use consumption atomically via conditional `findOneAndUpdate`.
 * - Enforces maximum attempt lockouts and 60-second resend cooldowns.
 */

const crypto = require('crypto');
const { env } = require('../config/env');
const OtpVerification = require('../models/OtpVerification');

const DEFAULT_OTP_TTL_MS = 5 * 60 * 1000;       // 5 minutes
const DEFAULT_RESEND_COOLDOWN_MS = 60 * 1000;   // 60 seconds
const DEFAULT_MAX_ATTEMPTS = 5;

function isPlaceholderValue(val) {
  const clean = String(val || '').trim().toLowerCase();
  return (
    !clean ||
    clean.startsWith('your_') ||
    clean.startsWith('paste_') ||
    clean === 'changeme' ||
    clean.endsWith('@example.com') ||
    clean.endsWith('.test')
  );
}

function getOtpHmacSecret() {
  const raw =
    process.env.OTP_HMAC_SECRET ||
    env.OTP_HMAC_SECRET ||
    process.env.QR_HMAC_SECRET ||
    env.QR_HMAC_SECRET ||
    env.JWT_ACCESS_SECRET;
  return String(raw);
}

function generateSecure6DigitOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

function hashOtpCode({ channel = 'email', target, type, code }) {
  const secret = getOtpHmacSecret();
  const normalizedTarget = String(target || '').trim().toLowerCase();
  const normalizedCode = String(code || '').trim();
  return crypto
    .createHmac('sha256', secret)
    .update(`${type}:${channel}:${normalizedTarget}:${normalizedCode}`)
    .digest('hex');
}

function hashCredential(rawValue) {
  return crypto.createHash('sha256').update(String(rawValue || '').trim()).digest('hex');
}

function verifyHashConstantTime(expectedHex, candidateHex) {
  if (!expectedHex || !candidateHex || expectedHex.length !== candidateHex.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(candidateHex, 'hex'));
  } catch {
    return false;
  }
}

function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return '***@***';
  const [local, domain] = email.trim().split('@');
  if (!local || !domain) return '***@***';
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function maskPhone(phone, countryCode = '+91') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return `${countryCode} ******`;
  return `${countryCode} ${digits.slice(0, 2)}****${digits.slice(-2)}`;
}

async function checkOtpResendCooldown(target, type) {
  const normalizedTarget = String(target || '').trim().toLowerCase();
  const activeCooldown = await OtpVerification.findOne({
    target: normalizedTarget,
    type,
    verified: false,
    consumedAt: null,
    resendAvailableAt: { $gt: new Date() }
  }).sort({ createdAt: -1 }).lean();

  if (!activeCooldown) {
    return { allowed: true, waitSeconds: 0 };
  }

  const waitSeconds = Math.max(1, Math.ceil((activeCooldown.resendAvailableAt.getTime() - Date.now()) / 1000));
  return { allowed: false, waitSeconds };
}

/**
 * Invalidate prior unconsumed OTPs for (target, type) and store new keyed OTP hash.
 */
async function storeHashedOtp({
  channel = 'email',
  target,
  type,
  purpose = 'login',
  code,
  ttlMs = DEFAULT_OTP_TTL_MS,
  cooldownMs = DEFAULT_RESEND_COOLDOWN_MS,
  maxAttempts = DEFAULT_MAX_ATTEMPTS
}) {
  const normalizedTarget = String(target || '').trim().toLowerCase();
  const now = new Date();
  const codeHash = hashOtpCode({ channel, target: normalizedTarget, type, code });

  // Invalidate any previous unverified OTPs on resend/re-issue
  await OtpVerification.deleteMany({ target: normalizedTarget, type });

  return OtpVerification.create({
    target: normalizedTarget,
    type,
    purpose,
    codeHash,
    attempts: 0,
    maxAttempts,
    expiresAt: new Date(now.getTime() + ttlMs),
    resendAvailableAt: new Date(now.getTime() + cooldownMs),
    verified: false,
    consumedAt: null
  });
}

/**
 * Verify OTP cleanly using timing-safe comparison and atomic single-use claim.
 */
async function verifyAndConsumeOtp({ channel = 'email', target, type, submittedCode, maxAttempts = DEFAULT_MAX_ATTEMPTS }) {
  const normalizedTarget = String(target || '').trim().toLowerCase();
  const cleanCode = String(submittedCode || '').trim();
  const now = new Date();

  const record = await OtpVerification.findOne({
    target: normalizedTarget,
    type,
    verified: false,
    consumedAt: null
  }).sort({ createdAt: -1 });

  if (!record) {
    return { valid: false, statusCode: 400, reason: 'NO_ACTIVE_OTP', error: 'Koi active verification code nahi mila. Kripya naya OTP bhejein.' };
  }

  if (now > record.expiresAt) {
    return { valid: false, statusCode: 400, reason: 'EXPIRED', error: 'Verification code expire ho chuka hai (5 minute limit). Kripya naya code bhejein.' };
  }

  const effectiveMax = record.maxAttempts || maxAttempts;
  if (record.attempts >= effectiveMax) {
    return {
      valid: false,
      statusCode: 429,
      reason: 'MAX_ATTEMPTS_EXCEEDED',
      error: `Bahut saare galat prayas (max ${effectiveMax}). Suraksha hetu naya verification code mangwayein.`
    };
  }

  const candidateHash = hashOtpCode({ channel, target: normalizedTarget, type, code: cleanCode });
  if (!verifyHashConstantTime(record.codeHash, candidateHash)) {
    const updated = await OtpVerification.findOneAndUpdate(
      { _id: record._id, verified: false, consumedAt: null },
      { $inc: { attempts: 1 } },
      { new: true }
    );
    if (updated && updated.attempts >= effectiveMax) {
      return {
        valid: false,
        statusCode: 429,
        reason: 'MAX_ATTEMPTS_EXCEEDED',
        error: `Bahut saare galat prayas (max ${effectiveMax}). Suraksha hetu naya verification code mangwayein.`
      };
    }
    return { valid: false, statusCode: 400, reason: 'INVALID_OTP', error: 'Galat verification code. Kripya sahi 6-digit code darj karein.' };
  }

  // Single-use atomic claim (blocks concurrent duplicate OTP verification)
  const claimed = await OtpVerification.findOneAndUpdate(
    {
      _id: record._id,
      verified: false,
      consumedAt: null,
      expiresAt: { $gt: now },
      attempts: { $lt: effectiveMax }
    },
    {
      $set: { verified: true, consumedAt: now }
    },
    { new: true }
  );

  if (!claimed) {
    return {
      valid: false,
      statusCode: 409,
      reason: 'ALREADY_CONSUMED',
      error: 'Yeh verification code pehle hi upyog ho chuka hai ya samapt ho gaya hai. Kripya naya code mangwayein.'
    };
  }

  return { valid: true, record: claimed };
}

module.exports = {
  DEFAULT_OTP_TTL_MS,
  DEFAULT_RESEND_COOLDOWN_MS,
  DEFAULT_MAX_ATTEMPTS,
  isPlaceholderValue,
  generateSecure6DigitOtp,
  hashOtpCode,
  hashCredential,
  verifyHashConstantTime,
  maskEmail,
  maskPhone,
  checkOtpResendCooldown,
  storeHashedOtp,
  verifyAndConsumeOtp
};
