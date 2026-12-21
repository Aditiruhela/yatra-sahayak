const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { env } = require('../config/env');
const User = require('../models/User');
const Family = require('../models/Family');
const OtpVerification = require('../models/OtpVerification');
const {
  sendSmsOtp,
  getSmsAvailability,
  verifyPhoneEmailCredential
} = require('../services/smsService');
const {
  generate6DigitEmailCode,
  getEmailOtpAvailability,
  sendEmailOtp,
  sendVerificationEmail,
  sendPasswordResetEmail,
  maskEmail
} = require('../services/emailService');
const {
  checkOtpResendCooldown,
  storeHashedOtp,
  verifyAndConsumeOtp
} = require('../services/otpSecurityService');
const { verifyGoogleToken } = require('../services/googleAuthService');
const { verifyFirebaseIdToken } = require('../services/firebaseAuthService');
const { shouldSkipLimiter } = require('../middleware/rateLimits');
const {
  validatePinFormat,
  hashAccessPin,
  verifyFamilyPin,
  isPredictablePin,
  requiresAdditionalOwnershipProof,
  isVerifiedAccountOwner,
  verifyLegacyOwnershipProof,
  buildPinLockKey,
  checkPinAttemptLock,
  recordFailedPinAttempt,
  clearPinAttemptLock
} = require('../services/pinSecurityService');

const JWT_SECRET = env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
const STAFF_ENROLLMENT_CODE = (process.env.STAFF_ENROLLMENT_CODE || '').trim();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateFamilyCode() {
  let res = '';
  for (let i = 0; i < 6; i++) {
    res += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
  }
  return res;
}

function normalizePhone(phone, countryCode = '+91') {
  if (!phone) return { cleanPhone: '', fullPhone: '' };
  const trimmed = typeof phone === 'string' ? phone.trim() : String(phone).trim();
  const cleanPhone = /^\d{10}$/.test(trimmed) ? trimmed : '';
  const cCode = (countryCode || '+91').trim();
  const fullPhone = cleanPhone ? `${cCode}${cleanPhone}` : '';
  return { cleanPhone, fullPhone, countryCode: cCode };
}

/**
 * issueAuthTokens(user, res)
 *
 * Signs:
 * 1. 15-minute access token (stored in httpOnly cookie + returned in response)
 * 2. 7-day refresh token (stored in httpOnly cookie with rotation)
 *
 * WHY:
 * 15m access token minimizes impact if stolen; httpOnly flag prevents XSS JavaScript attacks.
 */
function resolveCookieOptions(res) {
  const isProd = env.NODE_ENV === 'production';
  const req = res?.req;
  const proto = req?.headers?.['x-forwarded-proto'] || (req?.secure ? 'https' : 'http');
  const isHttps = Boolean(req?.secure || String(proto).toLowerCase().includes('https'));

  let isCrossOrigin = false;
  const originHeader = req?.headers?.origin;
  const hostHeader = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  if (originHeader && hostHeader) {
    try {
      isCrossOrigin = new URL(originHeader).host !== String(hostHeader).split(',')[0].trim();
    } catch {
      isCrossOrigin = false;
    }
  }

  const sameSite = env.COOKIE_SAME_SITE || (isProd && isCrossOrigin && isHttps ? 'none' : 'lax');
  const secure = sameSite === 'none' ? true : (isProd && isHttps);

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/'
  };
}

function issueAuthTokens(user, res = null) {
  const role = user.role === 'visitor' ? 'pilgrim' : (user.role || 'pilgrim');
  const userIdStr = user._id ? user._id.toString() : (user.id || user.userId);
  const tokenVersion = Number.isFinite(user.tokenVersion) ? user.tokenVersion : 0;

  const accessPayload = {
    id: userIdStr,
    userId: userIdStr,
    visitorId: userIdStr,
    username: user.username || null,
    phone: user.phone || null,
    email: user.email || null,
    role,
    name: user.name || 'Shraddhalu',
    familyCode: user.familyCode || null,
    tv: tokenVersion
  };

  const accessToken = jwt.sign(accessPayload, env.JWT_ACCESS_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign(
    { id: userIdStr, role, tv: tokenVersion },
    env.JWT_REFRESH_SECRET,
    { expiresIn: '7d' }
  );

  if (res && typeof res.cookie === 'function') {
    const cookieBase = resolveCookieOptions(res);

    res.cookie('accessToken', accessToken, {
      ...cookieBase,
      maxAge: 15 * 60 * 1000 // 15 mins
    });

    res.cookie('refreshToken', refreshToken, {
      ...cookieBase,
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    });
  }

  return { accessToken, refreshToken };
}

function clearAuthCookies(res) {
  if (res && typeof res.clearCookie === 'function') {
    const cookieBase = resolveCookieOptions(res);
    res.clearCookie('accessToken', cookieBase);
    res.clearCookie('refreshToken', cookieBase);
  }
}

// Backwards compatibility wrapper
function createToken(user) {
  return issueAuthTokens(user).accessToken;
}

/**
 * Rate limiters:
 * - Uses Express `req.ip` resolved under `trust proxy: 1` behind Render TLS proxy.
 * - Sets standard `Retry-After` headers cleanly on all 429 rejections.
 */
function resolveRateLimitClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function sendRateLimitResponse(req, res, fallbackSeconds, message) {
  const resetTime = req.rateLimit?.resetTime;
  const retrySec = resetTime
    ? Math.max(1, Math.ceil((new Date(resetTime).getTime() - Date.now()) / 1000))
    : fallbackSeconds;
  res.setHeader('Retry-After', String(retrySec));
  return res.status(429).json({
    error: message,
    retryAfterSeconds: retrySec
  });
}

const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 35,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => `login_ip:${resolveRateLimitClientIp(req)}`,
  handler: (req, res) => sendRateLimitResponse(
    req,
    res,
    900,
    'Bahut zyada login prayas. Kripya kuch samay baad prayas karein.'
  )
});

const interimLoginLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => {
    const rawCode = (req.body && req.body.familyCode) ? String(req.body.familyCode).toUpperCase().trim() : 'NOCODE';
    return `${resolveRateLimitClientIp(req)}_${rawCode}`;
  },
  handler: (req, res) => sendRateLimitResponse(
    req,
    res,
    3600,
    'Bahut zyada login prayas. Kripya 1 ghante baad prayas karein (Rate limit: 5 attempts/hour).'
  )
});

const otpSendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => {
    const phone = (req.body && req.body.phone) ? String(req.body.phone).trim() : 'NOPHONE';
    return `${resolveRateLimitClientIp(req)}_${phone}`;
  },
  handler: (req, res) => sendRateLimitResponse(
    req,
    res,
    3600,
    'Bahut zyada OTP anurodh. Kripya baad mein prayas karein.'
  )
});

const emailOtpSendIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour per IP
  max: 25,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => `email_ip:${resolveRateLimitClientIp(req)}`,
  handler: (req, res) => sendRateLimitResponse(
    req,
    res,
    3600,
    'Bahut zyada email verification anurodh. Kripya kuch samay baad prayas karein.'
  )
});

const emailOtpSendIdentifierLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour per IP + email
  max: 5,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => {
    const rawEmail = (req.body && req.body.email) ? String(req.body.email).toLowerCase().trim() : 'NOEMAIL';
    return `email_id:${resolveRateLimitClientIp(req)}_${rawEmail}`;
  },
  handler: (req, res) => sendRateLimitResponse(
    req,
    res,
    3600,
    'Is email ke liye bahut saare OTP bheje ja chuke hain. Kripya 1 ghante baad prayas karein.'
  )
});

const otpVerifyIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => `otp_verify:${resolveRateLimitClientIp(req)}`,
  handler: (req, res) => sendRateLimitResponse(
    req,
    res,
    900,
    'Bahut zyada verification prayas. Kripya kuch minute baad prayas karein.'
  )
});

/**
 * POST /api/auth/interim-login
 * Interim login while SMS is unconfigured: allow login by (familyCode + full phone).
 * Rate-limited to 5 attempts/hour/IP+code.
 */
