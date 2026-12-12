const mongoose = require('mongoose');

const OtpVerificationSchema = new mongoose.Schema({
  target: { type: String, required: true, index: true, trim: true },
  type: {
    type: String,
    enum: ['phone_otp', 'email_verify', 'password_reset'],
    required: true,
    index: true
  },
  code: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } }, // 5-minute TTL auto-cleanup
  resendAvailableAt: { type: Date, required: true },
  verified: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('OtpVerification', OtpVerificationSchema);
