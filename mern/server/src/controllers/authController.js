const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { env } = require('../config/env');
const User = require('../models/User');
const Family = require('../models/Family');
const OtpVerification = require('../models/OtpVerification');
const { generate6DigitOtp, sendSmsOtp } = require('../services/smsService');
const { generate6DigitEmailCode, sendVerificationEmail, sendPasswordResetEmail } = require('../services/emailService');
const { verifyGoogleToken } = require('../services/googleAuthService');
const { verifyFirebaseIdToken } = require('../services/firebaseAuthService');
const { shouldSkipLimiter } = require('../middleware/rateLimits');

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

  const accessPayload = {
    id: userIdStr,
    userId: userIdStr,
    visitorId: userIdStr,
    username: user.username || null,
    phone: user.phone || null,
    email: user.email || null,
    role,
    name: user.name || 'Shraddhalu',
    familyCode: user.familyCode || null
  };

  const accessToken = jwt.sign(accessPayload, env.JWT_ACCESS_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign(
    { id: userIdStr, role },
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
 * - Interim login: 5 attempts/hour/IP+code
 * - OTP send: 10 attempts/hour/IP+phone
 */
const interimLoginLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: (req) => {
    const rawCode = (req.body && req.body.familyCode) ? String(req.body.familyCode).toUpperCase().trim() : 'NOCODE';
    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    return `${clientIp}_${rawCode}`;
  },
  handler: (req, res) => {
    return res.status(429).json({
      error: 'Bahut zyada login prayas. Kripya 1 ghante baad prayas karein (Rate limit: 5 attempts/hour).'
    });
  }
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
    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    return `${clientIp}_${phone}`;
  },
  handler: (req, res) => {
    return res.status(429).json({
      error: 'Bahut zyada OTP anurodh. Kripya baad mein prayas karein.'
    });
  }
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
      refreshToken: tokens.refreshToken,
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
    await user.save();

    return res.json({
      success: true,
      message: 'Password safaltapoorvak badal diya gaya hai.',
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
        refreshToken: tokens.refreshToken,
        user: user.toSafeObject()
      });
    }

    // Legacy fallback for phone numbers with Family booking accessPin
    const cleanPhone = /^\d{10}$/.test(identifier) ? identifier : '';
    const family = cleanPhone ? await Family.findOne({ leadPhone: cleanPhone }) : null;
    if (family && family.accessPin === password.trim()) {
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
    const finalFamilyName = (familyName && familyName.trim()) ? familyName.trim() : `${name.trim()} Parivar`;

    // Check existing Family booking to link
    let family = await Family.findOne({ leadPhone: cleanPhone });
    let familyCode;
    if (family) {
      familyCode = family.familyCode;
      family.accessPin = password.trim();
      await family.save();
    } else {
      familyCode = generateFamilyCode();
      family = await Family.create({
        familyCode,
        familyName: finalFamilyName,
        leadPhone: cleanPhone,
        accessPin: password.trim(),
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
 * Send OTP to Mobile Number
 */
async function sendPhoneOtp(req, res) {
  try {
    const { phone, countryCode } = req.body;
    if (!phone) {
      return res.status(400).json({ error: 'Mobile number zaroori hai.' });
    }

    const { cleanPhone, fullPhone, countryCode: cCode } = normalizePhone(phone, countryCode);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ error: 'Kripya maanya 10-digit mobile number darj karein.' });
    }

    // Rate-limiting check: has an OTP been requested within the last 30 seconds?
    const recentOtp = await OtpVerification.findOne({
      target: fullPhone,
      type: 'phone_otp',
      resendAvailableAt: { $gt: new Date() }
    });

    if (recentOtp) {
      const waitSeconds = Math.ceil((recentOtp.resendAvailableAt.getTime() - Date.now()) / 1000);
      return res.status(429).json({
        error: `Naya OTP mangwane ke liye kripya ${waitSeconds > 0 ? waitSeconds : 1} second prateeksha karein.`
      });
    }

    const otpCode = generate6DigitOtp();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000); // 5 mins
    const resendAvailableAt = new Date(now.getTime() + 30 * 1000); // 30s countdown

    // 1. Dispatch real SMS via configured provider (Twilio / Fast2SMS)
    // If the provider is unconfigured or rejects the request, an error is thrown immediately.
    await sendSmsOtp(fullPhone, otpCode);

    // 2. Only save OTP record to database after provider accepts the SMS request
    await OtpVerification.deleteMany({ target: fullPhone, type: 'phone_otp' });

    await OtpVerification.create({
      target: fullPhone,
      type: 'phone_otp',
      code: otpCode,
      expiresAt,
      resendAvailableAt
    });

    // Check if returning user
    const existingUser = await User.findOne({ phone: cleanPhone });

    // Return success without leaking the OTP value to the browser
    return res.json({
      success: true,
      message: `OTP aapke mobile number par safaltapoorvak bhej diya gaya hai (${fullPhone}).`,
      isExistingUser: !!existingUser,
      existingName: existingUser ? existingUser.name : null,
      resendSeconds: 30
    });
  } catch (err) {
    console.error('[Send Phone OTP Error - Technical Log]', err.message);
    return res.status(503).json({
      error: 'SMS sign-in is temporarily unavailable. Please try another sign-in method.'
    });
  }
}