async function interimLogin(req, res) {
  try {
    const { familyCode, phone } = req.body;
    if (!familyCode || !phone) {
      return res.status(400).json({ error: 'Family Code aur Mobile Number dono zaroori hain.' });
    }

    const code = familyCode.toUpperCase().trim();
    const { cleanPhone } = normalizePhone(phone);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ error: 'Kripya maanya 10-digit mobile number darj karein.' });
    }

    // Lookup family matching familyCode and leadPhone
    const family = await Family.findOne({
      familyCode: code,
      leadPhone: cleanPhone
    });

    if (!family) {
      return res.status(401).json({ error: 'Galat Family Code ya Mobile Number.' });
    }

    // Find or link devotee user
    let user = await User.findOne({ phone: cleanPhone });
    if (!user) {
      user = await User.create({
        name: family.familyName,
        phone: cleanPhone,
        role: 'pilgrim',
        familyCode: family.familyCode,
        isPhoneVerified: true,
        authProviders: ['local']
      });
      family.userId = user._id;
      await family.save();
    } else {
      if (!user.familyCode) {
        user.familyCode = family.familyCode;
      }
      if (user.role === 'visitor') {
        user.role = 'pilgrim';
      }
      await user.save();
    }

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject()
    });
  } catch (err) {
    console.error('[Interim Login Error]', err);
    return res.status(500).json({ error: 'Interim sign-in failed. Kripya punah prayas karein.' });
  }
}

function isPlaceholderOrTestEmail(val) {
  const clean = (val || '').trim().toLowerCase();
  return !clean || clean.endsWith('.test') || clean.includes('example.com') || clean.startsWith('your_');
}

function isPlaceholderSecret(val) {
  const clean = (val || '').trim().toLowerCase();
  return !clean || clean.startsWith('your_') || clean.startsWith('paste_') || clean === 'changeme';
}

/**
 * Seed default accounts on startup ONLY if they do not already exist (strictly idempotent).
 * Never overwrites existing account passwords; marks seeded temporary accounts with mustChangePassword=true.
 */
async function seedDefaultUsers() {
  try {
    const pwAdmin = (process.env.ADMIN_PASSWORD || '').trim();
    if (pwAdmin && !isPlaceholderSecret(pwAdmin)) {
      const existingAdmin = await User.findOne({ username: 'admin' });
      if (!existingAdmin) {
        const adminHash = await bcrypt.hash(pwAdmin, 10);
        const rawAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
        await User.create({
          username: 'admin',
          ...(isPlaceholderOrTestEmail(rawAdminEmail) ? {} : { email: rawAdminEmail }),
          passwordHash: adminHash,
          mustChangePassword: true,
          name: 'Mandir Prabandhak (Admin)',
          role: 'admin',
          authProviders: ['local']
        });
        console.log('[Auth] Admin account initialized from ADMIN_PASSWORD env var (password change recommended on first login).');
      } else {
        console.log('[Auth] Existing admin account preserved.');
      }
    } else {
      console.log('[Auth] ADMIN_PASSWORD not set; skipping automatic admin seed (use npm run setup-admin).');
    }

    const pwStaff = (process.env.STAFF_PASSWORD || '').trim();
    if (pwStaff && !isPlaceholderSecret(pwStaff)) {
      const existingStaff = await User.findOne({ username: 'staff' });
      if (!existingStaff) {
        const staffHash = await bcrypt.hash(pwStaff, 10);
        const rawStaffEmail = (process.env.STAFF_EMAIL || '').trim().toLowerCase();
        await User.create({
          username: 'staff',
          ...(isPlaceholderOrTestEmail(rawStaffEmail) ? {} : { email: rawStaffEmail }),
          passwordHash: staffHash,
          mustChangePassword: true,
          name: 'Gate Sevadar (Staff)',
          role: 'staff',
          authProviders: ['local']
        });
        console.log('[Auth] Staff account initialized from STAFF_PASSWORD env var (password change recommended on first login).');
      } else {
        console.log('[Auth] Existing staff account preserved.');
      }
    } else {
      console.log('[Auth] STAFF_PASSWORD not set; skipping automatic staff seed.');
    }
  } catch (err) {
    console.error('[Auth Seed Error]', err);
  }
}

/**
 * POST /api/auth/change-password
 * Authenticated users (including first-login temporary admin/staff) rotate their password securely.
 */
async function changePassword(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Current password aur naya password dono zaroori hain.' });
    }

    const trimmedNew = newPassword.trim();
    if (trimmedNew.length < 8) {
      return res.status(400).json({ error: 'Naya password kam se kam 8 aksharon ka hona chahiye.' });
    }

    if (trimmedNew === String(currentPassword).trim()) {
      return res.status(400).json({ error: 'Naya password purane password se alag hona chahiye.' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User nahi mila.' });
    }

    if (user.passwordHash) {
      const valid = await user.comparePassword(String(currentPassword));
      if (!valid) {
        return res.status(401).json({ error: 'Current password galat hai.' });
      }
    }

    user.passwordHash = await bcrypt.hash(trimmedNew, 10);
    user.mustChangePassword = false;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      message: 'Password safaltapoorvak badal diya gaya hai.',
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject()
    });
  } catch (err) {
    console.error('[Change Password Error]', err);
    return res.status(500).json({ error: 'Password update nahi ho saka.' });
  }
}

/**
 * Universal Login (supports Username, Phone, or Email + Password)
 */
async function loginUser(req, res) {
  try {
    const { username, password, phone, email } = req.body;
    const identifier = (username || email || phone || '').toLowerCase().trim();

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Username/Email/Phone aur Password zaroori hain.' });
    }

    // Lookup user by username, email, or phone
    const user = await User.findOne({
      $or: [
        { username: identifier },
        { email: identifier },
        { phone: identifier }
      ]
    });

    if (user) {
      const match = await user.comparePassword(password);
      if (!match) {
        return res.status(401).json({ error: 'Galat credentials ya password.' });
      }

      const tokens = issueAuthTokens(user, res);
      return res.json({
        success: true,
        token: tokens.accessToken,
        accessToken: tokens.accessToken,
        user: user.toSafeObject()
      });
    }

    // Legacy fallback for phone numbers with Family booking accessPin
    const cleanPhone = /^\d{10}$/.test(identifier) ? identifier : '';
    const family = cleanPhone ? await Family.findOne({ leadPhone: cleanPhone }) : null;
    if (family && (await verifyFamilyPin(family, password))) {
      if (requiresAdditionalOwnershipProof(family)) {
        return res.status(403).json({
          requiresAdditionalVerification: true,
          code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
          error: 'This booking requires additional ownership verification. Please sign in with Mobile OTP, Email OTP, or verify your booking receipt in My Bookings.'
        });
      }
      const hash = await bcrypt.hash(password, 10);
      const newUser = await User.create({
        phone: cleanPhone,
        name: family.familyName,
        passwordHash: hash,
        role: 'pilgrim',
        familyCode: family.familyCode,
        isPhoneVerified: true,
        authProviders: ['local']
      });

      family.userId = newUser._id;
      await family.save();

      const tokens = issueAuthTokens(newUser, res);
      return res.json({
        success: true,
        token: tokens.accessToken,
        accessToken: tokens.accessToken,
        user: newUser.toSafeObject()
      });
    }

    return res.status(401).json({ error: 'Galat username/phone ya password.' });
  } catch (err) {
    console.error('[Auth Login Error]', err);
    return res.status(500).json({ error: 'Sign in karne me asamarth. Kripya punah prayas karein.' });
  }
}

/**
 * Traditional Visitor Sign Up with Phone & Password (BUG FIXED: no username: null)
 */
async function registerVisitor(req, res) {
  try {
    const { name, phone, password, familyName, countryCode } = req.body;

    if (!name || !phone || !password) {
      return res.status(400).json({ error: 'Naam, mobile number, aur password zaroori hain.' });
    }

    const { cleanPhone, cCode } = normalizePhone(phone, countryCode);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ error: 'Kripya maanya 10-digit mobile number darj karein.' });
    }

    // Check if user already exists
    const existing = await User.findOne({ phone: cleanPhone });
    if (existing) {
      return res.status(409).json({
        error: 'Is mobile number se pehle se account bana hua hai. Kripya Sign In karein.'
      });
    }

    const hash = await bcrypt.hash(password.trim(), 10);
    if (/^\d{4,6}$/.test(password.trim()) && isPredictablePin(password.trim())) {
      return res.status(400).json({
        error: 'Please choose a stronger personal 4 to 6 digit Access PIN instead of common defaults like 1234 or repeated digits.'
      });
    }
    const pinHash = /^\d{4,6}$/.test(password.trim()) ? await hashAccessPin(password.trim()) : null;
    const finalFamilyName = (familyName && familyName.trim()) ? familyName.trim() : `${name.trim()} Parivar`;

    // Check existing Family booking to link
    let family = await Family.findOne({ leadPhone: cleanPhone });
    let familyCode;
    if (family) {
      familyCode = family.familyCode;
      if (pinHash) {
        family.accessPin = null;
        family.accessPinHash = pinHash;
        await family.save();
      }
    } else {
      familyCode = generateFamilyCode();
      family = await Family.create({
        familyCode,
        familyName: finalFamilyName,
        leadPhone: cleanPhone,
        accessPin: null,
        accessPinHash: pinHash,
        members: [{ name: name.trim(), hasPhone: true }],
        bookings: [],
        source: 'web'
      });
    }

    // CRITICAL: Do NOT set username field at all for visitors!
    // This prevents E11000 duplicate key error { username: null } under sparse unique index.
    const newUser = await User.create({
      phone: cleanPhone,
      countryCode: cCode,
      name: name.trim(),
      passwordHash: hash,
      role: 'visitor',
      familyCode,
      authProviders: ['local'],
      isPhoneVerified: false
    });

    family.userId = newUser._id;
    await family.save();

    const token = createToken(newUser);
    return res.status(201).json({
      success: true,
      token,
      user: newUser.toSafeObject()
    });
  } catch (err) {
    console.error('[Auth Register Error]', err);
    if (err.code === 11000) {
      return res.status(409).json({ error: 'Yeh mobile number pehle se registered hai. Kripya Sign In karein.' });
    }
    return res.status(500).json({ error: 'Account banane me asamarth. Kripya punah prayas karein.' });
  }
}

