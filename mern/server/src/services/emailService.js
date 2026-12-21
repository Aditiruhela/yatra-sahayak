/**
 * emailService.js — Transactional Email OTP & Account Notification Service via Brevo HTTPS API.
 *
 * Security & Free-Tier Rules:
 * - Uses `crypto.randomInt` via otpSecurityService for cryptographic 6-digit OTPs.
 * - Submits transactional emails via Brevo `POST https://api.brevo.com/v3/smtp/email`.
 * - Reports success ONLY after Brevo API accepts the message (`messageId` returned).
 * - Clearly distinguishes provider acceptance (`accepted: true, deliveryConfirmed: false`) from confirmed inbox delivery.
 * - Never exposes OTP codes in API responses or production logs; logs masked addresses only.
 * - Enforces configurable free-tier daily (default 290/300) and monthly caps; fails gracefully without paid activation.
 */

const { getUsageSnapshot, recordUsage, markQuotaExhausted } = require('./providerUsageService');
const {
  isPlaceholderValue,
  generateSecure6DigitOtp,
  maskEmail
} = require('./otpSecurityService');

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

function parsePositiveInt(val, fallback) {
  const num = parseInt(val, 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function getBrevoConfig() {
  const apiKeyRaw = process.env.BREVO_API_KEY || '';
  const senderEmailRaw = process.env.BREVO_SENDER_EMAIL || '';
  const senderNameRaw = (process.env.BREVO_SENDER_NAME || 'Yatra Sahayak').trim();

  return {
    apiKey: isPlaceholderValue(apiKeyRaw) ? '' : apiKeyRaw.trim(),
    senderEmail: isPlaceholderValue(senderEmailRaw) ? '' : senderEmailRaw.trim().toLowerCase(),
    senderName: senderNameRaw || 'Yatra Sahayak',
    dailyCap: parsePositiveInt(process.env.BREVO_DAILY_CAP, 290),
    monthlyCap: parsePositiveInt(process.env.BREVO_MONTHLY_CAP, 8700)
  };
}

function generate6DigitEmailCode() {
  return generateSecure6DigitOtp();
}

/**
 * Check Brevo Email OTP availability and remaining daily/monthly free-tier budget.
 */
async function getEmailOtpAvailability() {
  const cfg = getBrevoConfig();
  if (!cfg.apiKey || !cfg.senderEmail) {
    return {
      available: false,
      status: 'NOT_CONFIGURED',
      provider: null,
      reason: !cfg.apiKey
        ? 'Brevo API key (BREVO_API_KEY) is not configured.'
        : 'Verified Brevo sender email (BREVO_SENDER_EMAIL) is not configured.',
      dailyUsed: 0,
      dailyCap: cfg.dailyCap,
      monthlyUsed: 0,
      monthlyCap: cfg.monthlyCap
    };
  }

  let usage = { dailyCount: 0, monthlyCount: 0, dailyExhausted: false, monthlyExhausted: false };
  try {
    usage = await getUsageSnapshot('brevo_email');
  } catch {
    // Allow read if DB unavailable
  }

  if (usage.dailyExhausted || usage.monthlyExhausted || usage.dailyCount >= cfg.dailyCap || usage.monthlyCount >= cfg.monthlyCap) {
    return {
      available: false,
      status: 'QUOTA_EXHAUSTED',
      provider: 'brevo',
      reason: usage.exhaustedReason || 'Free daily email allowance exhausted (Brevo 300/day free cap). Please try Mobile OTP or Family Code Login.',
      dailyUsed: usage.dailyCount,
      dailyCap: cfg.dailyCap,
      dailyRemaining: 0,
      monthlyUsed: usage.monthlyCount,
      monthlyCap: cfg.monthlyCap,
      monthlyRemaining: Math.max(0, cfg.monthlyCap - usage.monthlyCount)
    };
  }

  return {
    available: true,
    status: 'LIVE',
    provider: 'brevo',
    senderEmail: maskEmail(cfg.senderEmail),
    dailyUsed: usage.dailyCount,
    dailyCap: cfg.dailyCap,
    dailyRemaining: Math.max(0, cfg.dailyCap - usage.dailyCount),
    monthlyUsed: usage.monthlyCount,
    monthlyCap: cfg.monthlyCap,
    monthlyRemaining: Math.max(0, cfg.monthlyCap - usage.monthlyCount)
  };
}

/**
 * Branded Yatra Sahayak HTML email template including:
 * - Yatra Sahayak branding
 * - Verification code
 * - 5-minute expiry notice
 * - Do not share warning
 * - Ignore if not requested notice
 */
function createHtmlEmail({ title, heading = 'Jai Shri Krishna!', bodyText, code, expiryMinutes = 5, isReset = false }) {
  const codeTitle = isReset ? 'Password Reset Code' : 'Verification Code';
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 540px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #1e3a8a 0%, #0f172a 100%); padding: 24px 20px; text-align: center;">
              <h1 style="margin: 0; color: #f59e0b; font-size: 22px; font-weight: 700; letter-spacing: 0.4px;">
                Yatra Sahayak
              </h1>
              <p style="margin: 6px 0 0; color: #e2e8f0; font-size: 13px;">
                Shri Krishna Janmabhoomi Darshan Portal, Mathura
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 24px;">
              <p style="margin: 0 0 12px; font-size: 16px; font-weight: 600; color: #0f172a;">
                ${heading}
              </p>
              <p style="margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #334155;">
                ${bodyText}
              </p>
              <div style="background-color: #f1f5f9; border: 2px dashed #cbd5e1; border-radius: 8px; padding: 18px; text-align: center; margin: 22px 0;">
                <span style="display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #64748b; margin-bottom: 6px; font-weight: 700;">
                  ${codeTitle}
                </span>
                <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1e3a8a; font-family: 'Courier New', monospace;">
                  ${code}
                </span>
                <span style="display: block; font-size: 12px; color: #475569; margin-top: 8px; font-weight: 600;">
                  Valid for 5 minutes (${expiryMinutes} minute mein expire hoga).
                </span>
              </div>
              <div style="background-color: #fffbeb; border-left: 4px solid #d97706; padding: 12px 14px; margin: 0 0 16px; font-size: 12px; color: #92400e; line-height: 1.5;">
                <strong>Security Warning — Do not share this code:</strong> Yatra Sahayak staff or temple support will never ask you for this verification code. Do not share it with anyone.
              </div>
              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                If you did not request this verification code, please safely ignore this email. No changes will be made to your account.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 20px; text-align: center;">
              <p style="margin: 0; font-size: 11px; color: #94a3b8;">
                Yatra Sahayak · Shri Krishna Janmabhoomi Darshan Portal, Mathura (UP)
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

function isBrevoQuotaError(httpStatus, payloadText = '') {
  const lower = String(payloadText || '').toLowerCase();
  return (
    httpStatus === 429 ||
    httpStatus === 402 ||
    /(quota|credit|limit|daily|exhaust|enough_credits|not_enough)/.test(lower)
  );
}

async function dispatchViaBrevo({ toEmail, subject, text, html }, { fetchImpl = global.fetch } = {}) {
  const cfg = getBrevoConfig();
  if (!cfg.apiKey || !cfg.senderEmail) {
    return {
      success: false,
      accepted: false,
      deliveryConfirmed: false,
      status: 'NOT_CONFIGURED',
      error: !cfg.apiKey
        ? 'Brevo API key is not configured on the server.'
        : 'Brevo verified sender email (BREVO_SENDER_EMAIL) is not configured.'
    };
  }

  let res;
  let data = {};
  let rawText = '';
  try {
    res = await fetchImpl(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        'api-key': cfg.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        sender: { name: cfg.senderName, email: cfg.senderEmail },
        to: [{ email: toEmail }],
        subject,
        textContent: text,
        htmlContent: html
      })
    });

    rawText = await res.text();
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { message: rawText };
    }
  } catch (err) {
    console.error(`[Email Gateway] Brevo network failure for ${maskEmail(toEmail)}:`, err.message);
    return {
      success: false,
      accepted: false,
      deliveryConfirmed: false,
      status: 'PROVIDER_NETWORK_ERROR',
      error: 'Unable to connect to Brevo email service. Please try again shortly.'
    };
  }

  if (!res.ok || !data?.messageId) {
    const errMsg = data?.message || `HTTP ${res.status}`;
    if (isBrevoQuotaError(res.status, rawText)) {
      await markQuotaExhausted('brevo_email', `Brevo email quota limit reached (${errMsg}).`, 'daily').catch(() => {});
      return {
        success: false,
        accepted: false,
        deliveryConfirmed: false,
        status: 'QUOTA_EXHAUSTED',
        error: 'Free daily email quota exhausted. Please try Mobile OTP or Family Code Login.'
      };
    }

    console.error(`[Email Gateway] Brevo rejected dispatch to ${maskEmail(toEmail)}: ${errMsg}`);
    return {
      success: false,
      accepted: false,
      deliveryConfirmed: false,
      status: res.status === 401 || res.status === 403 ? 'PROVIDER_AUTH_ERROR' : 'PROVIDER_REJECTED',
      error: `Email provider rejected dispatch (${res.status}). Verify Brevo API key and verified sender.`
    };
  }

  await recordUsage('brevo_email', 1).catch(() => {});
  console.log(`[Email Gateway] Brevo accepted OTP email for ${maskEmail(toEmail)} (messageId: ${data.messageId})`);

  return {
    success: true,
    accepted: true,
    deliveryConfirmed: false,
    provider: 'brevo',
    messageId: data.messageId,
    status: 'ACCEPTED_BY_PROVIDER'
  };
}

