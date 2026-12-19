const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { shouldSkipLimiter } = require('../middleware/rateLimits');

const {
  getIntegrationsStatus,
  getCrowdForecast,
  internalFestivalSync
} = require('../controllers/integrationsController');
const { addFestivalDate, removeFestivalDate } = require('../integrations/festivals');

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  message: { error: 'Bahut zyada chat requests. Kripya 1 minute baad prayas karein.' }
});

const {
  loginUser,
  registerVisitor,
  sendPhoneOtp,
  verifyPhoneOtp,
  interimLogin,
  interimLoginLimiter,
  otpSendLimiter,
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
  requireAuth
} = require('../controllers/authController');
const {
  createBooking,
  cancelBooking,
  getSlots,
  getMyBookings,
  getFamilyBookings
} = require('../controllers/bookingController');
const { bookAtCounter } = require('../controllers/counterController');
const {
  checkinGate,
  verifyQrEndpoint,
  getBookingQr,
  updateTrackingConsent,
  recordMemberLocation,
  getFamilyTracking,
  lookupFamilyPass,
  recordGateAction,
  searchFamiliesAtGate
} = require('../controllers/checkinController');
const { getMonthCalendar, getDateSlots } = require('../controllers/calendarController');
const { getCrowdInsight, getFairnessInsight, getPrivacyInsight, getBookingsInsight } = require('../controllers/insightsController');
const {
  getAdminFairness,
  getAdminPrivacyCount,
  getPublicPrivacyCount,
  reconcileSlotBookings
} = require('../controllers/adminController');
const { handleChat } = require('../controllers/assistantController');
const { syncFestivals } = require('../services/panchangService');
const {
  submitProject,
  getLatestAuditStatus,
  getAuditHistory,
  getAuditDetails
} = require('../controllers/auditController');
const {
  createReport,
  getUserReports,
  getAdminReports,
  resolveReport
} = require('../controllers/reportController');
const {
  getRoadmaps,
  getRoadmapBySlug,
  completeManualTask
} = require('../controllers/roadmapController');
const jwt = require('jsonwebtoken');
const { env } = require('../config/env');

// Optional auth middleware for public endpoints that enhance response if authenticated
function optionalAuth(req, res, next) {
  try {
    let token = req.cookies?.accessToken;
    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }
    if (token) {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
      if (decoded.role === 'visitor') decoded.role = 'pilgrim';
      req.user = decoded;
    }
  } catch {
    // Ignore invalid/expired token for optional endpoints
  }
  next();
}

// ── Health Check ────────────────────────────────────────────────────────────
router.get('/health', (req, res) =>
  res.json({ status: 'ok', service: 'Yatra Sahayak MERN API', timestamp: new Date() })
);

// ── Auth & Registration ─────────────────────────────────────────────────────
// Universal Login (Phone, Email, or Username + Password)
router.post('/auth/login', loginUser);
router.post('/auth/register-visitor', registerVisitor);

// Interim Pilgrim Login (Family Code + Phone Number, rate-limited to 5/hr/IP+code)
router.post('/auth/interim-login', interimLoginLimiter, interimLogin);

// Token Refresh, Logout, and User Info
router.post('/auth/refresh', refreshToken);
router.post('/auth/logout', logoutUser);
router.get('/auth/me', requireAuth(), getCurrentUser);

// Pilgrim Flow: Mobile OTP (stored in Mongo with 5-min TTL, max 3 attempts)
router.post('/auth/otp/send', otpSendLimiter, sendPhoneOtp);
router.post('/auth/otp/verify', verifyPhoneOtp);
router.post('/auth/phone/send-otp', otpSendLimiter, sendPhoneOtp);
router.post('/auth/phone/verify-otp', verifyPhoneOtp);

// Visitor Flow B: Email & Password
router.post('/auth/email/register', registerWithEmail);
router.post('/auth/email/login', loginWithEmail);
router.post('/auth/email/verify', verifyEmail);
router.post('/auth/email/forgot-password', forgotPassword);
router.post('/auth/email/reset-password', resetPassword);

// Visitor Flow C: Google Sign-In & Unified Firebase Auth
router.post('/auth/google', loginWithGoogle);
router.post('/auth/firebase', loginWithFirebase);
router.post('/auth/firebase-login', loginWithFirebase);

// Dynamic Firebase Configuration (Reads solely from server environment variables; zero client secrets)
function isPlaceholderEnv(val) {
  const clean = (val || '').trim();
  return !clean || clean.startsWith('your_') || clean.startsWith('paste_');
}