/**
 * ── VISITOR FLOW A: MOBILE NUMBER + SMS OTP ────────────────────────────────
 */

/**
 * Shared helper: ensure visitor Family record exists cleanly for verified phone/email login.
 */
async function ensureVerifiedPilgrimSession({ user, verifiedName, cleanPhone = null, cleanEmail = null, familyName = null }) {
  if (!user) return null;

  // Never allow OTP or social flows to grant or elevate staff/admin sessions
  if (!['pilgrim', 'visitor'].includes(user.role)) {
    const err = new Error('Staff and administrator accounts cannot sign in through visitor OTP authentication.');
    err.statusCode = 403;
    throw err;
  }

  user.role = 'pilgrim';
  if (!user.familyCode) {
    // Only auto-link guest Family by verified phone or existing userId match (never by unverified identifier)
    let family = await Family.findOne({ userId: user._id });
    if (!family && cleanPhone) {
      family = await Family.findOne({ leadPhone: cleanPhone });
    }
    if (!family) {
      const fCode = generateFamilyCode();
      const fName = (familyName && familyName.trim()) || (user.name ? `${user.name} Parivar` : 'Shraddhalu Parivar');
      family = await Family.create({
        familyCode: fCode,
        familyName: fName,
        leadPhone: cleanPhone || cleanEmail || 'EmailUser',
        ownerEmail: cleanEmail || user.email || null,
        userId: user._id,
        accessPin: null,
        accessPinHash: null,
        members: [{ name: verifiedName || user.name || 'Shraddhalu', hasPhone: Boolean(cleanPhone) }],
        bookings: [],
        source: 'web'
      });
    } else if (!family.userId) {
      family.userId = user._id;
      await family.save();
    }
    user.familyCode = family.familyCode;
  }
  await user.save();
  return user;
}

/**
 * GET /api/auth/providers
 * Public capability discovery for LoginPage (returns public CLIENT_ID only when available; zero secrets).
 */
async function getAuthProvidersStatus(req, res) {
  try {
    const [smsAvail, emailAvail] = await Promise.all([
      getSmsAvailability(),
      getEmailOtpAvailability()
    ]);

    return res.json({
      familyCodeLogin: { enabled: true },
      mobileOtp: {
        enabled: smsAvail.available,
        provider: smsAvail.provider,
        mode: smsAvail.mode,
        clientId: smsAvail.available ? smsAvail.clientId : null,
        status: smsAvail.status,
        countryDefault: '+91',
        reason: smsAvail.reason || null,
        fallbackChannel: smsAvail.fallbackChannel || 'email_otp',
        dailyUsed: smsAvail.dailyUsed,
        dailyCap: smsAvail.dailyCap,
        monthlyUsed: smsAvail.monthlyUsed,
        monthlyCap: smsAvail.monthlyCap,
        freeExpiresAt: smsAvail.freeExpiresAt || null
      },
      emailOtp: {
        enabled: emailAvail.available,
        provider: emailAvail.provider,
        status: emailAvail.status,
        reason: emailAvail.reason || null,
        otpValidityMinutes: 5,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
        dailyUsed: emailAvail.dailyUsed,
        dailyCap: emailAvail.dailyCap,
        dailyRemaining: emailAvail.dailyRemaining ?? 0
      }
    });
  } catch (err) {
    console.error('[Auth Providers Error]', err.message);
    return res.status(500).json({ error: 'Unable to determine authentication provider availability.' });
  }
}

/**
 * ── VISITOR FLOW A: REAL MOBILE OTP (Phone.Email Hosted Widget) ─────────────
 */

/**
 * POST /api/auth/otp/send (Legacy endpoint)
 * Never returns false OTP delivery success when no server-side SMS was actually sent.
 */
async function sendPhoneOtp(req, res) {
  try {
    const smsRes = await sendSmsOtp(req.body?.phone);
    const httpCode = smsRes.widgetRequired ? 400 : 503;
    return res.status(httpCode).json({
      success: false,
      delivered: false,
      status: smsRes.status || 'OTP_NOT_CONFIGURED',
      widgetRequired: Boolean(smsRes.widgetRequired),
      clientId: smsRes.clientId || null,
      fallbackChannel: smsRes.fallbackChannel || 'email_otp',
      error: smsRes.message || 'SMS OTP service is unavailable. Please use Phone.Email verification widget or Email OTP.'
    });
  } catch (err) {
    console.error('[Send Phone OTP Error]', err.message);
    return res.status(503).json({
      success: false,
      delivered: false,
      fallbackChannel: 'email_otp',
      error: 'SMS sign-in is temporarily unavailable. Please try Email OTP or Family Code Login.'
    });
  }
}

/**
 * POST /api/auth/phone/verify-widget
 * Securely verifies Phone.Email `user_json_url` or `phtoken` server-side.
 * Never trusts client-supplied phone/countryCode fields.
 */
async function verifyPhoneWidget(req, res) {
  try {
    const { user_json_url, userJsonUrl, phtoken, name, familyName } = req.body || {};
    const verified = await verifyPhoneEmailCredential({
      userJsonUrl: user_json_url || userJsonUrl,
      phtoken
    });

    if (!verified.success) {
      return res.status(verified.statusCode || 401).json({
        success: false,
        status: verified.status,
        fallbackChannel: verified.fallbackChannel || 'email_otp',
        error: verified.error
      });
    }

    const cleanPhone = verified.cleanPhone;
    const cCode = verified.countryCode;

    let user = await User.findOne({ phone: cleanPhone });
    let isNewUser = false;

    if (user) {
      if (!['pilgrim', 'visitor'].includes(user.role)) {
        return res.status(403).json({
          error: 'Staff and administrator accounts cannot sign in through visitor OTP authentication.'
        });
      }
      user.isPhoneVerified = true;
      user.countryCode = cCode;
      if (!user.authProviders.includes('phone_otp')) {
        user.authProviders.push('phone_otp');
      }
      await ensureVerifiedPilgrimSession({ user, verifiedName: verified.name, cleanPhone });
    } else {
      isNewUser = true;
      const finalName = (name && name.trim()) || verified.name || 'Shraddhalu';
      const finalFamilyName = (familyName && familyName.trim()) ? familyName.trim() : `${finalName} Parivar`;

      // Verified phone preserves any guest bookings associated with that verified leadPhone
      let family = await Family.findOne({ leadPhone: cleanPhone });
      let familyCode;
      if (family && !family.userId) {
        familyCode = family.familyCode;
      } else {
        familyCode = generateFamilyCode();
        family = await Family.create({
          familyCode,
          familyName: finalFamilyName,
          leadPhone: cleanPhone,
          accessPin: null,
          accessPinHash: null,
          members: [{ name: finalName, hasPhone: true }],
          bookings: [],
          source: 'web'
        });
      }

      try {
        user = await User.create({
          name: finalName,
          phone: cleanPhone,
          countryCode: cCode,
          isPhoneVerified: true,
          role: 'pilgrim',
          familyCode,
          authProviders: ['phone_otp']
        });
        family.userId = user._id;
        await family.save();
      } catch (dupErr) {
        if (dupErr.code === 11000) {
          user = await User.findOne({ phone: cleanPhone });
          if (user && !['pilgrim', 'visitor'].includes(user.role)) {
            return res.status(403).json({ error: 'Staff and administrator accounts cannot sign in via visitor OTP.' });
          }
          isNewUser = false;
        } else {
          throw dupErr;
        }
      }
    }

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      provider: 'phone_email',
      verifiedPhone: verified.maskedPhone,
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject(),
      isNewUser
    });
  } catch (err) {
    if (err.statusCode === 403) {
      return res.status(403).json({ error: err.message });
    }
    console.error('[Verify Phone Widget Error]', err.message);
    return res.status(500).json({ error: 'Mobile verification error. Kripya punah prayas karein.' });
  }
}