/**
 * Verify OTP & Sign In / Complete Sign Up
 */
async function verifyPhoneOtp(req, res) {
  try {
    const { phone, countryCode, code, idToken, name, familyName } = req.body;

    let cleanPhone, fullPhone, cCode;

    if (idToken) {
      // ── Firebase ID Token Verification ────────────────────────────────────
      const verified = await verifyFirebaseIdToken(idToken);
      cleanPhone = verified.phone;
      fullPhone = verified.fullPhone;
      cCode = countryCode || '+91';
    } else if (phone && code) {
      // ── Server OTP Verification (Twilio / Legacy / Internal Tests) ────────
      const norm = normalizePhone(phone, countryCode);
      if (!norm.cleanPhone || norm.cleanPhone.length !== 10) {
        return res.status(400).json({ error: 'Kripya maanya 10-digit mobile number darj karein.' });
      }
      cleanPhone = norm.cleanPhone;
      fullPhone = norm.fullPhone;
      cCode = norm.countryCode;

      const record = await OtpVerification.findOne({
        target: fullPhone,
        type: 'phone_otp'
      }).sort({ createdAt: -1 });

      if (!record) {
        return res.status(400).json({ error: 'Koi active OTP nahi mila. Kripya naya OTP mangwayein.' });
      }

      if (new Date() > record.expiresAt) {
        return res.status(400).json({ error: 'OTP code expire ho chuka hai. Kripya naya OTP mangwayein.' });
      }

      if (record.attempts >= 3) {
        return res.status(429).json({ error: 'Bahut saare galat prayas (max 3). Suraksha hetu naya OTP mangwayein.' });
      }

      if (record.code !== code.trim()) {
        record.attempts += 1;
        await record.save();
        if (record.attempts >= 3) {
          return res.status(429).json({ error: 'Bahut saare galat prayas (max 3). Suraksha hetu naya OTP mangwayein.' });
        }
        return res.status(400).json({ error: 'Galat OTP code. Kripya sahi 6-digit code daalein.' });
      }

      // OTP Verified — delete token record
      await OtpVerification.deleteOne({ _id: record._id });
    } else {
      return res.status(400).json({ error: 'Phone aur 6-digit OTP code zaroori hain.' });
    }

    // ── Check if Returning Pilgrim ──────────────────────────────────────────
    let user = await User.findOne({ phone: cleanPhone });
    let isNewUser = false;

    if (user) {
      user.isPhoneVerified = true;
      if (user.role === 'visitor') user.role = 'pilgrim';
      if (!user.authProviders.includes('phone_otp')) {
        user.authProviders.push('phone_otp');
      }

      // Link family booking if familyCode missing
      if (!user.familyCode) {
        const family = await Family.findOne({ leadPhone: cleanPhone });
        if (family) {
          user.familyCode = family.familyCode;
          family.userId = user._id;
          await family.save();
        }
      }
      await user.save();
    } else {
      // ── New Pilgrim: Create Account ────────────────────────────────────────
      isNewUser = true;
      const finalName = (name && name.trim()) ? name.trim() : 'Shraddhalu';
      const finalFamilyName = (familyName && familyName.trim()) ? familyName.trim() : `${finalName} Parivar`;

      // Check existing Family booking
      let family = await Family.findOne({ leadPhone: cleanPhone });
      let familyCode;
      if (family) {
        familyCode = family.familyCode;
      } else {
        familyCode = generateFamilyCode();
        family = await Family.create({
          familyCode,
          familyName: finalFamilyName,
          leadPhone: cleanPhone,
          accessPin: '1234',
          members: [{ name: finalName, hasPhone: true }],
          bookings: [],
          source: 'web'
        });
      }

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
    }

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      token: tokens.accessToken,
      accessToken: tokens.accessToken,
      user: user.toSafeObject(),
      isNewUser
    });
  } catch (err) {
    console.error('[Verify Phone OTP Error]', err);
    return res.status(500).json({ error: 'OTP verification me truti aayi. Kripya punah prayas karein.' });
  }
}

