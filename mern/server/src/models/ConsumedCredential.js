const mongoose = require('mongoose');

/**
 * ConsumedCredential — Single-use replay guard for verified provider tokens / JSON URLs.
 */
const ConsumedCredentialSchema = new mongoose.Schema({
  credentialHash: { type: String, required: true, unique: true, index: true },
  provider: { type: String, enum: ['phone_email', 'email_otp'], required: true },
  maskedIdentifier: { type: String, default: null },
  consumedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, index: { expires: 0 } }
});

module.exports = mongoose.model('ConsumedCredential', ConsumedCredentialSchema);