/**
 * POST /api/auth/otp/verify
 * Accepts Phone.Email credentials (`user_json_url` / `phtoken`) safely; rejects legacy unverified requests.
 */
async function verifyPhoneOtp(req, res) {
  if (req.body?.user_json_url || req.body?.userJsonUrl || req.body?.phtoken) {
    return verifyPhoneWidget(req, res);
  }
  return res.status(400).json({
    success: false,
    widgetRequired: true,
    fallbackChannel: 'email_otp',
    error: 'Direct phone OTP verification requires the Phone.Email verified credential (user_json_url). Please complete SMS verification via the Phone.Email button or use Email OTP.'
  });
}

/**
 * ── VISITOR FLOW B: REAL EMAIL OTP (Brevo Transactional API) ────────────────
 */

function isValidEmailAddress(email) {
  if (!email || typeof email !== 'string') return false;
  const clean = email.trim();
  if (clean.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

/**
 * POST /api/auth/email/send-otp
 * Generates CSPRNG 6-digit OTP, dispatches via Brevo API, stores HMAC-SHA256 hash only after acceptance,
 * enforces 60s resend cooldown, 5-min TTL, free-tier daily quota, and prevents account enumeration.
 */
async function sendEmailOtpHandler(req, res) {
  try {
    const rawEmail = req.body?.email;
    const cleanEmail = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

    if (!isValidEmailAddress(cleanEmail)) {
      return res.status(400).json({ error: 'Kripya valid email address darj karein (Gmail, Outlook, Yahoo, etc.).' });
    }

    const availability = await getEmailOtpAvailability();
    if (!availability.available) {
      return res.status(503).json({
        success: false,
        status: availability.status,
        fallbackChannel: 'phone_email',
        error: availability.reason
      });
    }

    const cooldown = await checkOtpResendCooldown(cleanEmail, 'email_otp');
    if (!cooldown.allowed) {
      return res.status(429).json({
        success: false,
        status: 'RESEND_COOLDOWN',
        waitSeconds: cooldown.waitSeconds,
        error: `Naya verification code bhejne ke liye kripya ${cooldown.waitSeconds} second prateeksha karein.`
      });
    }

    const otpCode = generate6DigitEmailCode();
    const dispatchRes = await sendEmailOtp(cleanEmail, otpCode, { purpose: 'login' });

    if (!dispatchRes.success || !dispatchRes.accepted) {
      return res.status(503).json({
        success: false,
        accepted: false,
        deliveryConfirmed: false,
        status: dispatchRes.status || 'EMAIL_DISPATCH_FAILED',
        fallbackChannel: 'phone_email',
        error: dispatchRes.error || 'Email verification code bhejne me asamarth. Kripya Mobile OTP ya Family Code use karein.'
      });
    }

    // Store keyed OTP hash cleanly AFTER Brevo accepts request (invalidating older OTPs)
    await storeHashedOtp({
      channel: 'email',
      target: cleanEmail,
      type: 'email_otp',
      purpose: 'login',
      code: otpCode,
      ttlMs: 5 * 60 * 1000,
      cooldownMs: 60 * 1000,
      maxAttempts: 5
    });

    const maskedEmail = maskEmail(cleanEmail);
    // Identical shape for new/existing users -> zero account enumeration
    return res.json({
      success: true,
      accepted: true,
      deliveryConfirmed: false,
      provider: 'brevo',
      messageId: dispatchRes.messageId,
      maskedEmail,
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
      message: `Verification code request accepted by Brevo for ${maskedEmail}. Check inbox or spam folder (acceptance does not confirm inbox placement; valid for 5 minutes).`
    });
  } catch (err) {
    console.error('[Send Email OTP Error]', err.message);
    return res.status(500).json({ error: 'Email OTP request failed. Kripya punah prayas karein.' });
  }
}

/**
 * POST /api/auth/email/verify-otp
 * Atomic single-use OTP check (5 attempts max, 5-min TTL), passwordless pilgrim sign-in/up.
 */
async function verifyEmailOtpHandler(req, res) {
  try {
    const rawEmail = req.body?.email;
    const rawCode = req.body?.code ?? req.body?.otp;
    const { name, familyName } = req.body || {};

    const cleanEmail = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';
    const cleanCode = rawCode != null ? String(rawCode).trim() : '';

    if (!isValidEmailAddress(cleanEmail) || !/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'Valid email address aur 6-digit verification code zaroori hain.' });
    }

    const verification = await verifyAndConsumeOtp({
      channel: 'email',
      target: cleanEmail,
      type: 'email_otp',
      submittedCode: cleanCode,
      maxAttempts: 5
    });

    if (!verification.valid) {
      return res.status(verification.statusCode || 400).json({
        success: false,
        status: verification.reason,
        error: verification.error
      });
    }

    let user = await User.findOne({ email: cleanEmail });
    let isNewUser = false;

    if (user) {
      if (!['pilgrim', 'visitor'].includes(user.role)) {
        return res.status(403).json({
          error: 'Staff and administrator accounts cannot sign in through visitor Email OTP authentication.'
        });
      }
      user.isEmailVerified = true;
      if (!user.authProviders.includes('email')) {
        user.authProviders.push('email');
      }
      await ensureVerifiedPilgrimSession({ user, cleanEmail });
    } else {
      isNewUser = true;
      const defaultName = (name && name.trim()) || cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9 ]/g, ' ').trim() || 'Shraddhalu';
      const finalFamilyName = (familyName && familyName.trim()) ? familyName.trim() : `${defaultName} Parivar`;
      const familyCode = generateFamilyCode();

      try {
        user = await User.create({
          name: defaultName,
          email: cleanEmail,
          isEmailVerified: true,
          role: 'pilgrim',
          familyCode,
          authProviders: ['email']
        });

        await Family.create({
          familyCode,
          familyName: finalFamilyName,
          leadPhone: 'EmailUser',
          ownerEmail: cleanEmail,
          userId: user._id,
          accessPin: null,
          accessPinHash: null,
          members: [{ name: defaultName, hasPhone: false }],
          bookings: [],
          source: 'web'
        });
      } catch (dupErr) {
        if (dupErr.code === 11000) {
          user = await User.findOne({ email: cleanEmail });
          if (user && !['pilgrim', 'visitor'].includes(user.role)) {
            return res.status(403).json({ error: 'Staff and administrator accounts cannot sign in via visitor OTP.' });
          }
          isNewUser = false;
        } else {
          throw dupErr;
        }
      }
    }

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      provider: 'brevo_email_otp',
      verifiedEmail: maskEmail(cleanEmail),
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject(),
      isNewUser
    });
  } catch (err) {
    if (err.statusCode === 403) {
      return res.status(403).json({ error: err.message });
    }
    console.error('[Verify Email OTP Error]', err.message);
    return res.status(500).json({ error: 'Email OTP verification fail hui. Kripya punah prayas karein.' });
  }
}

/**
 * ── AUTHENTICATED ACCOUNT LINKING (REQUIRES EXPLICIT VERIFICATION) ──────────
 */

/**
 * POST /api/auth/link/phone
 * Authenticated pilgrim links a +91 phone verified by Phone.Email (never trusts unverified phone input).
 */
async function linkPhoneToAccount(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });
    if (!['pilgrim', 'visitor'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Only pilgrim accounts can link visitor identifiers via OTP.' });
    }

    const verified = await verifyPhoneEmailCredential({
      userJsonUrl: req.body?.user_json_url || req.body?.userJsonUrl,
      phtoken: req.body?.phtoken
    });

    if (!verified.success) {
      return res.status(verified.statusCode || 400).json({
        success: false,
        status: verified.status,
        error: verified.error
      });
    }

    const conflictUser = await User.findOne({ phone: verified.cleanPhone, _id: { $ne: userId } });
    if (conflictUser) {
      return res.status(409).json({
        error: 'This verified mobile number already belongs to another account. Automatic account merging is disabled.'
      });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User account not found.' });

    user.phone = verified.cleanPhone;
    user.countryCode = verified.countryCode;
    user.isPhoneVerified = true;
    if (!user.authProviders.includes('phone_otp')) user.authProviders.push('phone_otp');
    await user.save();

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      verifiedPhone: verified.maskedPhone,
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject()
    });
  } catch (err) {
    console.error('[Link Phone Error]', err.message);
    return res.status(500).json({ error: 'Unable to link mobile number.' });
  }
}

