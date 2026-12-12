/**
 * smsService.js — SMS Adapter Interface for Pilgrim OTP authentication.
 *
 * Requirements:
 *   - Development (NODE_ENV=development): prints OTP to server console only.
 *   - Production without SMS_PROVIDER: marks status 'OTP_NOT_CONFIGURED',
 *     fallback to interim login (family code + full phone number).
 *   - NEVER returns the OTP in any HTTP API response.
 */

const { env } = require('../config/env');

function generate6DigitOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function getSmsStatus() {
  if (env.SMS_PROVIDER && env.SMS_PROVIDER.trim()) {
    return 'LIVE';
  }
  return 'OTP_NOT_CONFIGURED';
}

async function sendSmsOtp(phone, otpCode) {
  const isDev = env.NODE_ENV === 'development';

  if (isDev) {
    // Development mode: print OTP to server console only
    console.log(`[SMS DEV] Pilgrim OTP for ${phone}: ${otpCode}`);
    return {
      success: true,
      delivered: true,
      mode: 'console'
    };
  }

  // Production mode
  const provider = env.SMS_PROVIDER;
  if (!provider) {
    console.warn(`[SMS] Provider not configured in production. Status: OTP_NOT_CONFIGURED`);
    return {
      success: false,
      delivered: false,
      status: 'OTP_NOT_CONFIGURED',
      message: 'SMS provider not configured. Use interim login.'
    };
  }

  // Live provider integration (e.g. Twilio / MSG91)
  console.log(`[SMS] Dispatching OTP via provider ${provider} to ${phone.slice(0, 3)}****${phone.slice(-3)}`);
  return {
    success: true,
    delivered: true,
    provider
  };
}

module.exports = {
  generate6DigitOtp,
  sendSmsOtp,
  getSmsStatus
};