router.get('/auth/firebase-config', (req, res) => {
  const apiKey = !isPlaceholderEnv(process.env.FIREBASE_API_KEY) ? process.env.FIREBASE_API_KEY.trim() : null;
  const projectId = !isPlaceholderEnv(process.env.FIREBASE_PROJECT_ID) ? process.env.FIREBASE_PROJECT_ID.trim() : null;
  const authDomain = !isPlaceholderEnv(process.env.FIREBASE_AUTH_DOMAIN)
    ? process.env.FIREBASE_AUTH_DOMAIN.trim()
    : (projectId ? `${projectId}.firebaseapp.com` : null);
  const storageBucket = !isPlaceholderEnv(process.env.FIREBASE_STORAGE_BUCKET)
    ? process.env.FIREBASE_STORAGE_BUCKET.trim()
    : (projectId ? `${projectId}.firebasestorage.app` : null);
  const messagingSenderId = !isPlaceholderEnv(process.env.FIREBASE_MESSAGING_SENDER_ID)
    ? process.env.FIREBASE_MESSAGING_SENDER_ID.trim()
    : null;
  const appId = !isPlaceholderEnv(process.env.FIREBASE_APP_ID)
    ? process.env.FIREBASE_APP_ID.trim()
    : null;

  res.json({
    configured: Boolean(apiKey && projectId),
    apiKey: apiKey || null,
    projectId: projectId || null,
    authDomain: authDomain || null,
    storageBucket: storageBucket || null,
    messagingSenderId: messagingSenderId || null,
    appId: appId || null
  });
});

// Admin-only endpoint to update server-side Firebase Web API key (never writes keys into client/.env)
router.post('/auth/save-firebase-config', requireAuth(['admin']), (req, res) => {
  try {
    const { apiKey } = req.body;
    if (!apiKey || isPlaceholderEnv(apiKey)) {
      return res.status(400).json({ error: 'Kripya valid Firebase Web API Key darj karein.' });
    }

    const cleanKey = apiKey.trim();
    process.env.FIREBASE_API_KEY = cleanKey;

    const fs = require('fs');
    const path = require('path');

    // Persist to server/.env only (never client/.env)
    const serverEnvPath = path.resolve(__dirname, '../../.env');
    if (fs.existsSync(serverEnvPath)) {
      let content = fs.readFileSync(serverEnvPath, 'utf8');
      if (content.includes('FIREBASE_API_KEY=')) {
        content = content.replace(/FIREBASE_API_KEY=.*/, `FIREBASE_API_KEY=${cleanKey}`);
      } else {
        content += `\nFIREBASE_API_KEY=${cleanKey}\n`;
      }
      fs.writeFileSync(serverEnvPath, content, 'utf8');
    }

    console.log('[Firebase Config] Server Web API Key updated and persisted.');

    const projectId = !isPlaceholderEnv(process.env.FIREBASE_PROJECT_ID) ? process.env.FIREBASE_PROJECT_ID.trim() : null;
    return res.json({
      success: true,
      configured: Boolean(projectId),
      projectId,
      authDomain: projectId ? `${projectId}.firebaseapp.com` : null
    });
  } catch (err) {
    console.error('[Save Firebase Config Error]', err);
    return res.status(500).json({ error: 'Failed to save Firebase config.' });
  }
});

// Staff Registration (Admin only — no public signup allowed) & Visitor PIN Verification
router.post('/auth/register-staff', requireAuth(['admin']), registerStaff);
router.post('/auth/visitor-verify', verifyVisitor);

// Admin-only: create a new staff or admin account (never ships a default password)
router.post('/auth/create-user', requireAuth(['admin']), createUser);
router.post('/auth/change-password', requireAuth(), changePassword);

// ── Visitor Bookings & Slot Queries ─────────────────────────────────────────
router.get('/slots', getSlots);
router.post('/bookings', createBooking);
router.post('/bookings/cancel', requireAuth(), cancelBooking);
router.get('/bookings/my', getMyBookings);
router.get('/bookings/family/:code', requireAuth(), getFamilyBookings);
router.get('/bookings/:bookingId/qr', getBookingQr);

// ── Counter Booking (Staff / Admin only) ────────────────────────────────────
router.post('/counter/book', requireAuth(['staff', 'admin']), bookAtCounter);

// ── Gate Check-in & QR (Staff / Admin only) ─────────────────────────────────
// Primary Phase 5 toggle endpoint: null -> checked_in -> checked_out
router.post('/checkin', requireAuth(['staff', 'admin']), checkinGate);
router.post('/checkin/verify-qr', verifyQrEndpoint);