/**
 * Send real single-use Email OTP for passwordless sign-in or email linking via Brevo.
 * Never returns false success when Brevo credentials are missing, exhausted, or reject the request.
 */
async function sendEmailOtp(toEmail, otpCode, options = {}) {
  const availability = await getEmailOtpAvailability();
  if (!availability.available) {
    return {
      success: false,
      accepted: false,
      deliveryConfirmed: false,
      status: availability.status,
      error: availability.reason
    };
  }

  const purposeLabel = options.purpose === 'link' ? 'Link Email Address' : 'Portal Sign-In';
  const subject = `Yatra Sahayak - Your 6-Digit Verification Code (${purposeLabel})`;
  const text =
    `Yatra Sahayak — Shri Krishna Janmabhoomi Darshan Portal, Mathura\n\n` +
    `Your Yatra Sahayak verification code is: ${otpCode}\n` +
    `Valid for 5 minutes.\n\n` +
    `Security Warning: Do not share this code with anyone.\n` +
    `If you did not request this email, please ignore it safely.\n`;

  const html = createHtmlEmail({
    title: subject,
    heading: 'Jai Shri Krishna!',
    bodyText: options.purpose === 'link'
      ? 'Use the verification code below to verify and link this email address to your Yatra Sahayak account:'
      : 'Use the verification code below to sign in securely to your Yatra Sahayak devotee account:',
    code: otpCode,
    expiryMinutes: 5,
    isReset: false
  });

  return dispatchViaBrevo({ toEmail, subject, text, html }, { fetchImpl: options.fetchImpl });
}

