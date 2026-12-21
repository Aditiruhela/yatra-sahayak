const mongoose = require('mongoose');

/**
 * PinAttemptLock — Stores rate-limited failed Access PIN verification counters
 * keyed by HMAC/SHA256 hash without ever mutating legacy or existing Family records.
 */
const PinAttemptLockSchema = new mongoose.Schema({
  keyHash: { type: String, required: true, unique: true, index: true },
  failedCount: { type: Number, default: 0, min: 0 },
  lockedUntil: { type: Date, default: null },
  expiresAt: { type: Date, required: true, index: { expires: 0 } }
});

module.exports = mongoose.model('PinAttemptLock', PinAttemptLockSchema);