/**
 * POST /api/auth/link/email/send-otp
 * Dispatches Brevo OTP before linking an email address to the authenticated pilgrim account.
 */
async function sendLinkEmailOtp(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    if (!isValidEmailAddress(cleanEmail)) {
      return res.status(400).json({ error: 'Kripya valid email address darj karein.' });
    }

    const availability = await getEmailOtpAvailability();
    if (!availability.available) {
      return res.status(503).json({ success: false, status: availability.status, error: availability.reason });
    }

    const cooldown = await checkOtpResendCooldown(cleanEmail, 'email_link');
    if (!cooldown.allowed) {
      return res.status(429).json({
        success: false,
        status: 'RESEND_COOLDOWN',
        waitSeconds: cooldown.waitSeconds,
        error: `Kripya ${cooldown.waitSeconds} second baad naya code mangwayein.`
      });
    }

    const otpCode = generate6DigitEmailCode();
    const dispatchRes = await sendEmailOtp(cleanEmail, otpCode, { purpose: 'link' });
    if (!dispatchRes.success || !dispatchRes.accepted) {
      return res.status(503).json({
        success: false,
        accepted: false,
        status: dispatchRes.status,
        error: dispatchRes.error || 'Email verification dispatch failed.'
      });
    }

    await storeHashedOtp({
      channel: 'email',
      target: cleanEmail,
      type: 'email_link',
      purpose: 'link',
      code: otpCode,
      ttlMs: 5 * 60 * 1000,
      cooldownMs: 60 * 1000,
      maxAttempts: 5
    });

    return res.json({
      success: true,
      accepted: true,
      deliveryConfirmed: false,
      maskedEmail: maskEmail(cleanEmail),
      expiresInSeconds: 300,
      resendCooldownSeconds: 60
    });
  } catch (err) {
    return res.status(500).json({ error: 'Email link OTP dispatch failed.' });
  }
}

/**
 * POST /api/auth/link/email
 * Verifies the email OTP and attaches the verified email to the authenticated pilgrim account.
 */
async function linkEmailToAccount(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });
    if (!['pilgrim', 'visitor'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Only pilgrim accounts can link visitor identifiers via OTP.' });
    }

    const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    const cleanCode = req.body?.code != null ? String(req.body.code).trim() : '';
    if (!isValidEmailAddress(cleanEmail) || !/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'Valid email aur 6-digit OTP code zaroori hain.' });
    }

    const verification = await verifyAndConsumeOtp({
      channel: 'email',
      target: cleanEmail,
      type: 'email_link',
      submittedCode: cleanCode,
      maxAttempts: 5
    });

    if (!verification.valid) {
      return res.status(verification.statusCode || 400).json({
        success: false,
        status: verification.reason,
        error: verification.error
      });
    }

    const conflictUser = await User.findOne({ email: cleanEmail, _id: { $ne: userId } });
    if (conflictUser) {
      return res.status(409).json({
        error: 'This verified email already belongs to another account. Automatic account merging is disabled.'
      });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User account not found.' });

    user.email = cleanEmail;
    user.isEmailVerified = true;
    if (!user.authProviders.includes('email')) user.authProviders.push('email');
    await user.save();

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      verifiedEmail: maskEmail(cleanEmail),
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject()
    });
  } catch (err) {
    console.error('[Link Email Error]', err.message);
    return res.status(500).json({ error: 'Unable to link email address.' });
  }
}

/**
 * ── VISITOR FLOW: LEGACY EMAIL & PASSWORD ───────────────────────────────────
 */

/**
 * Register with Email & Password
 */
async function registerWithEmail(req, res) {
  try {
    const { name, email, password, familyName } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Naam, email, aur password zaroori hain.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Kripya sahi email address darj karein.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password kam se kam 6 characters ka hona chahiye.' });
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({ error: 'Is email se pehle se account bana hua hai. Kripya Sign In karein.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const familyCode = generateFamilyCode();
    const finalFamilyName = (familyName && familyName.trim()) ? familyName.trim() : `${name.trim()} Parivar`;

    // Create user without username
    const newUser = await User.create({
      name: name.trim(),
      email: cleanEmail,
      passwordHash: hash,
      role: 'visitor',
      familyCode,
      authProviders: ['email'],
      isEmailVerified: false
    });

    await Family.create({
      familyCode,
      familyName: finalFamilyName,
      leadPhone: 'EmailUser',
      ownerEmail: cleanEmail,
      userId: newUser._id,
      accessPin: null,
      accessPinHash: null,
      members: [{ name: name.trim(), hasPhone: false }],
      bookings: [],
      source: 'web'
    });

    // Send email verification code cleanly via Brevo + keyed OTP hash
    const verifyCode = generate6DigitEmailCode();
    const emailDispatch = await sendVerificationEmail(cleanEmail, verifyCode);
    if (emailDispatch.success && emailDispatch.accepted) {
      await storeHashedOtp({
        channel: 'email',
        target: cleanEmail,
        type: 'email_verify',
        purpose: 'verify',
        code: verifyCode,
        ttlMs: 5 * 60 * 1000,
        cooldownMs: 60 * 1000,
        maxAttempts: 5
      });
    }

    const token = createToken(newUser);

    return res.status(201).json({
      success: true,
      token,
      user: newUser.toSafeObject()
    });
  } catch (err) {
    console.error('[Email Register Error]', err);
    if (err.code === 11000) {
      return res.status(409).json({ error: 'Yeh email pehle se registered hai.' });
    }
    return res.status(500).json({ error: 'Registration failed. Kripya punah prayas karein.' });
  }
}

/**
 * Login with Email & Password
 */
async function loginWithEmail(req, res) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email aur password zaroori hain.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail });

    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: 'Galat email ya password.' });
    }

    const match = await user.comparePassword(password);
    if (!match) {
      return res.status(401).json({ error: 'Galat email ya password.' });
    }

    const token = createToken(user);
    return res.json({ success: true, token, user: user.toSafeObject() });
  } catch (err) {
    console.error('[Email Login Error]', err);
    return res.status(500).json({ error: 'Sign in me truti aayi.' });
  }
}

/**
 * Verify Email Code
 */
async function verifyEmail(req, res) {
  try {
    const { email, code } = req.body;
    if (!email || !code) {
      return res.status(400).json({ error: 'Email aur verification code zaroori hain.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const check = await verifyAndConsumeOtp({
      channel: 'email',
      target: cleanEmail,
      type: 'email_verify',
      submittedCode: code,
      maxAttempts: 5
    });

    if (!check.valid) {
      return res.status(check.statusCode || 400).json({ error: check.error });
    }

    await User.updateOne({ email: cleanEmail }, { $set: { isEmailVerified: true } });

    return res.json({ success: true, message: 'Email safaltapoorvak verify ho gaya!' });
  } catch (err) {
    console.error('[Verify Email Error]', err);
    return res.status(500).json({ error: 'Email verification me truti aayi.' });
  }
}

/**
 * Forgot Password (Sends Reset Code)
 */
async function forgotPassword(req, res) {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'Email address zaroori hai.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail });

    if (user) {
      const resetCode = generate6DigitEmailCode();
      const dispatch = await sendPasswordResetEmail(cleanEmail, resetCode);

      if (dispatch.success && dispatch.accepted) {
        await storeHashedOtp({
          channel: 'email',
          target: cleanEmail,
          type: 'password_reset',
          purpose: 'reset',
          code: resetCode,
          ttlMs: 5 * 60 * 1000,
          cooldownMs: 60 * 1000,
          maxAttempts: 5
        });
      }

      return res.json({
        success: true,
        message: 'Agar yeh email registered hai, toh password reset code bhej diya gaya hai.'
      });
    }

    // Generic response to prevent enumeration
    return res.json({
      success: true,
      message: 'Agar yeh email registered hai, toh password reset code bhej diya gaya hai.'
    });
  } catch (err) {
    console.error('[Forgot Password Error]', err);
    return res.status(500).json({ error: 'Password reset request process nahi ho saki.' });
  }
}

/**
 * Reset Password with Code
 */
async function resetPassword(req, res) {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ error: 'Email, reset code, aur naya password zaroori hain.' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Naya password kam se kam 6 characters ka hona chahiye.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const check = await verifyAndConsumeOtp({
      channel: 'email',
      target: cleanEmail,
      type: 'password_reset',
      submittedCode: code,
      maxAttempts: 5
    });

    if (!check.valid) {
      return res.status(check.statusCode || 400).json({ error: check.error });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(404).json({ error: 'User nahi mila.' });
    }

    user.passwordHash = hash;
    await user.save();

    return res.json({
      success: true,
      message: 'Password safaltapoorvak reset ho gaya! Ab naye password se Sign In karein.'
    });
  } catch (err) {
    console.error('[Reset Password Error]', err);
    return res.status(500).json({ error: 'Password reset karne me truti aayi.' });
  }
}

