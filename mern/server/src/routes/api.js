const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { shouldSkipLimiter } = require('../middleware/rateLimits');

const {
  getIntegrationsStatus,
  getCrowdForecast,
  internalFestivalSync
} = require('../controllers/integrationsController');
const {
  addFestivalDate,
  updateFestivalDate,
  approveFestivalDate,
  removeFestivalDate,
  fetchFestivals,
  syncFestivals,
  syncCurrentAndUpcomingYears
} = require('../integrations/festivals');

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
  getAuthProvidersStatus,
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
  requireAuth
} = require('../controllers/authController');
const {
  createBooking,
  cancelBooking,
  getAccountBookings,
  linkLegacyBookingToAccount,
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
const {
  getPublicStoragePolicy,
  lookupBookingForCloakroom,
  createDeposit,
  listLockers,
  listDeposits,
  getDepositById,
  getMyDeposits,
  regenerateReceipt,
  pauseCollectionQueue,
  grantOperationalExtension,
  applyWaiver,
  recordSimulatedPayment,
  collectDepositItems,
  getAdminPolicy,
  updateAdminPolicy,
  createAdminLockers,
  updateAdminLocker,
  getAdminCloakroomAnalytics
} = require('../controllers/cloakroomController');
const {
  getPublicLiveOccupancy,
  streamLiveOccupancy,
  getGateMovements
} = require('../controllers/occupancyController');

// ── Health Check ────────────────────────────────────────────────────────────
router.get('/health', (req, res) =>
  res.json({ status: 'ok', service: 'Yatra Sahayak MERN API', timestamp: new Date() })
);

// ── Auth & Registration ─────────────────────────────────────────────────────
// Universal Login (Phone, Email, or Username + Password)
router.post('/auth/login', loginIpLimiter, loginUser);
router.post('/auth/register-visitor', loginIpLimiter, registerVisitor);

// Interim Pilgrim Login (Family Code + Phone Number, rate-limited to 5/hr/IP+code)
router.post('/auth/interim-login', interimLoginLimiter, interimLogin);

// Token Refresh, Logout, and User Info
router.post('/auth/refresh', refreshToken);
router.post('/auth/logout', logoutUser);
router.get('/auth/me', requireAuth(), getCurrentUser);

// Pilgrim Flow A: Real Mobile OTP (Phone.Email verification widget)
router.get('/auth/providers', getAuthProvidersStatus);
router.post('/auth/phone/verify-widget', otpVerifyIpLimiter, verifyPhoneWidget);
router.post('/auth/otp/send', otpSendLimiter, sendPhoneOtp);
router.post('/auth/otp/verify', otpVerifyIpLimiter, verifyPhoneOtp);
router.post('/auth/phone/send-otp', otpSendLimiter, sendPhoneOtp);
router.post('/auth/phone/verify-otp', otpVerifyIpLimiter, verifyPhoneOtp);

// Pilgrim Flow B: Real Email OTP (Brevo transactional HTTPS API)
router.post('/auth/email/send-otp', emailOtpSendIpLimiter, emailOtpSendIdentifierLimiter, sendEmailOtpHandler);
router.post('/auth/email/verify-otp', otpVerifyIpLimiter, verifyEmailOtpHandler);

// Authenticated Verified Identifier Linking (requires explicit OTP/widget verification)
router.post('/auth/link/phone', requireAuth(['pilgrim', 'visitor']), otpVerifyIpLimiter, linkPhoneToAccount);
router.post('/auth/link/email/send-otp', requireAuth(['pilgrim', 'visitor']), emailOtpSendIpLimiter, emailOtpSendIdentifierLimiter, sendLinkEmailOtp);
router.post('/auth/link/email', requireAuth(['pilgrim', 'visitor']), otpVerifyIpLimiter, linkEmailToAccount);

// Legacy Email & Password helpers
router.post('/auth/email/register', loginIpLimiter, registerWithEmail);
router.post('/auth/email/login', loginIpLimiter, loginWithEmail);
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
router.post('/auth/visitor-verify', visitorVerifyIpLimiter, verifyVisitor);

// Admin-only: create a new staff or admin account (never ships a default password)
router.post('/auth/create-user', requireAuth(['admin']), createUser);
router.post('/auth/change-password', requireAuth(), changePassword);

// ── Visitor Bookings & Slot Queries ─────────────────────────────────────────
router.get('/slots', getSlots);
router.post('/bookings', createBooking);
router.get('/bookings/account', requireAuth(['pilgrim', 'visitor']), getAccountBookings);
router.post('/bookings/link-legacy', requireAuth(['pilgrim', 'visitor'], { skipTargetFamilyCheck: true }), linkLegacyBookingToAccount);
router.post('/bookings/cancel', requireAuth([], { allowBookingScope: true }), cancelBooking);
router.get('/bookings/my', requireAuth(['pilgrim', 'visitor', 'staff', 'admin'], { allowBookingScope: true }), getMyBookings);
router.get('/bookings/family/:code', requireAuth([], { allowBookingScope: true }), getFamilyBookings);
router.get('/bookings/:bookingId/qr', requireAuth(['pilgrim', 'visitor', 'staff', 'admin'], { allowBookingScope: true }), getBookingQr);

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

// ── Festival Sync & Admin Management ─────────────────────────────────────────
router.get('/festivals', requireAuth(['staff', 'admin']), async (req, res) => {
  try {
    const targetYear = req.query.year ? parseInt(req.query.year, 10) : undefined;
    const data = await fetchFestivals(targetYear, { seedBaseline: true });
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/festivals/sync', requireAuth(['admin']), async (req, res) => {
  try {
    const { apiKey, year, years, mockResponse, force } = req.body || {};
    const result = (year || years || mockResponse !== undefined)
      ? await syncFestivals({ apiKey, year, years, mockResponse, force: force !== false, seedBaselineOnFailure: false })
      : await syncCurrentAndUpcomingYears({ force: true });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── Admin Festival Date Manual Management (Admin only) ───────────────────────
router.post('/festivals/date', requireAuth(['admin']), async (req, res) => {
  try {
    const { date, year, name, crowdImpact, extendedHours, slotCapacity } = req.body || {};
    const approvedBy = req.user?.username || req.user?.email || 'admin';
    const result = await addFestivalDate(date, year, name, { crowdImpact, extendedHours, slotCapacity, approvedBy });
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.put('/festivals/date', requireAuth(['admin']), async (req, res) => {
  try {
    const { oldDate, date, name, year, crowdImpact, extendedHours, slotCapacity } = req.body || {};
    const approvedBy = req.user?.username || req.user?.email || 'admin';
    const result = await updateFestivalDate({ oldDate, date, name, year, crowdImpact, extendedHours, slotCapacity, approvedBy });
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/festivals/approve', requireAuth(['admin']), async (req, res) => {
  try {
    const { date, year, approveAll } = req.body || {};
    const approvedBy = req.user?.username || req.user?.email || 'admin';
    const result = await approveFestivalDate({ date, year, approveAll: Boolean(approveAll), approvedBy });
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.delete('/festivals/date', requireAuth(['admin']), async (req, res) => {
  try {
    const { date, year } = req.body || {};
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

// ── Smart Cloakroom & Real-Time Occupancy Routes ────────────────────────────
router.get('/occupancy/live', getPublicLiveOccupancy);
router.get('/occupancy/stream', streamLiveOccupancy);
router.get('/occupancy/movements', requireAuth(['staff', 'admin']), getGateMovements);

router.get('/cloakroom/policy/public', getPublicStoragePolicy);
router.get('/cloakroom/my-deposits', requireAuth(['pilgrim', 'visitor', 'staff', 'admin'], { allowBookingScope: true }), getMyDeposits);
router.post('/cloakroom/lookup-booking', requireAuth(['staff', 'admin']), lookupBookingForCloakroom);
router.get('/cloakroom/lockers', requireAuth(['staff', 'admin']), listLockers);
router.get('/cloakroom/deposits', requireAuth(['staff', 'admin']), listDeposits);
router.post('/cloakroom/deposits', requireAuth(['staff', 'admin']), createDeposit);
router.get('/cloakroom/deposits/:depositId', requireAuth(['pilgrim', 'visitor', 'staff', 'admin'], { allowBookingScope: true }), getDepositById);
router.get('/cloakroom/deposits/:depositId/receipt', requireAuth(['pilgrim', 'visitor', 'staff', 'admin'], { allowBookingScope: true }), getDepositById);
router.post('/cloakroom/deposits/:depositId/regenerate-receipt', requireAuth(['staff', 'admin']), regenerateReceipt);
router.post('/cloakroom/deposits/:depositId/pause-queue', requireAuth(['staff', 'admin']), pauseCollectionQueue);
router.post('/cloakroom/deposits/:depositId/extend', requireAuth(['staff', 'admin']), grantOperationalExtension);
router.post('/cloakroom/deposits/:depositId/waive', requireAuth(['staff', 'admin']), applyWaiver);
router.post('/cloakroom/deposits/:depositId/pay-simulated', requireAuth(['staff', 'admin']), recordSimulatedPayment);
router.post('/cloakroom/deposits/:depositId/collect', requireAuth(['staff', 'admin']), collectDepositItems);

router.get('/admin/cloakroom/policy', requireAuth(['admin']), getAdminPolicy);
router.put('/admin/cloakroom/policy', requireAuth(['admin']), updateAdminPolicy);
router.post('/admin/cloakroom/lockers', requireAuth(['admin']), createAdminLockers);
router.patch('/admin/cloakroom/lockers/:lockerId', requireAuth(['admin']), updateAdminLocker);
router.get('/admin/cloakroom/analytics', requireAuth(['admin']), getAdminCloakroomAnalytics);

// ── AI Assistant (public, rate-limited, grounded tools) ───────────────────────
router.post('/chat', chatLimiter, handleChat);

module.exports = router;