/**
 * ── VISITOR FLOW B: EMAIL & PASSWORD ───────────────────────────────────────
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
      userId: newUser._id,
      accessPin: '1234',
      members: [{ name: name.trim(), hasPhone: false }],
      bookings: [],
      source: 'web'
    });

    // Send email verification code
    const verifyCode = generate6DigitEmailCode();
    await sendVerificationEmail(cleanEmail, verifyCode);

    await OtpVerification.create({
      target: cleanEmail,
      type: 'email_verify',
      code: verifyCode,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      resendAvailableAt: new Date(Date.now() + 30 * 1000)
    });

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
    const record = await OtpVerification.findOne({
      target: cleanEmail,
      type: 'email_verify'
    }).sort({ createdAt: -1 });

    if (!record || new Date() > record.expiresAt) {
      return res.status(400).json({ error: 'Verification code expire ho gaya hai.' });
    }

    if (record.code !== code.trim()) {
      return res.status(400).json({ error: 'Galat verification code.' });
    }

    await User.updateOne({ email: cleanEmail }, { $set: { isEmailVerified: true } });
    await OtpVerification.deleteOne({ _id: record._id });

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
      await sendPasswordResetEmail(cleanEmail, resetCode);

      await OtpVerification.deleteMany({ target: cleanEmail, type: 'password_reset' });

      await OtpVerification.create({
        target: cleanEmail,
        type: 'password_reset',
        code: resetCode,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        resendAvailableAt: new Date(Date.now() + 30 * 1000)
      });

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
    const record = await OtpVerification.findOne({
      target: cleanEmail,
      type: 'password_reset'
    }).sort({ createdAt: -1 });

    if (!record || new Date() > record.expiresAt) {
      return res.status(400).json({ error: 'Reset code expire ho chuka hai. Kripya naya code mangwayein.' });
    }

    if (record.code !== code.trim()) {
      return res.status(400).json({ error: 'Galat reset code.' });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(404).json({ error: 'User nahi mila.' });
    }

    user.passwordHash = hash;
    await user.save();
    await OtpVerification.deleteOne({ _id: record._id });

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

    // Search existing user by googleId, email, or phone
    const searchConditions = [];
    if (provider.includes('google') || provider === 'google.com') {
      searchConditions.push({ googleId: uid });
    }
    if (email) {
      searchConditions.push({ email });
    }
    if (phone) {
      searchConditions.push({ phone });
    }

    let user = searchConditions.length > 0 ? await User.findOne({ $or: searchConditions }) : null;
    let isNewUser = false;

    if (user) {
      // Returning user: update verified states and link provider
      if ((provider.includes('google') || provider === 'google.com') && !user.googleId) {
        user.googleId = uid;
      }
      if (email && !user.email) {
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
        userId: user._id,
        accessPin: '1234',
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
        userId: user._id,
        accessPin: '1234',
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

/**
 * Visitor Identity Verification (Used by My Bookings pass recovery)
 */