/**
 * ── VISITOR FLOW: FIREBASE AUTHENTICATION (Google, Email/Password, Phone) ─────
 * Verifies Firebase ID Token on backend and establishes application session.
 */
async function loginWithFirebase(req, res) {
  try {
    const { idToken, name, familyName } = req.body;
    if (!idToken) {
      return res.status(400).json({ error: 'Firebase ID token zaroori hai.' });
    }

    // Authoritative verification via Firebase / Google Identity Toolkit
    const verified = await verifyFirebaseIdToken(idToken);
    const { uid, email, emailVerified, name: verifiedName, picture, phone, provider } = verified;

    // Search existing user ONLY by verified identifiers (prevent unverified auto-merging)
    const searchConditions = [];
    if (provider.includes('google') || provider === 'google.com') {
      searchConditions.push({ googleId: uid });
    }
    if (email && emailVerified) {
      searchConditions.push({ email });
    }
    if (phone) {
      searchConditions.push({ phone });
    }

    let user = searchConditions.length > 0 ? await User.findOne({ $or: searchConditions }) : null;
    let isNewUser = false;

    if (user) {
      if (!['pilgrim', 'visitor'].includes(user.role)) {
        return res.status(403).json({
          error: 'Staff and administrator accounts must sign in using Staff / Admin credentials.'
        });
      }
      // Returning user: update verified states and link provider
      if ((provider.includes('google') || provider === 'google.com') && !user.googleId) {
        user.googleId = uid;
      }
      if (email && emailVerified && !user.email) {
        user.email = email;
      }
      if (emailVerified) {
        user.isEmailVerified = true;
      }
      if (picture && !user.avatar) {
        user.avatar = picture;
      }
      if (phone && !user.phone) {
        user.phone = phone;
        user.isPhoneVerified = true;
      }
      const provTag = provider.includes('google') ? 'google' : (provider.includes('password') ? 'email' : 'phone_otp');
      if (!user.authProviders.includes(provTag)) {
        user.authProviders.push(provTag);
      }
      await user.save();
    } else {
      // New visitor account
      isNewUser = true;
      const finalName = (name && name.trim()) || verifiedName || (email ? email.split('@')[0] : 'Shraddhalu');
      const familyCode = generateFamilyCode();
      const provTag = provider.includes('google') ? 'google' : (provider.includes('password') ? 'email' : 'phone_otp');

      user = await User.create({
        name: finalName,
        email: email || undefined,
        googleId: (provider.includes('google') || provider === 'google.com') ? uid : undefined,
        avatar: picture || null,
        isEmailVerified: Boolean(emailVerified),
        phone: phone || undefined,
        isPhoneVerified: Boolean(phone),
        role: 'visitor',
        familyCode,
        authProviders: [provTag]
      });

      const finalFamilyName = (familyName && familyName.trim()) || `${finalName} Parivar`;
      const leadPhone = phone || (email || 'DevoteeUser');

      await Family.create({
        familyCode,
        familyName: finalFamilyName,
        leadPhone,
        ownerEmail: email || null,
        userId: user._id,
        accessPin: null,
        accessPinHash: null,
        members: [{ name: finalName, hasPhone: Boolean(phone) }],
        bookings: [],
        source: 'web'
      });
    }

    const token = createToken(user);
    return res.json({
      success: true,
      token,
      user: user.toSafeObject(),
      isNewUser
    });
  } catch (err) {
    console.error('[Firebase Login Controller Error]', err.message);
    return res.status(401).json({ error: err.message || 'Firebase authentication failed.' });
  }
}

/**
 * ── VISITOR FLOW C: GOOGLE SIGN-IN ─────────────────────────────────────────
 */

/**
 * Continue with Google (Supports Firebase ID Token & Google OAuth credential)
 */
async function loginWithGoogle(req, res) {
  try {
    const { credential, idToken } = req.body;

    if (idToken) {
      return loginWithFirebase(req, res);
    }

    if (!credential) {
      return res.status(400).json({ error: 'Google credential ya ID token zaroori hai.' });
    }

    // Verify token with Google
    const googlePayload = await verifyGoogleToken(credential);
    const { googleId, email, name, picture, emailVerified } = googlePayload;

    // Look for existing user by googleId or verified email
    let user = await User.findOne({
      $or: [
        { googleId },
        ...(email && emailVerified ? [{ email }] : [])
      ]
    });

    let isNewUser = false;

    if (user) {
      if (!['pilgrim', 'visitor'].includes(user.role)) {
        return res.status(403).json({
          error: 'Staff and administrator accounts must sign in using Staff / Admin credentials.'
        });
      }
      // Link Google ID if signing in with verified email for the first time
      if (!user.googleId) user.googleId = googleId;
      if (picture && !user.avatar) user.avatar = picture;
      if (emailVerified) user.isEmailVerified = true;
      if (!user.authProviders.includes('google')) user.authProviders.push('google');
      await user.save();
    } else {
      // Create new visitor account
      isNewUser = true;
      const familyCode = generateFamilyCode();

      user = await User.create({
        name: name || 'Shraddhalu',
        email: email || undefined,
        googleId,
        avatar: picture,
        isEmailVerified: !!emailVerified,
        role: 'visitor',
        familyCode,
        authProviders: ['google']
      });

      await Family.create({
        familyCode,
        familyName: `${user.name} Parivar`,
        leadPhone: 'GoogleUser',
        ownerEmail: email || null,
        userId: user._id,
        accessPin: null,
        accessPinHash: null,
        members: [{ name: user.name, hasPhone: false }],
        bookings: [],
        source: 'web'
      });
    }

    const token = createToken(user);
    return res.json({
      success: true,
      token,
      user: user.toSafeObject(),
      isNewUser
    });
  } catch (err) {
    console.error('[Google Login Error]', err.message);
    return res.status(401).json({ error: err.message || 'Google sign-in verification failed.' });
  }
}

/**
 * Mandir Sevadar (Staff) Sign Up (Requires Staff Passcode)
 */
async function registerStaff(req, res) {
  try {
    const { name, username, password, staffPasscode } = req.body;

    if (!name || !username || !password || !staffPasscode) {
      return res.status(400).json({ error: 'Sabhi fields (Naam, Username, Password, Mandir Passcode) zaroori hain.' });
    }

    if (!STAFF_ENROLLMENT_CODE) {
      return res.status(503).json({ error: 'Staff enrollment code server par configure nahi hai.' });
    }

    if (staffPasscode.trim() !== STAFF_ENROLLMENT_CODE) {
      return res.status(403).json({ error: 'Galat Mandir Staff Passcode. Sirf authorised sevadar register kar sakte hain.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password kam se kam 6 characters ka hona chahiye.' });
    }

    const cleanUsername = username.toLowerCase().trim();
    const existing = await User.findOne({ username: cleanUsername });
    if (existing) {
      return res.status(409).json({ error: `Username "${username}" pehle se maujood hai.` });
    }

    const hash = await bcrypt.hash(password, 10);
    const newStaff = await User.create({
      username: cleanUsername,
      name: name.trim(),
      passwordHash: hash,
      role: 'staff',
      authProviders: ['local']
    });

    const token = createToken(newStaff);
    return res.status(201).json({
      success: true,
      token,
      user: newStaff.toSafeObject()
    });
  } catch (err) {
    console.error('[Staff Register Error]', err);
    return res.status(500).json({ error: 'Staff registration failed.' });
  }
}

const visitorVerifyIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => `visitor_verify:${resolveRateLimitClientIp(req)}`,
  handler: (req, res) => sendRateLimitResponse(
    req,
    res,
    900,
    'Too many verification attempts. Please wait 15 minutes before trying again.'
  )
});

/**
 * Visitor Identity Verification (Used by My Bookings pass recovery)
 * Issues explicit scoped `booking_access` token (never full account privileges),
 * supports hashed & backward-compatible legacy PINs, and enforces attempt limits.
 */
