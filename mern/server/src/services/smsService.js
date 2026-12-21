/**
 * smsService.js — Real Mobile (+91) OTP Service via Phone.Email Widget & Backend Verification.
 *
 * Phone.Email Architecture & Free Plan Rules:
 * - Official Flow: Frontend embeds `https://www.phone.email/sign_in_button_v1.js` with `data-client-id`.
 *   Phone.Email hosts the SMS OTP verification UI and invokes `window.phoneEmailListener({ user_json_url })`.
 * - Express Backend verifies `user_json_url` directly with Phone.Email (`https://user.phone.email/...`)
 *   or decodes `phtoken` (HS256) with `PHONE_EMAIL_API_KEY`.
 * - Never trusts client-supplied phone numbers without backend provider verification.
 * - Free Tier Eligibility & Limits:
 *   Phone.Email grants 1,000 free SMS/month for the first 6 months in India (+91).
 *   When expired (`PHONE_EMAIL_FREE_EXPIRES_AT`) or monthly/daily cap reached (`QUOTA_EXHAUSTED`),
 *   SMS authentication is automatically disabled without triggering paid billing, prompting Email OTP.
 */

const jwt = require('jsonwebtoken');
const ConsumedCredential = require('../models/ConsumedCredential');
const { getKolkataTime } = require('./slotsEngine');
const {
  isPlaceholderValue,
  hashCredential,
  maskPhone,
  generateSecure6DigitOtp
} = require('./otpSecurityService');
const { getUsageSnapshot, recordUsage, markQuotaExhausted } = require('./providerUsageService');

const PHONE_EMAIL_URL_HOST = 'user.phone.email';

