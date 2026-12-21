const mongoose = require('mongoose');

/**
 * OtpVerification — Stores keyed HMAC-SHA256 OTP hashes (never plaintext codes).
 * Auto-expires via MongoDB TTL on `expiresAt`.
 */
const OtpVerificationSchema = new mongoose.Schema({
  target: { type: String, required: true, index: true, trim: true },
  type: {
    type: String,
    enum: ['phone_otp', 'email_otp', 'email_link', 'email_verify', 'password_reset'],
    required: true,
    index: true
  },
  purpose: {
    type: String,
    enum: ['login', 'link', 'verify', 'reset'],
    default: 'login'
  },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0, min: 0 },
  maxAttempts: { type: Number, default: 5 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  resendAvailableAt: { type: Date, required: true },
  verified: { type: Boolean, default: false },
  consumedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});

OtpVerificationSchema.index({ target: 1, type: 1, verified: 1, createdAt: -1 });

module.exports = mongoose.model('OtpVerification', OtpVerificationSchema);