// Gate Check-in two-phase helpers (Staff / Admin only)
//  Phase 1 — read-only lookup; safe for repeated scans / retries
router.post('/checkin/lookup', requireAuth(['staff', 'admin']), lookupFamilyPass);
//  Phase 2 — explicit action; requires { action: "record_entry" | "record_exit" }
router.post('/checkin/action', requireAuth(['staff', 'admin']), recordGateAction);
//  Search by name / phone (read-only)
router.get('/checkin/search', requireAuth(['staff', 'admin']), searchFamiliesAtGate);

// ── Family Location Tracking (Consent-required, last location only) ─────────
router.post('/tracking/consent', updateTrackingConsent);
router.post('/tracking/location', recordMemberLocation);
router.get('/tracking/family/:code', requireAuth(['staff', 'admin']), getFamilyTracking);

// ── Calendar & Slots (public) ───────────────────────────────────────────────
router.get('/calendar/month', getMonthCalendar);
router.get('/calendar/slots', getDateSlots);

// ── Public Privacy-Preserved Metrics (Zero Real Count Leak) ────────────────
router.get('/public/privacy-count', getPublicPrivacyCount);
router.get('/privacy-count', getPublicPrivacyCount);

// ── Admin Governance, Fairness, Privacy & Reconciliation (Admin only) ─────
router.get('/admin/fairness', requireAuth(['admin']), getAdminFairness);
router.get('/admin/privacy-count', requireAuth(['admin']), getAdminPrivacyCount);
router.get('/admin/reconcile', requireAuth(['admin']), reconcileSlotBookings);

// ── Insights Dashboard (Staff / Admin only) ─────────────────────────────────
router.get('/insights/crowd', requireAuth(['staff', 'admin']), getCrowdInsight);
router.get('/insights/fairness', requireAuth(['staff', 'admin']), getFairnessInsight);
router.get('/insights/privacy', requireAuth(['staff', 'admin']), getPrivacyInsight);
router.get('/insights/bookings', requireAuth(['staff', 'admin']), getBookingsInsight);

// ── Festival Sync (Admin only) ───────────────────────────────────────────────
router.post('/festivals/sync', requireAuth(['admin']), async (req, res) => {
  try {
    const { apiKey, year, mockResponse } = req.body || {};
    const result = await syncFestivals({ apiKey, year, mockResponse });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── Admin Festival Date Manual Management (Admin only) ───────────────────────
router.post('/festivals/date', requireAuth(['admin']), async (req, res) => {
  try {
    const { date, year } = req.body;
    const result = await addFestivalDate(date, year);
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.delete('/festivals/date', requireAuth(['admin']), async (req, res) => {
  try {
    const { date, year } = req.body;
    const result = await removeFestivalDate(date, year);
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// ── Admin Integrations Dashboard (Staff / Admin only) ───────────────────────
router.get('/admin/integrations', requireAuth(['staff', 'admin']), getIntegrationsStatus);

// ── Crowd Forecast with OpenWeather (public) ────────────────────────────────
router.get('/crowd/forecast', getCrowdForecast);

// ── Internal Festival Sync Pinger (Protected by secret header) ───────────────
router.post('/internal/festival-sync', internalFestivalSync);

// ── AI Assistant (public, rate-limited, grounded tools) ───────────────────────
router.post('/chat', chatLimiter, handleChat);

// ── Learning Roadmaps & Progress (Server-side Progression Enforced) ──────────
router.get('/roadmaps', optionalAuth, getRoadmaps);
router.get('/roadmaps/:slug', optionalAuth, getRoadmapBySlug);
router.post('/roadmaps/:roadmapId/tasks/:taskId/complete', requireAuth(), completeManualTask);

// ── Automated GitHub Project Audit System ───────────────────────────────────
router.post('/audit/submit', requireAuth(), submitProject);
router.get('/audit/status/:taskId', requireAuth(), getLatestAuditStatus);
router.get('/audit/history/:taskId', requireAuth(), getAuditHistory);
router.get('/audit/details/:auditId', requireAuth(), getAuditDetails);

// ── Help / Review Issue Reports ─────────────────────────────────────────────
router.post('/audit/reports', requireAuth(), createReport);
router.get('/audit/reports', requireAuth(), getUserReports);
router.get('/admin/audit-reports', requireAuth(['admin']), getAdminReports);
router.post('/admin/audit-reports/:reportId/resolve', requireAuth(['admin']), resolveReport);

module.exports = router;