/**
 * Send email verification code via Brevo (also fails honestly without leaking OTP).
 */
async function sendVerificationEmail(toEmail, code, options = {}) {
  return sendEmailOtp(toEmail, code, { ...options, purpose: 'verify' });
}

/**
 * Send password reset email (Firebase Identity Toolkit or Brevo transactional API).
 */
async function sendPasswordResetEmail(toEmail, resetCode, options = {}) {
  const subject = 'Yatra Sahayak - Password Reset Code';
  const text =
    `Yatra Sahayak — Shri Krishna Janmabhoomi Darshan Portal, Mathura\n\n` +
    `Your Yatra Sahayak password reset code is: ${resetCode}\n` +
    `Valid for 5 minutes.\n\n` +
    `Security Warning: Do not share this code with anyone.\n` +
    `If you did not request this reset, please ignore this email safely.\n`;
  const html = createHtmlEmail({
    title: subject,
    heading: 'Jai Shri Krishna!',
    bodyText: 'Use the 6-digit password reset code below to reset your Yatra Sahayak account password:',
    code: resetCode,
    expiryMinutes: 5,
    isReset: true
  });

  const fbKeyRaw = (process.env.FIREBASE_API_KEY || '').trim();
  if (!isPlaceholderValue(fbKeyRaw) && fbKeyRaw.length > 10) {
    try {
      const res = await (options.fetchImpl || global.fetch)(
        `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${fbKeyRaw}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: toEmail })
        }
      );
      if (res.ok) {
        return { success: true, accepted: true, deliveryConfirmed: false, provider: 'firebase' };
      }
    } catch {
      // Fallback to Brevo if configured
    }
  }

  return dispatchViaBrevo({ toEmail, subject, text, html }, { fetchImpl: options.fetchImpl });
}

module.exports = {
  generate6DigitEmailCode,
  getBrevoConfig,
  getEmailOtpAvailability,
  createHtmlEmail,
  sendEmailOtp,
  sendVerificationEmail,
  sendPasswordResetEmail,
  maskEmail
};
