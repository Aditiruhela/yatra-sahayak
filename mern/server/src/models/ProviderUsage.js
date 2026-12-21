const mongoose = require('mongoose');

/**
 * ProviderUsage — Tracks daily & monthly free-tier consumption and quota/expiry flags
 * for Phone.Email SMS and Brevo Transactional Email in Asia/Kolkata calendar buckets.
 */
const ProviderUsageSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true }, // e.g. 'brevo_email:2026-12-19'
  provider: {
    type: String,
    enum: ['phone_email_sms', 'brevo_email'],
    required: true,
    index: true
  },
  periodType: {
    type: String,
    enum: ['daily', 'monthly'],
    required: true
  },
  periodKey: { type: String, required: true }, // 'YYYY-MM-DD' or 'YYYY-MM'
  count: { type: Number, default: 0, min: 0 },
  quotaExhausted: { type: Boolean, default: false },
  exhaustedReason: { type: String, default: null },
  lastDispatchedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true, index: { expires: 0 } }
});

module.exports = mongoose.model('ProviderUsage', ProviderUsageSchema);