function parsePositiveInt(val, fallback) {
  const num = parseInt(val, 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function getPhoneEmailConfig() {
  const clientIdRaw = process.env.PHONE_EMAIL_CLIENT_ID || '';
  const apiKeyRaw = process.env.PHONE_EMAIL_API_KEY || '';
  const freeExpiresAtRaw = (process.env.PHONE_EMAIL_FREE_EXPIRES_AT || '').trim();

  return {
    clientId: isPlaceholderValue(clientIdRaw) ? '' : clientIdRaw.trim(),
    apiKey: isPlaceholderValue(apiKeyRaw) ? '' : apiKeyRaw.trim(),
    dailyCap: parsePositiveInt(process.env.PHONE_EMAIL_DAILY_CAP, 40),
    monthlyCap: parsePositiveInt(process.env.PHONE_EMAIL_MONTHLY_CAP, 1000),
    freeExpiresAt: /^\d{4}-\d{2}-\d{2}$/.test(freeExpiresAtRaw) ? freeExpiresAtRaw : null
  };
}

/**
 * Normalize & validate an Indian (+91) 10-digit mobile number from Phone.Email payload.
 */
function normalizeVerifiedIndianPhone(countryCodeRaw, phoneRaw) {
  const cCodeDigits = String(countryCodeRaw || '+91').replace(/\D/g, '');
  if (cCodeDigits && cCodeDigits !== '91') {
    return { valid: false, error: 'Only Indian (+91) mobile numbers are supported for darshan portal login.' };
  }

  let digits = String(phoneRaw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return { valid: false, error: 'Invalid +91 Indian mobile number received from verification provider.' };
  }

  return {
    valid: true,
    cleanPhone: digits,
    countryCode: '+91',
    fullPhone: `+91${digits}`,
    maskedPhone: maskPhone(digits, '+91')
  };
}

/**
 * Determine whether Mobile SMS OTP via Phone.Email is available right now.
 * Never activates paid billing or returns false LIVE availability on exhaustion/expiry.
 */
async function getSmsAvailability() {
  const cfg = getPhoneEmailConfig();
  if (!cfg.clientId) {
    return {
      available: false,
      status: 'OTP_NOT_CONFIGURED',
      provider: null,
      mode: 'unavailable',
      reason: 'Phone.Email widget is not configured (PHONE_EMAIL_CLIENT_ID missing). Use Email OTP or Family Code Login.',
      fallbackChannel: 'email_otp',
      dailyUsed: 0,
      dailyCap: cfg.dailyCap,
      monthlyUsed: 0,
      monthlyCap: cfg.monthlyCap,
      freeExpiresAt: cfg.freeExpiresAt
    };
  }

  const { todayStr } = getKolkataTime();
  if (cfg.freeExpiresAt && todayStr > cfg.freeExpiresAt) {
    return {
      available: false,
      status: 'FREE_ALLOWANCE_EXPIRED',
      provider: 'phone_email',
      mode: 'disabled',
      reason: 'Phone.Email 6-month free SMS allowance expired. Paid billing is disabled; please use Email OTP or Family Code Login.',
      fallbackChannel: 'email_otp',
      dailyUsed: 0,
      dailyCap: cfg.dailyCap,
      monthlyUsed: 0,
      monthlyCap: cfg.monthlyCap,
      freeExpiresAt: cfg.freeExpiresAt
    };
  }

  let usage = { dailyCount: 0, monthlyCount: 0, dailyExhausted: false, monthlyExhausted: false };
  try {
    usage = await getUsageSnapshot('phone_email_sms');
  } catch {
    // Allow read if DB unavailable yet
  }

  if (usage.dailyExhausted || usage.monthlyExhausted || usage.dailyCount >= cfg.dailyCap || usage.monthlyCount >= cfg.monthlyCap) {
    return {
      available: false,
      status: 'QUOTA_EXHAUSTED',
      provider: 'phone_email',
      mode: 'disabled',
      reason: usage.exhaustedReason || 'Free SMS quota exhausted for current period. Use Email OTP or Family Code Login.',
      fallbackChannel: 'email_otp',
      dailyUsed: usage.dailyCount,
      dailyCap: cfg.dailyCap,
      monthlyUsed: usage.monthlyCount,
      monthlyCap: cfg.monthlyCap,
      freeExpiresAt: cfg.freeExpiresAt
    };
  }

  return {
    available: true,
    status: 'LIVE',
    provider: 'phone_email',
    clientId: cfg.clientId,
    mode: 'widget',
    countryDefault: '+91',
    dailyUsed: usage.dailyCount,
    dailyCap: cfg.dailyCap,
    dailyRemaining: Math.max(0, cfg.dailyCap - usage.dailyCount),
    monthlyUsed: usage.monthlyCount,
    monthlyCap: cfg.monthlyCap,
    monthlyRemaining: Math.max(0, cfg.monthlyCap - usage.monthlyCount),
    freeExpiresAt: cfg.freeExpiresAt
  };
}

function getSmsStatus() {
  const cfg = getPhoneEmailConfig();
  if (cfg.clientId) {
    const { todayStr } = getKolkataTime();
    if (cfg.freeExpiresAt && todayStr > cfg.freeExpiresAt) {
      return 'FREE_ALLOWANCE_EXPIRED';
    }
    return 'LIVE';
  }
  return 'OTP_NOT_CONFIGURED';
}

/**
 * Validate Phone.Email user_json_url strictly against official hostname (`https://user.phone.email/...`)
 * to prevent SSRF or spoofed verification URLs.
 */
function validatePhoneEmailJsonUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 512) {
    return { valid: false, error: 'Invalid or missing Phone.Email verification URL.' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'Malformed Phone.Email verification URL.' };
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== PHONE_EMAIL_URL_HOST) {
    return { valid: false, error: 'Untrusted Phone.Email verification URL host.' };
  }

  if (!/^\/[a-zA-Z0-9_.\-/]+$/.test(parsed.pathname)) {
    return { valid: false, error: 'Invalid Phone.Email credential path.' };
  }

  return { valid: true, url: parsed.toString() };
}

function isQuotaErrorText(status, text = '') {
  const lower = String(text || '').toLowerCase();
  return status === 402 || status === 429 || /(quota|limit|credit|exhaust|balance|recharge|expired|plan)/.test(lower);
}