async function verifyVisitor(req, res) {
  try {
    const { phone, accessPin, familyCode, phoneVerification, recoveryProof } = req.body || {};
    const pinCheck = validatePinFormat(accessPin, { required: true });

    if (!pinCheck.valid) {
      return res.status(400).json({ error: pinCheck.error });
    }
    const pin = pinCheck.clean;

    let filter = null;
    let identifierKey = '';
    if (familyCode && familyCode.trim()) {
      const normalizedCode = familyCode.toUpperCase().trim();
      filter = { familyCode: normalizedCode };
      identifierKey = `code:${normalizedCode}`;
    } else if (phone && phone.trim()) {
      const trimmed = phone.trim();
      if (!/^\d{10}$/.test(trimmed)) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      }
      filter = { leadPhone: trimmed };
      identifierKey = `phone:${trimmed}`;
    } else {
      return res.status(400).json({
        error: 'Enter either your Mobile Number or 6-character Family Code along with your Access PIN.'
      });
    }

    const lockKey = buildPinLockKey(req, identifierKey);
    const lockState = await checkPinAttemptLock(lockKey);
    if (lockState.blocked) {
      return res.status(429).json({
        error: `Too many incorrect PIN attempts. Please wait ${Math.ceil(lockState.retryAfterSeconds / 60)} minute(s) before trying again.`
      });
    }

    const candidates = await Family.find(filter).sort({ createdAt: -1 });
    const authorizedMatches = [];
    let pinMatchedCount = 0;
    let blockedDefaultPinCount = 0;

    for (const candidate of candidates) {
      if (!(await verifyFamilyPin(candidate, pin))) {
        continue;
      }
      pinMatchedCount += 1;

      if (requiresAdditionalOwnershipProof(candidate)) {
        const proofResult = await verifyLegacyOwnershipProof({
          req,
          family: candidate,
          phoneVerification,
          recoveryProof,
          verifyPhoneEmailCredentialFn: verifyPhoneEmailCredential
        });
        if (proofResult.verified) {
          authorizedMatches.push({ fam: candidate, verifiedRecovery: true });
        } else {
          blockedDefaultPinCount += 1;
        }
      } else {
        authorizedMatches.push({ fam: candidate, verifiedRecovery: false });
      }
    }

    if (pinMatchedCount === 0) {
      const attemptOutcome = await recordFailedPinAttempt(lockKey);
      if (attemptOutcome.locked) {
        return res.status(429).json({
          error: 'Too many incorrect PIN attempts. Verification temporarily paused for 15 minutes.'
        });
      }
      return res.status(404).json({
        error: 'No matching booking could be verified with those details. Please double-check your Mobile Number / Family Code and Access PIN.'
      });
    }

    if (authorizedMatches.length === 0 && blockedDefaultPinCount > 0) {
      const attemptOutcome = await recordFailedPinAttempt(lockKey);
      if (attemptOutcome.locked) {
        return res.status(429).json({
          error: 'Too many verification attempts. Verification temporarily paused for 15 minutes.'
        });
      }
      return res.status(403).json({
        requiresAdditionalVerification: true,
        code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
        error: 'This booking uses an older default Access PIN and requires additional verification (verified Mobile OTP / Email OTP session or exact booking receipt details: Family Code, Booking ID, Visit Date, and Lead Visitor Name).'
      });
    }

    await clearPinAttemptLock(lockKey);

    const signScopedToken = (fam, verifiedRecovery = false, authorizedCodes = null) =>
      jwt.sign(
        {
          familyCode: fam.familyCode,
          leadPhone: fam.leadPhone,
          role: 'visitor',
          scope: 'booking_access',
          ...(verifiedRecovery ? { verifiedRecovery: true } : {}),
          ...(Array.isArray(authorizedCodes) && authorizedCodes.length > 0 ? { authorizedCodes } : {})
        },
        JWT_SECRET,
        { expiresIn: '2h' }
      );

    const primaryEntry = authorizedMatches[0];
    const primaryFamily = primaryEntry.fam;
    const allAuthorizedCodes = authorizedMatches.map(m => m.fam.familyCode);
    const visitorToken = signScopedToken(primaryFamily, primaryEntry.verifiedRecovery, allAuthorizedCodes);

    return res.json({
      token: visitorToken,
      bookingAccessToken: visitorToken,
      family: {
        familyCode: primaryFamily.familyCode,
        familyName: primaryFamily.familyName,
        leadPhone: primaryFamily.leadPhone,
        membersCount: (primaryFamily.members || []).length,
        members: primaryFamily.members || [],
        bookings: primaryFamily.bookings || [],
        isLinkedToAccount: Boolean(primaryFamily.userId)
      },
      matchedFamilies: authorizedMatches.map(({ fam, verifiedRecovery }) => ({
        familyCode: fam.familyCode,
        familyName: fam.familyName,
        leadPhone: fam.leadPhone,
        membersCount: (fam.members || []).length,
        members: fam.members || [],
        bookings: fam.bookings || [],
        bookingAccessToken: signScopedToken(fam, verifiedRecovery, [fam.familyCode]),
        isLinkedToAccount: Boolean(fam.userId)
      }))
    });
  } catch (err) {
    return res.status(500).json({ error: 'Unable to verify booking details right now.' });
  }
}

/**
 * Admin creates custom staff or admin user
 */
