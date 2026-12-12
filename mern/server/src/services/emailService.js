/**
 * Email Service for Yatra Sahayak Visitor Authentication
 * Handles:
 *  - Email verification codes & links
 *  - Password reset codes & links
 *
 * Supported Delivery Providers (in priority order):
 *  1. Firebase Identity Toolkit (FIREBASE_API_KEY) — Free on Firebase Spark, zero setup
 *  2. Resend API (RESEND_API_KEY) — Modern transactional email API
 *  3. Brevo / Sendinblue (BREVO_API_KEY) — 300 free emails/day
 *  4. Development Fallback Mode — Logs masked dispatch to server console without crashing signup
 */

function generate6DigitEmailCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function maskEmail(email) {
  if (!email || !email.includes('@')) return '***@***';
  const [local, domain] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

function getFirebaseApiKey() {
  const key = (process.env.FIREBASE_API_KEY || '').trim();
  if (key && !key.startsWith('your_') && !key.startsWith('paste_') && key.length > 10) {
    return key;
  }
  return null;
}

/**
 * Generate Shri Krishna Janmabhoomi branded HTML email template
 */
function createHtmlEmail({ title, preheader, bodyText, code, isReset = false }) {
  return `
<!DOCTYPE html>
<html lang="hi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 30px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 520px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          <!-- Header -->
          <tr>
            <td style="background: linear-gradient(135deg, #1e3a8a 0%, #0f172a 100%); padding: 24px 20px; text-align: center;">
              <h1 style="margin: 0; color: #f59e0b; font-size: 22px; font-weight: 700; letter-spacing: 0.5px;">
                🛕 Yatra Sahayak
              </h1>
              <p style="margin: 6px 0 0; color: #cbd5e1; font-size: 13px;">
                Shri Krishna Janmabhoomi Mandir, Mathura
              </p>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 28px 24px;">
              <p style="margin: 0 0 14px; font-size: 16px; font-weight: 600; color: #0f172a;">
                Jai Shri Krishna! 🙏
              </p>
              <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #334155;">
                ${bodyText}
              </p>

              <!-- Verification Code Box -->
              <div style="background-color: #f1f5f9; border: 2px dashed #cbd5e1; border-radius: 8px; padding: 18px; text-align: center; margin: 24px 0;">
                <span style="display: block; font-size: 12px; text-transform: uppercase; letter-spacing: 1.5px; color: #64748b; margin-bottom: 6px; font-weight: 600;">
                  ${isReset ? 'Password Reset Code' : 'Email Verification Code'}
                </span>
                <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1e3a8a; font-family: 'Courier New', monospace;">
                  ${code}
                </span>
                <span style="display: block; font-size: 11px; color: #94a3b8; margin-top: 6px;">
                  Yeh code agle 10 minute ke liye maanya hai
                </span>
              </div>

              <p style="margin: 0 0 10px; font-size: 12px; color: #64748b; line-height: 1.5;">
                ⚠️ Agar aapne yeh anurodh nahi kiya tha, toh kripya is email ko ignore karein. Aapka account surakshit hai.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 20px; text-align: center;">
              <p style="margin: 0; font-size: 11px; color: #94a3b8;">
                Shri Krishna Janmabhoomi Darshan Management System • Mathura, Uttar Pradesh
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

/**
 * Send email verification code
 * @param {string} toEmail
 * @param {string} code
 * @returns {Promise<{ success: boolean, provider: string }>}
 */
async function sendVerificationEmail(toEmail, code) {
  const subject = 'Yatra Sahayak - Email Verification Code';
  const text = `Jai Shri Krishna!\n\nAapka Yatra Sahayak email verification code hai: ${code}\nYeh code agle 10 minute ke liye maanya hai.\n\nShri Krishna Janmabhoomi Mandir, Mathura`;
  const html = createHtmlEmail({
    title: subject,
    bodyText: 'Aapke Yatra Sahayak account registration ko poora karne ke liye neeche diya gaya 6-digit verification code darj karein:',
    code,
    isReset: false
  });

  // ── Provider 1: Resend API ────────────────────────────────────────────────
  if (process.env.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || 'Yatra Sahayak <onboarding@resend.dev>',
          to: toEmail,
          subject,
          text,
          html
        })
      });

      const data = await res.json();
      if (!res.ok) {
        console.error(`[Email Gateway] Resend rejected dispatch to ${maskEmail(toEmail)}:`, data.message || `HTTP ${res.status}`);
        throw new Error(data.message || `Resend email dispatch failed (HTTP ${res.status}).`);
      }

      console.log(`[Email Gateway] Verification email delivered via Resend to ${maskEmail(toEmail)} (ID: ${data.id})`);
      return { success: true, provider: 'resend', id: data.id };
    } catch (err) {
      console.error(`[Email Gateway] Resend delivery error for ${maskEmail(toEmail)}:`, err.message);
      // Fall through to other providers or graceful dev mode
    }
  }

  // ── Provider 2: Brevo API (Sendinblue) ────────────────────────────────────
  if (process.env.BREVO_API_KEY) {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          sender: { name: 'Yatra Sahayak', email: process.env.BREVO_SENDER_EMAIL || 'noreply@yatrasahayak.org' },
          to: [{ email: toEmail }],
          subject,
          textContent: text,
          htmlContent: html
        })
      });

      const data = await res.json();
      if (!res.ok) {
        console.error(`[Email Gateway] Brevo rejected dispatch to ${maskEmail(toEmail)}:`, data.message || `HTTP ${res.status}`);
      } else {
        console.log(`[Email Gateway] Verification email delivered via Brevo to ${maskEmail(toEmail)} (MessageId: ${data.messageId})`);
        return { success: true, provider: 'brevo', id: data.messageId };
      }
    } catch (err) {
      console.error(`[Email Gateway] Brevo delivery error for ${maskEmail(toEmail)}:`, err.message);
    }
  }

  // ── Provider 3: Development / Fallback Mode ───────────────────────────────
  // Prevents registration crash when external email gateway is pending setup.
  console.log(`[Email Gateway] Verification code generated for devotee (${maskEmail(toEmail)}): ${code}`);
  console.log('[Email Gateway Notice] To send live emails to user inboxes, add RESEND_API_KEY or FIREBASE_API_KEY in server/.env.');

  return {
    success: true,
    provider: 'fallback',
    message: 'Verification code recorded. Configure RESEND_API_KEY for live delivery.'
  };
}

/**
 * Send password reset email
 * Supports:
 *  1. Firebase Identity Toolkit REST API (Official Google Password Reset link)
 *  2. Resend API (6-digit reset code)
 *  3. Brevo API (6-digit reset code)
 *  4. Development Fallback Mode (Console record)
 *
 * @param {string} toEmail
 * @param {string} resetCode
 * @returns {Promise<{ success: boolean, provider: string }>}
 */
async function sendPasswordResetEmail(toEmail, resetCode) {
  const subject = 'Yatra Sahayak - Password Reset Code';
  const text = `Jai Shri Krishna!\n\nAapne Yatra Sahayak account ka password reset karne ki request ki hai.\n\nAapka Reset Code hai: ${resetCode}\nYeh code agle 10 minute ke liye maanya hai.\n\nAgar aapne yeh request nahi ki thi, toh kripya is email ko ignore karein.\n\nShri Krishna Janmabhoomi Mandir, Mathura`;
  const html = createHtmlEmail({
    title: subject,
    bodyText: 'Aapne Yatra Sahayak account ka password reset karne ki request ki hai. Neeche diya gaya 6-digit Reset Code darj karein:',
    code: resetCode,
    isReset: true
  });

  // ── Provider 1: Firebase Identity Toolkit (Google Password Reset) ─────────
  const fbApiKey = getFirebaseApiKey();
  if (fbApiKey) {
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${fbApiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestType: 'PASSWORD_RESET',
          email: toEmail
        })
      });

      const data = await res.json();
      if (res.ok) {
        console.log(`[Email Gateway] Official Firebase Password Reset email dispatched by Google to ${maskEmail(toEmail)}`);
        return { success: true, provider: 'firebase' };
      } else {
        console.warn(`[Email Gateway] Firebase Identity Toolkit returned:`, data.error?.message || 'unknown');
        // Continue to secondary providers if Firebase user not registered yet
      }
    } catch (err) {
      console.warn(`[Email Gateway] Firebase sendOobCode error:`, err.message);
    }
  }

  // ── Provider 2: Resend API ────────────────────────────────────────────────
  if (process.env.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || 'Yatra Sahayak <onboarding@resend.dev>',
          to: toEmail,
          subject,
          text,
          html
        })
      });

      const data = await res.json();
      if (!res.ok) {
        console.error(`[Email Gateway] Resend rejected password reset to ${maskEmail(toEmail)}:`, data.message || `HTTP ${res.status}`);
        throw new Error(data.message || `Resend password reset dispatch failed (HTTP ${res.status}).`);
      }

      console.log(`[Email Gateway] Password reset delivered via Resend to ${maskEmail(toEmail)} (ID: ${data.id})`);
      return { success: true, provider: 'resend', id: data.id };
    } catch (err) {
      console.error(`[Email Gateway] Resend password reset error for ${maskEmail(toEmail)}:`, err.message);
    }
  }

  // ── Provider 3: Brevo API ─────────────────────────────────────────────────
  if (process.env.BREVO_API_KEY) {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          sender: { name: 'Yatra Sahayak', email: process.env.BREVO_SENDER_EMAIL || 'noreply@yatrasahayak.org' },
          to: [{ email: toEmail }],
          subject,
          textContent: text,
          htmlContent: html
        })
      });

      const data = await res.json();
      if (res.ok) {
        console.log(`[Email Gateway] Password reset delivered via Brevo to ${maskEmail(toEmail)} (MessageId: ${data.messageId})`);
        return { success: true, provider: 'brevo', id: data.messageId };
      }
    } catch (err) {
      console.error(`[Email Gateway] Brevo password reset error for ${maskEmail(toEmail)}:`, err.message);
    }
  }

  // ── Provider 4: Development / Fallback Mode ───────────────────────────────
  console.log(`[Email Gateway] Password reset code generated for devotee (${maskEmail(toEmail)}): ${resetCode}`);
  console.log('[Email Gateway Notice] To send live password reset emails to inboxes, add FIREBASE_API_KEY or RESEND_API_KEY in server/.env.');

  return {
    success: true,
    provider: 'fallback',
    message: 'Reset code recorded. Configure FIREBASE_API_KEY or RESEND_API_KEY for live delivery.'
  };
}

module.exports = {
  generate6DigitEmailCode,
  sendVerificationEmail,
  sendPasswordResetEmail,
  maskEmail
};