/**
 * Verify a Phone.Email credential (`user_json_url` or HS256 `phtoken`) securely on the backend.
 * Enforces SSRF check, provider quota checks, single-use replay guard, and Indian +91 normalization.
 */
async function verifyPhoneEmailCredential({ userJsonUrl, phtoken } = {}, { fetchImpl = global.fetch } = {}) {
  const availability = await getSmsAvailability();
  if (!availability.available) {
    return {
      success: false,
      statusCode: 503,
      status: availability.status,
      error: availability.reason,
      fallbackChannel: 'email_otp'
    };
  }

  const cfg = getPhoneEmailConfig();
  let rawCredential;
  let verifiedCountryCode;
  let verifiedPhoneNumber;
  let verifiedFirstName = '';
  let verifiedLastName = '';

  if (userJsonUrl) {
    const checkUrl = validatePhoneEmailJsonUrl(userJsonUrl);
    if (!checkUrl.valid) {
      return { success: false, statusCode: 400, status: 'INVALID_CREDENTIAL', error: checkUrl.error };
    }
    rawCredential = checkUrl.url;

    const credHash = hashCredential(`phone_email:${rawCredential}`);
    const alreadyConsumed = await ConsumedCredential.exists({ credentialHash: credHash });
    if (alreadyConsumed) {
      return {
        success: false,
        statusCode: 409,
        status: 'CREDENTIAL_REPLAYED',
        error: 'This phone verification token has already been used. Please verify again.'
      };
    }

    let response;
    let payload;
    try {
      response = await fetchImpl(rawCredential, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000)
      });

      const bodyText = await response.text();
      if (!response.ok) {
        if (isQuotaErrorText(response.status, bodyText)) {
          await markQuotaExhausted('phone_email_sms', 'Phone.Email SMS allowance exhausted or plan inactive.', 'monthly');
          return {
            success: false,
            statusCode: 503,
            status: 'QUOTA_EXHAUSTED',
            error: 'Free SMS quota exhausted or expired. Please use Email OTP instead.',
            fallbackChannel: 'email_otp'
          };
        }
        return {
          success: false,
          statusCode: 401,
          status: 'VERIFICATION_FAILED',
          error: `Phone.Email verification rejected (HTTP ${response.status}).`
        };
      }

      payload = JSON.parse(bodyText);
    } catch (err) {
      return {
        success: false,
        statusCode: 503,
        status: 'PROVIDER_ERROR',
        error: 'Unable to reach Phone.Email verification server. Try Email OTP or retry shortly.',
        fallbackChannel: 'email_otp'
      };
    }

    if (!payload || !payload.user_phone_number) {
      if (isQuotaErrorText(400, JSON.stringify(payload || {}))) {
        await markQuotaExhausted('phone_email_sms', 'Phone.Email reported free quota limit.', 'monthly');
        return {
          success: false,
          statusCode: 503,
          status: 'QUOTA_EXHAUSTED',
          error: 'Free SMS allowance exhausted. Use Email OTP instead.',
          fallbackChannel: 'email_otp'
        };
      }
      return {
        success: false,
        statusCode: 401,
        status: 'INVALID_PAYLOAD',
        error: 'Phone verification payload missing verified phone number.'
      };
    }

    verifiedCountryCode = payload.user_country_code || payload.country_code || '+91';
    verifiedPhoneNumber = payload.user_phone_number;
    verifiedFirstName = payload.user_first_name || '';
    verifiedLastName = payload.user_last_name || '';
  } else if (phtoken) {
    if (!cfg.apiKey) {
      return {
        success: false,
        statusCode: 400,
        status: 'INVALID_CREDENTIAL',
        error: 'PHONE_EMAIL_API_KEY is required on server to verify phtoken JWTs.'
      };
    }
    rawCredential = String(phtoken).trim();
    const credHash = hashCredential(`phone_email_jwt:${rawCredential}`);
    const alreadyConsumed = await ConsumedCredential.exists({ credentialHash: credHash });
    if (alreadyConsumed) {
      return {
        success: false,
        statusCode: 409,
        status: 'CREDENTIAL_REPLAYED',
        error: 'This phone verification token has already been used.'
      };
    }

    try {
      const decoded = jwt.verify(rawCredential, cfg.apiKey, { algorithms: ['HS256'] });
      verifiedCountryCode = decoded.country_code || decoded.user_country_code || '+91';
      verifiedPhoneNumber = decoded.phone_no || decoded.user_phone_number;
      verifiedFirstName = decoded.first_name || decoded.user_first_name || '';
      verifiedLastName = decoded.last_name || decoded.user_last_name || '';
    } catch {
      return {
        success: false,
        statusCode: 401,
        status: 'INVALID_TOKEN',
        error: 'Invalid or expired Phone.Email verification token.'
      };
    }
  } else {
    return {
      success: false,
      statusCode: 400,
      status: 'MISSING_CREDENTIAL',
      error: 'Phone.Email verification credential (user_json_url) is required.'
    };
  }

  const normalizedPhone = normalizeVerifiedIndianPhone(verifiedCountryCode, verifiedPhoneNumber);
  if (!normalizedPhone.valid) {
    return { success: false, statusCode: 400, status: 'UNSUPPORTED_NUMBER', error: normalizedPhone.error };
  }

  // Atomically consume credential to block replay attacks
  const credKeyPrefix = userJsonUrl ? 'phone_email' : 'phone_email_jwt';
  const credHash = hashCredential(`${credKeyPrefix}:${rawCredential}`);
  try {
    await ConsumedCredential.create({
      credentialHash: credHash,
      provider: 'phone_email',
      maskedIdentifier: normalizedPhone.maskedPhone,
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000)
    });
  } catch (dupErr) {
    if (dupErr.code === 11000) {
      return {
        success: false,
        statusCode: 409,
        status: 'CREDENTIAL_REPLAYED',
        error: 'This phone verification credential has already been used.'
      };
    }
    throw dupErr;
  }

  await recordUsage('phone_email_sms', 1).catch(() => {});

  const fullName = [verifiedFirstName, verifiedLastName].filter(Boolean).join(' ').trim();
  return {
    success: true,
    verified: true,
    provider: 'phone_email',
    cleanPhone: normalizedPhone.cleanPhone,
    countryCode: normalizedPhone.countryCode,
    fullPhone: normalizedPhone.fullPhone,
    maskedPhone: normalizedPhone.maskedPhone,
    name: fullName || null
  };
}

/**
 * Legacy server-initiated OTP dispatch endpoint adapter.
 * NEVER returns false `delivered: true` when no external SMS dispatch succeeded.
 */
async function sendSmsOtp(phone, _otpCode, options = {}) {
  const availability = await getSmsAvailability();
  if (!availability.available) {
    return {
      success: false,
      delivered: false,
      status: availability.status,
      message: availability.reason,
      fallbackChannel: 'email_otp'
    };
  }

  // Phone.Email handles OTP UI + SMS delivery via its browser widget, not server REST send
  if (!options.customDispatcher) {
    return {
      success: false,
      delivered: false,
      status: 'WIDGET_REQUIRED',
      widgetRequired: true,
      clientId: availability.clientId,
      message: 'Mobile OTP requires Phone.Email browser verification widget.',
      fallbackChannel: 'email_otp'
    };
  }

  return options.customDispatcher(phone);
}

function generate6DigitOtp() {
  return generateSecure6DigitOtp();
}

module.exports = {
  generate6DigitOtp,
  sendSmsOtp,
  getSmsStatus,
  getSmsAvailability,
  getPhoneEmailConfig,
  validatePhoneEmailJsonUrl,
  normalizeVerifiedIndianPhone,
  verifyPhoneEmailCredential
};