async function createUser(req, res) {
  try {
    const { username, password, name, role } = req.body;

    if (!username || !password || !name || !role) {
      return res.status(400).json({ error: 'username, password, name, aur role zaroori hain.' });
    }

    if (!['staff', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'role "staff" ya "admin" hona chahiye.' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password kam se kam 8 characters ka hona chahiye.' });
    }

    const cleanUsername = username.toLowerCase().trim();
    const existing = await User.findOne({ username: cleanUsername });
    if (existing) {
      return res.status(409).json({ error: `Username "${username}" already exists.` });
    }

    const hash = await bcrypt.hash(password, 12);
    const user = await User.create({
      username: cleanUsername,
      passwordHash: hash,
      name: name.trim(),
      role,
      authProviders: ['local']
    });

    return res.status(201).json({
      success: true,
      user: user.toSafeObject()
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/auth/refresh
 * Rotates refresh token and issues a new 15-minute access token.
 */
async function refreshToken(req, res) {
  try {
    const token = req.cookies?.refreshToken || req.body?.refreshToken || req.headers['x-refresh-token'];
    if (!token) {
      return res.status(401).json({
        code: 'REFRESH_TOKEN_MISSING',
        error: 'Your session has expired. Please sign in again.'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.JWT_REFRESH_SECRET);
    } catch (err) {
      clearAuthCookies(res);
      return res.status(401).json({
        code: err?.name === 'TokenExpiredError' ? 'REFRESH_TOKEN_EXPIRED' : 'REFRESH_TOKEN_INVALID',
        error: 'Your session has expired. Please sign in again.'
      });
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      clearAuthCookies(res);
      return res.status(401).json({
        code: 'SESSION_USER_NOT_FOUND',
        error: 'Your session has expired. Please sign in again.'
      });
    }

    const currentTv = Number.isFinite(user.tokenVersion) ? user.tokenVersion : 0;
    const tokenTv = Number.isInteger(decoded.tv) ? decoded.tv : 0;
    if (tokenTv !== currentTv) {
      clearAuthCookies(res);
      return res.status(401).json({
        code: 'SESSION_REVOKED',
        error: 'Your session has expired. Please sign in again.'
      });
    }

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject()
    });
  } catch (err) {
    console.error('[Refresh Token Error]', err);
    return res.status(500).json({ error: 'Failed to refresh token.' });
  }
}

/**
 * POST /api/auth/logout
 * Clears httpOnly authentication cookies and revokes active token version.
 */
async function logoutUser(req, res) {
  try {
    let actorId = null;
    const rt = req.cookies?.refreshToken;
    const bearer =
      req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : null;
    const at = req.cookies?.accessToken || bearer;

    if (rt) {
      try {
        const decodedRt = jwt.verify(rt, env.JWT_REFRESH_SECRET, { ignoreExpiration: true });
        actorId = decodedRt?.id || null;
      } catch {
        actorId = null;
      }
    }
    if (!actorId && at) {
      try {
        const decodedAt = verifyJwtWithSecrets(at, { ignoreExpiration: true });
        if (decodedAt?.scope !== 'booking_access') {
          actorId = decodedAt?.id || decodedAt?.userId || null;
        }
      } catch {
        actorId = null;
      }
    }

    if (actorId && mongoose.Types.ObjectId.isValid(actorId)) {
      await User.updateOne({ _id: actorId }, { $inc: { tokenVersion: 1 } }).catch(() => {});
    }

    clearAuthCookies(res);
    return res.json({ success: true, message: 'Logged out successfully.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/auth/me
 * Returns current authenticated user profile.
 */
async function getCurrentUser(req, res) {
  try {
    if (!req.user) {
      return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Unauthorized' });
    }
    const actorId = req.user.id || req.user.userId;
    const user = actorId && mongoose.Types.ObjectId.isValid(actorId) ? await User.findById(actorId) : null;
    if (!user) {
      clearAuthCookies(res);
      return res.status(401).json({
        code: 'SESSION_USER_NOT_FOUND',
        error: 'Your session has expired. Please sign in again.'
      });
    }
    return res.json({
      success: true,
      user: user.toSafeObject()
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

function verifyJwtWithSecrets(token, verifyOptions = {}) {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, verifyOptions);
  } catch (primaryErr) {
    if (JWT_SECRET && JWT_SECRET !== env.JWT_ACCESS_SECRET) {
      return jwt.verify(token, JWT_SECRET, verifyOptions);
    }
    throw primaryErr;
  }
}

/**
 * requireAuth(roles = [], options = {})
 * Authentication & Role Authorization Middleware.
 *
 * Enforces:
 * 1. Access token inspection in httpOnly cookie + Bearer header fallback.
 *    When `options.allowBookingScope` is true, explicit `X-Booking-Token` or
 *    `scope: 'booking_access'` Bearer credentials are respected without allowing
 *    an active login cookie to hijack booking recovery or changing global precedence.
 * 2. Role restriction check (e.g. staff cannot call admin routes).
 * 3. Ownership check: pilgrims may access only their own family or account-linked families.
 */
function requireAuth(roles = [], options = {}) {
  const allowBookingScope = Boolean(options && options.allowBookingScope);
  const skipTargetFamilyCheck = Boolean(options && options.skipTargetFamilyCheck);

  return async (req, res, next) => {
    try {
      const cookieToken = req.cookies?.accessToken || null;
      const bearerHeader =
        req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
          ? req.headers.authorization.slice(7).trim()
          : null;
      const explicitBookingHeader =
        req.headers['x-booking-token'] && String(req.headers['x-booking-token']).trim()
          ? String(req.headers['x-booking-token']).trim()
          : null;

      let decoded = null;
      let tokenToVerify = null;

      if (allowBookingScope && explicitBookingHeader) {
        try {
          const decodedBooking = verifyJwtWithSecrets(explicitBookingHeader);
          if (decodedBooking?.scope !== 'booking_access') {
            return res.status(401).json({ error: 'Invalid booking verification token.' });
          }
          decoded = decodedBooking;
        } catch {
          return res.status(401).json({ error: 'Booking verification session expired. Please verify your booking again.' });
        }
      } else if (allowBookingScope && bearerHeader) {
        let bearerDecodedMeta = null;
        try {
          bearerDecodedMeta = jwt.decode(bearerHeader);
        } catch {
          bearerDecodedMeta = null;
        }
        if (bearerDecodedMeta?.scope === 'booking_access' || !cookieToken) {
          tokenToVerify = bearerHeader;
        } else {
          tokenToVerify = cookieToken;
        }
      } else {
        tokenToVerify = cookieToken || bearerHeader;
      }

      if (!decoded) {
        if (!tokenToVerify) {
          return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Unauthorized: Sign-in required.' });
        }
        try {
          decoded = verifyJwtWithSecrets(tokenToVerify);
        } catch (verifyErr) {
          return res.status(401).json({
            code: verifyErr?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
            error: 'Invalid or expired session token.'
          });
        }
      }

      // Prevent booking-scoped tokens from ever touching non-booking endpoints
      if (decoded.scope === 'booking_access' && !allowBookingScope) {
        return res.status(403).json({
          code: 'FORBIDDEN_BOOKING_SCOPE',
          error: 'Access denied: Please sign in to perform this action.'
        });
      }

      if (decoded.scope !== 'booking_access') {
        const actorId = decoded.id || decoded.userId;
        if (actorId && mongoose.Types.ObjectId.isValid(actorId)) {
          const dbUser = await User.findById(actorId).select('tokenVersion role').lean();
          const currentTv = Number.isFinite(dbUser?.tokenVersion) ? dbUser.tokenVersion : 0;
          const tokenTv = Number.isInteger(decoded.tv) ? decoded.tv : 0;
          if (!dbUser || tokenTv !== currentTv) {
            return res.status(401).json({
              code: 'SESSION_REVOKED',
              error: 'Your session has expired. Please sign in again.'
            });
          }
        }
      }

      // Normalize role
      if (decoded.role === 'visitor') {
        decoded.role = 'pilgrim';
      }
      req.user = decoded;

      // 3. Role enforcement (e.g. staff cannot call admin routes)
      if (roles.length > 0) {
        const allowedRoles = roles.map(r => r === 'visitor' ? 'pilgrim' : r);
        if (!allowedRoles.includes(decoded.role)) {
          return res.status(403).json({
            code: 'FORBIDDEN_ROLE',
            error: 'Access denied: Insufficient privileges.'
          });
        }
      }

      // 4. Pilgrim boundary check: isolate families strictly to verified owners
      if (decoded.role === 'pilgrim' && !skipTargetFamilyCheck) {
        const targetCode = (req.params?.code || req.body?.familyCode || req.query?.familyCode || '').toUpperCase().trim();
        if (targetCode) {
          const userCode = (decoded.familyCode || '').toUpperCase().trim();
          let targetFamilyDoc = null;
          if (!userCode || userCode !== targetCode) {
            if (decoded.scope === 'booking_access') {
              return res.status(403).json({ error: 'Access denied: You do not have permission to view this booking.' });
            }
            const family = await Family.findOne({ familyCode: targetCode });
            targetFamilyDoc = family;
            const actorPhone = (decoded.phone || decoded.leadPhone || '').trim();
            const actorEmail = (decoded.email || '').trim().toLowerCase();
            const actorId = decoded.id || decoded.userId || null;
            const notOwnedByOtherUser = !family?.userId || (actorId && String(family.userId) === String(actorId));
            const userIdMatches = Boolean(actorId && family?.userId && String(family.userId) === String(actorId));
            const phoneMatches = Boolean(actorId && actorPhone && family?.leadPhone && family.leadPhone === actorPhone && notOwnedByOtherUser);
            const emailMatches = Boolean(actorId && actorEmail && family?.ownerEmail && family.ownerEmail === actorEmail && notOwnedByOtherUser);
            if (!family || (!userIdMatches && !phoneMatches && !emailMatches)) {
              return res.status(403).json({ error: 'Access denied: You do not have permission to view this booking.' });
            }
          } else {
            targetFamilyDoc = await Family.findOne({ familyCode: targetCode }).lean();
          }

          if (targetFamilyDoc && requiresAdditionalOwnershipProof(targetFamilyDoc)) {
            if (decoded.scope === 'booking_access') {
              if (!decoded.verifiedRecovery) {
                return res.status(403).json({
                  requiresAdditionalVerification: true,
                  code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
                  error: 'Access denied: Additional ownership verification is required for this booking.'
                });
              }
            } else {
              const actorId = decoded.id || decoded.userId || null;
              if (!(await isVerifiedAccountOwner(actorId, targetFamilyDoc))) {
                return res.status(403).json({
                  requiresAdditionalVerification: true,
                  code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
                  error: 'Access denied: Additional ownership verification is required for this booking.'
                });
              }
            }
          }
        }

        const actorPhone = (decoded.phone || decoded.leadPhone || '').trim();
        if (req.query?.phone && actorPhone) {
          const qPhone = req.query.phone.trim();
          if (qPhone !== actorPhone) {
            return res.status(403).json({ error: 'Access denied: You can only view bookings for your verified mobile number.' });
          }
        }
      }

      next();
    } catch (err) {
      console.error('[requireAuth Error]', err);
      return res.status(500).json({ error: 'Authentication internal error.' });
    }
  };
}

module.exports = {
  seedDefaultUsers,
  getAuthProvidersStatus,
  loginUser,
  registerVisitor,
  sendPhoneOtp,
  verifyPhoneOtp,
  verifyPhoneWidget,
  sendEmailOtpHandler,
  verifyEmailOtpHandler,
  linkPhoneToAccount,
  sendLinkEmailOtp,
  linkEmailToAccount,
  interimLogin,
  loginIpLimiter,
  interimLoginLimiter,
  otpSendLimiter,
  emailOtpSendIpLimiter,
  emailOtpSendIdentifierLimiter,
  otpVerifyIpLimiter,
  issueAuthTokens,
  clearAuthCookies,
  refreshToken,
  logoutUser,
  getCurrentUser,
  registerWithEmail,
  loginWithEmail,
  verifyEmail,
  forgotPassword,
  resetPassword,
  loginWithGoogle,
  loginWithFirebase,
  registerStaff,
  verifyVisitor,
  visitorVerifyIpLimiter,
  createUser,
  changePassword,
  requireAuth,
  JWT_SECRET,
  STAFF_ENROLLMENT_CODE
};