async function verifyVisitor(req, res) {
  try {
    const { phone, accessPin, familyCode } = req.body;
    const pin = typeof accessPin === 'string' ? accessPin.trim() : (accessPin != null ? String(accessPin).trim() : '');

    if (!pin) {
      return res.status(400).json({
        error: 'Access PIN zaroori hai.'
      });
    }

    let query = {};
    if (familyCode && familyCode.trim()) {
      query = {
        familyCode: familyCode.toUpperCase().trim(),
        accessPin: pin
      };
    } else if (phone && phone.trim()) {
      const trimmed = phone.trim();
      if (!/^\d{10}$/.test(trimmed)) {
        return res.status(400).json({ error: 'Kripya maanya 10-digit mobile number darj karein.' });
      }
      query = {
        leadPhone: trimmed,
        accessPin: pin
      };
    } else {
      return res.status(400).json({
        error: 'Phone number ya Family Code aur Access PIN zaroori hain.'
      });
    }

    const family = await Family.findOne(query);
    if (!family) {
      return res.status(404).json({
        error: 'Di gayi details se koi booking nahi mili. Phone number aur PIN check karein.'
      });
    }

    const visitorToken = jwt.sign(
      { familyCode: family.familyCode, leadPhone: family.leadPhone, role: 'visitor' },
      JWT_SECRET,
      { expiresIn: '2h' }
    );

    return res.json({
      token: visitorToken,
      family: {
        familyCode: family.familyCode,
        familyName: family.familyName,
        leadPhone: family.leadPhone,
        membersCount: family.members.length,
        bookings: family.bookings
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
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
      return res.status(401).json({ error: 'Refresh token missing. Please sign in.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.JWT_REFRESH_SECRET);
    } catch (err) {
      return res.status(401).json({ error: 'Invalid or expired refresh token.' });
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ error: 'User not found.' });
    }

    const tokens = issueAuthTokens(user, res);
    return res.json({
      success: true,
      token: tokens.accessToken,
      accessToken: tokens.accessToken
    });
  } catch (err) {
    console.error('[Refresh Token Error]', err);
    return res.status(500).json({ error: 'Failed to refresh token.' });
  }
}

/**
 * POST /api/auth/logout
 * Clears httpOnly authentication cookies.
 */
async function logoutUser(req, res) {
  try {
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
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const user = await User.findById(req.user.id || req.user.userId);
    return res.json({
      success: true,
      user: user ? user.toSafeObject() : req.user
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * requireAuth(roles = [])
 * Authentication & Role Authorization Middleware.
 *
 * Enforces:
 * 1. Access token inspection in httpOnly cookie + Bearer header fallback.
 * 2. Role restriction check (e.g. staff cannot call admin routes).
 * 3. Scoping check: Pilgrim A cannot read or access Pilgrim B's family/booking data.
 */
function requireAuth(roles = []) {
  return async (req, res, next) => {
    try {
      // 1. Check httpOnly cookie first, then Authorization header
      let token = req.cookies?.accessToken;
      if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        token = req.headers.authorization.split(' ')[1];
      }

      if (!token) {
        return res.status(401).json({ error: 'Unauthorized: Sign-in required.' });
      }

      // 2. Verify token
      let decoded;
      try {
        decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
      } catch (err) {
        try {
          decoded = jwt.verify(token, JWT_SECRET);
        } catch (legacyErr) {
          return res.status(401).json({ error: 'Invalid or expired session token.' });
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
          return res.status(403).json({ error: 'Forbidden: Insufficient privileges.' });
        }
      }

      // 4. Pilgrim boundary check: Pilgrim A cannot read Pilgrim B's family
      if (decoded.role === 'pilgrim') {
        const targetCode = (req.params.code || req.body?.familyCode || req.query?.familyCode || '').toUpperCase().trim();
        if (targetCode) {
          const userCode = (decoded.familyCode || '').toUpperCase().trim();
          if (!userCode || userCode !== targetCode) {
            const family = await Family.findOne({ familyCode: targetCode });
            const actorPhone = (decoded.phone || decoded.leadPhone || '').trim();
            const actorId = decoded.id || decoded.userId || null;
            const phoneMatches = Boolean(actorPhone && family?.leadPhone && family.leadPhone === actorPhone);
            const userIdMatches = Boolean(actorId && family?.userId && String(family.userId) === String(actorId));
            // Pass-scoped visitor-verify tokens (no actorId) are strictly restricted to their verified familyCode
            const allowCrossFamilyByAccount = Boolean(actorId && (phoneMatches || userIdMatches));
            if (!family || !allowCrossFamilyByAccount) {
              return res.status(403).json({ error: 'Forbidden: Pilgrim A cannot read Pilgrim B family data.' });
            }
          }
        }

        const actorPhone = (decoded.phone || decoded.leadPhone || '').trim();
        if (req.query?.phone && actorPhone) {
          const qPhone = req.query.phone.trim();
          if (qPhone !== actorPhone) {
            return res.status(403).json({ error: 'Forbidden: Pilgrim cannot view bookings of another devotee phone number.' });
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
  loginUser,
  registerVisitor,
  sendPhoneOtp,
  verifyPhoneOtp,
  interimLogin,
  interimLoginLimiter,
  otpSendLimiter,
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
  createUser,
  changePassword,
  requireAuth,
  JWT_SECRET,
  STAFF_ENROLLMENT_CODE
};
