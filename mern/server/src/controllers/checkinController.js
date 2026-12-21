/**
 * checkinController.js — Gate Check-in, HMAC QR verification, and Family Tracking.
 *
 * WHY:
 * 1. POST /api/checkin (staff): Atomic state machine toggles:
 *    null -> checked_in -> checked_out for today's booking.
 *    Exit twice is explicitly rejected (400).
 * 2. HMAC QR verification: QR codes are signed with QR_HMAC_SECRET.
 *    Server-side verification rejects any tampering with dates, headcount, or codes.
 * 3. Cutover legacy compatibility: Staff scans accept legacy payloads (raw family codes
 *    or older unsigned JSON), but non-staff requests cannot bypass HMAC with legacy codes.
 * 4. Family tracking: Devotees must give consent; only the LAST location per member
 *    is persisted to minimize sensitive location history.
 *
 * Concept note for Viva:
 * "Why the server, not the client, decides check-in state."
 * Client devices run in untrusted environments susceptible to time/clock spoofing,
 * replay attacks, or modified local state. Authoritative state transitions must occur
 * server-side via atomic conditional updates ($elemMatch on status) to prevent race
 * conditions (e.g. concurrent scanning at separate gates) and preserve darshan safety.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const Family = require('../models/Family');
const AuditLog = require('../models/AuditLog');
const GateMovement = require('../models/GateMovement');
const CloakroomDeposit = require('../models/CloakroomDeposit');
const { requiresAdditionalOwnershipProof, isVerifiedAccountOwner } = require('../services/pinSecurityService');
const { summarizeFamilyDeclaredItems } = require('../services/itemValidationService');
const { calculateDepositCharges } = require('../services/cloakroomBillingService');
const { sanitizeDepositForDevotee } = require('../services/cloakroomCredentialService');
const { notifyOccupancyChange } = require('../services/occupancyService');
const {
  getKolkataTime,
  addDaysToDateStr,
  resolveSlotDefById,
  evaluateSlotLifecycle
} = require('../services/slotsEngine');

/**
 * Resolve bookings matching targetDate OR active midnight spillover (00:00..06:59 IST)
 * on the previous festival service date when staff scans without a visitDateOverride.
 */
function resolveGateBookingMatch(family, { targetDate, explicitDateRequested, bookingId, kolkata }) {
  const bookings = Array.isArray(family?.bookings) ? family.bookings : [];

  if (bookingId) {
    const byId = bookings.find(b => b.bookingId === bookingId && b.status === 'confirmed');
    if (byId) return { booking: byId, matchedDate: byId.visitDate };
  }

  const exactConfirmed = bookings.find(b => b.visitDate === targetDate && b.status === 'confirmed');
  if (exactConfirmed) return { booking: exactConfirmed, matchedDate: targetDate };

  // Midnight spillover handling: between 00:00 and 06:59 IST, check previous festival service date
  if (!explicitDateRequested && kolkata.currentHour < 7) {
    const prevServiceDate = addDaysToDateStr(kolkata.todayStr, -1);
    const spillover = bookings.find(b => {
      if (b.visitDate !== prevServiceDate || b.status !== 'confirmed') return false;
      if (b.checkStatus === 'checked_in') return true; // Devotee already inside awaiting exit
      const slotDef = resolveSlotDefById(b.visitDate, b.slotId);
      if (!slotDef || slotDef.hour >= 7) return false;
      const lifecycle = evaluateSlotLifecycle(b.visitDate, slotDef, kolkata);
      return lifecycle.isMidnightSpillover && lifecycle.isEntryAllowed;
    });
    if (spillover) return { booking: spillover, matchedDate: prevServiceDate };
  }

  return { booking: null, matchedDate: targetDate };
}

function buildSlotLifecycleMeta(booking, kolkata) {
  if (!booking?.visitDate || !booking?.slotId) return null;
  const def = resolveSlotDefById(booking.visitDate, booking.slotId);
  if (!def) return null;
  const lifecycle = evaluateSlotLifecycle(booking.visitDate, def, kolkata);
  return {
    phase: lifecycle.phase,
    isActiveVisit: lifecycle.isActiveVisit,
    isExpired: lifecycle.isExpired,
    isMidnightSpillover: lifecycle.isMidnightSpillover,
    civilDate: lifecycle.civilDateStr,
    startIsoIst: lifecycle.startIsoIst,
    endIsoIst: lifecycle.endIsoIst
  };
}

function resolveBookingMemberStates(family, booking) {
  const members = Array.isArray(family?.members) ? family.members : [];
  const existing = Array.isArray(booking?.memberStates) ? booking.memberStates : [];

  return members.map((m, idx) => {
    const found = existing.find(s => Number(s.memberIndex) === idx);
    if (found) {
      return {
        memberIndex: idx,
        name: found.name || m.name,
        gateStatus: found.gateStatus ?? null,
        checkInAt: found.checkInAt || null,
        checkOutAt: found.checkOutAt || null,
        entryCount: found.entryCount || 0,
        exitCount: found.exitCount || 0,
        emergencyExited: Boolean(found.emergencyExited)
      };
    }
    return {
      memberIndex: idx,
      name: m.name,
      gateStatus: booking?.checkStatus || null,
      checkInAt: booking?.checkInAt || null,
      checkOutAt: booking?.checkOutAt || null,
      entryCount: booking?.checkStatus ? 1 : 0,
      exitCount: booking?.checkStatus === 'checked_out' ? 1 : 0,
      emergencyExited: false
    };
  });
}

function summarizeMemberGateStatus(memberStates) {
  const insideCount = memberStates.filter(s => s.gateStatus === 'checked_in').length;
  const exitedCount = memberStates.filter(s => s.gateStatus === 'checked_out').length;
  const totalCount = memberStates.length;
  let derivedCheckStatus = null;
  if (insideCount > 0) derivedCheckStatus = 'checked_in';
  else if (exitedCount > 0) derivedCheckStatus = 'checked_out';
  return { insideCount, exitedCount, totalCount, derivedCheckStatus };
}

async function recordMovementLedger({
  family,
  booking,
  action,
  scope = 'family',
  memberIndices = [],
  memberNames = [],
  headcountDelta,
  source = 'qr',
  reason = '',
  actor
}) {
  if (!headcountDelta || headcountDelta === 0) return null;
  const absCount = Math.abs(headcountDelta);
  try {
    return await GateMovement.create({
      eventId: `GM-${Date.now()}-${crypto.randomInt(100, 999)}`,
      familyCode: family.familyCode,
      bookingId: booking.bookingId,
      visitDate: booking.visitDate,
      slotId: booking.slotId,
      action,
      scope,
      memberIndices,
      memberNames,
      headcountDelta,
      absCount,
      source,
      reason: String(reason || '').trim(),
      actorId: String(actor?.id || actor?.userId || 'staff'),
      actorRole: String(actor?.role || 'staff'),
      timestamp: new Date()
    });
  } catch (err) {
    console.warn('[GateMovement] Failed to append ledger:', err.message);
    return null;
  }
}
const { verifyQr, generateSignedQr } = require('../services/qrService');

function parseIncomingCode(rawInput) {
  if (!rawInput) return null;
  const trimmed = String(rawInput).trim();

  // If it's a JSON payload from MyBookings QR
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.data && parsed.data.familyCode) return parsed.data.familyCode.toUpperCase();
      if (parsed.familyCode) return parsed.familyCode.toUpperCase();
    } catch (e) {
      // not valid JSON, treat as raw code
    }
  }

  // Raw family code (clean non-alphanumeric)
  return trimmed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/**
 * POST /api/checkin
 * Staff-only gate scanner endpoint.
 *
 * Enforces:
 * 1. HMAC verification for signed QRs (tampered QR rejected with HTTP 400).
 * 2. Legacy payload accepted for staff only during cutover.
 * 3. Atomic conditional toggle: null -> checked_in -> checked_out.
 * 4. Exit twice rejected with HTTP 400.
 */
async function checkinGate(req, res) {
  try {
    const isStaff = req.user && ['staff', 'admin'].includes(req.user.role);
    const rawInput = req.body.qrPayload || req.body.rawCode || req.body.code || req.body.familyCode;

    if (!rawInput) {
      return res.status(400).json({ error: 'Valid QR code ya family code zaroori hai.' });
    }

    // 1. Verify QR signature & legacy policy
    const verification = verifyQr(rawInput, isStaff);
    if (!verification.valid) {
      if (verification.error === 'TAMPERED_QR') {
        return res.status(400).json({
          error: 'Tampered QR signature detected. Pass rejected for security reasons.'
        });
      }
      if (verification.error === 'LEGACY_NOT_ALLOWED') {
        return res.status(403).json({
          error: 'Legacy QR payload accepted for staff only. Devotees must present signed passes.'
        });
      }
      return res.status(400).json({ error: verification.message || 'Invalid QR code.' });
    }

    const familyCode = (verification.familyCode || parseIncomingCode(rawInput)).toUpperCase().trim();
    const family = await Family.findOne({ familyCode });

    if (!family) {
      return res.status(404).json({ error: `Family code "${familyCode}" nahi mila.` });
    }

    const kolkata = getKolkataTime();
    const { todayStr } = kolkata;
    const explicitDateRequested = Boolean(req.body.visitDateOverride || verification.visitDate);
    const targetDate = req.body.visitDateOverride || verification.visitDate || todayStr;

    // 2. Identify target booking (including active post-midnight festival spillover passes)
    const { booking } = resolveGateBookingMatch(family, {
      targetDate,
      explicitDateRequested,
      bookingId: verification.bookingId,
      kolkata
    });

    if (!booking) {
      return res.status(404).json({
        error: `Is family ki ${targetDate} ke liye koi confirmed booking nahi hai.`,
        family: { familyCode: family.familyCode, familyName: family.familyName }
      });
    }

    const nowIso = new Date().toISOString();

    // 3. State transition: null -> checked_in -> checked_out
    if (booking.checkStatus === 'checked_out') {
      // Exit twice rejected
      return res.status(400).json({
        error: 'Exit twice rejected: This pass has already completed check-out and cannot be used again.'
      });
    }

    if (!booking.checkStatus || booking.checkStatus === null) {
      const initialStates = resolveBookingMemberStates(family, booking).map(s => ({
        ...s,
        gateStatus: 'checked_in',
        checkInAt: nowIso,
        entryCount: (s.entryCount || 0) + 1
      }));

      // Transition: null -> checked_in (Atomic conditional update)
      const updatedFamily = await Family.findOneAndUpdate(
        {
          familyCode: family.familyCode,
          bookings: {
            $elemMatch: {
              bookingId: booking.bookingId,
              status: 'confirmed',
              checkStatus: null
            }
          }
        },
        {
          $set: {
            'bookings.$.checkStatus': 'checked_in',
            'bookings.$.checkInAt': nowIso,
            'bookings.$.memberStates': initialStates
          }
        },
        { new: true }
      );

      if (!updatedFamily) {
        return res.status(409).json({ error: 'Check-in state conflict. Please retry scan.' });
      }

      const updatedBooking = updatedFamily.bookings.find(b => b.bookingId === booking.bookingId);
      const count = updatedFamily.members.length || 1;

      await recordMovementLedger({
        family: updatedFamily,
        booking: updatedBooking,
        action: 'entry',
        scope: 'family',
        memberIndices: initialStates.map(s => s.memberIndex),
        memberNames: initialStates.map(s => s.name),
        headcountDelta: count,
        source: verification.isLegacy ? 'legacy' : 'qr',
        actor: req.user
      });

      // AuditLog entry for gate action per Phase 8 specification
      await AuditLog.create({
        actorId: req.user?.id || req.user?.userId || 'staff',
        actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
        actorRole: req.user?.role || 'staff',
        action: 'GATE_ENTRY',
        targetType: 'FamilyBooking',
        targetId: booking.bookingId,
        details: {
          familyCode: updatedFamily.familyCode,
          bookingId: booking.bookingId,
          visitDate: booking.visitDate,
          slotId: booking.slotId,
          membersCount: updatedFamily.members.length
        },
        timestamp: new Date()
      }).catch(err => console.warn('[AuditLog] Check-in audit log failed:', err.message));

      notifyOccupancyChange();

      return res.json({
        success: true,
        action: 'entry',
        checkStatus: 'checked_in',
        message: 'Entry safaltapoorvak darj ho gayi (Checked In)',
        family: {
          familyCode: updatedFamily.familyCode,
          familyName: updatedFamily.familyName,
          leadPhone: updatedFamily.leadPhone,
          membersCount: updatedFamily.members.length
        },
        booking: updatedBooking
      });
    }

    if (booking.checkStatus === 'checked_in') {
      const currentStates = resolveBookingMemberStates(family, booking);
      const activeInside = currentStates.filter(s => s.gateStatus === 'checked_in');
      const nextStates = currentStates.map(s => (
        s.gateStatus === 'checked_in'
          ? { ...s, gateStatus: 'checked_out', checkOutAt: nowIso, exitCount: (s.exitCount || 0) + 1 }
          : s
      ));
      const exitDelta = activeInside.length > 0 ? activeInside.length : (family.members.length || 1);

      // Transition: checked_in -> checked_out (Atomic conditional update)
      const updatedFamily = await Family.findOneAndUpdate(
        {
          familyCode: family.familyCode,
          bookings: {
            $elemMatch: {
              bookingId: booking.bookingId,
              status: 'confirmed',
              checkStatus: 'checked_in'
            }
          }
        },
        {
          $set: {
            'bookings.$.checkStatus': 'checked_out',
            'bookings.$.checkOutAt': nowIso,
            'bookings.$.memberStates': nextStates
          }
        },
        { new: true }
      );

      if (!updatedFamily) {
        return res.status(409).json({ error: 'Check-out state conflict. Please retry scan.' });
      }

      const updatedBooking = updatedFamily.bookings.find(b => b.bookingId === booking.bookingId);

      await recordMovementLedger({
        family: updatedFamily,
        booking: updatedBooking,
        action: 'exit',
        scope: 'family',
        memberIndices: activeInside.map(s => s.memberIndex),
        memberNames: activeInside.map(s => s.name),
        headcountDelta: -exitDelta,
        source: verification.isLegacy ? 'legacy' : 'qr',
        actor: req.user
      });

      // AuditLog entry for gate action per Phase 8 specification
      await AuditLog.create({
        actorId: req.user?.id || req.user?.userId || 'staff',
        actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
        actorRole: req.user?.role || 'staff',
        action: 'GATE_EXIT',
        targetType: 'FamilyBooking',
        targetId: booking.bookingId,
        details: {
          familyCode: updatedFamily.familyCode,
          bookingId: booking.bookingId,
          visitDate: booking.visitDate,
          slotId: booking.slotId,
          membersCount: updatedFamily.members.length
        },
        timestamp: new Date()
      }).catch(err => console.warn('[AuditLog] Check-in audit log failed:', err.message));

      notifyOccupancyChange();

      return res.json({
        success: true,
        action: 'exit',
        checkStatus: 'checked_out',
        message: 'Exit safaltapoorvak darj ho gayi (Checked Out)',
        family: {
          familyCode: updatedFamily.familyCode,
          familyName: updatedFamily.familyName,
          leadPhone: updatedFamily.leadPhone,
          membersCount: updatedFamily.members.length
        },
        booking: updatedBooking
      });
    }

    return res.status(400).json({ error: 'Invalid booking state for check-in.' });
  } catch (err) {
    console.error('[checkinGate] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/checkin/verify-qr
 * Inspect and verify a QR payload without executing a check-in transition.
 */
async function verifyQrEndpoint(req, res) {
  try {
    let isStaff = req.user && ['staff', 'admin'].includes(req.user.role);
    if (!isStaff) {
      let token = req.cookies?.accessToken;
      if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        token = req.headers.authorization.split(' ')[1];
      }
      if (token) {
        try {
          const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
          if (['staff', 'admin'].includes(decoded.role)) {
            isStaff = true;
          }
        } catch (e) {}
      }
    }
    const rawInput = req.body.qrPayload || req.body.rawCode || req.body.code;

    const verification = verifyQr(rawInput, isStaff);
    if (!verification.valid) {
      if (verification.error === 'TAMPERED_QR') {
        return res.status(400).json({
          valid: false,
          error: 'Tampered QR signature detected. Pass rejected for security reasons.'
        });
      }
      if (verification.error === 'LEGACY_NOT_ALLOWED') {
        return res.status(403).json({
          valid: false,
          error: 'Legacy QR payload accepted for staff only. Devotees must present signed passes.'
        });
      }
      return res.status(400).json({ valid: false, error: verification.message });
    }

    return res.json({
      valid: true,
      isLegacy: verification.isLegacy,
      familyCode: verification.familyCode,
      bookingId: verification.bookingId,
      visitDate: verification.visitDate
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/bookings/:bookingId/qr
 * Generates HMAC-signed QR string and metadata for an existing confirmed booking.
 */
async function getBookingQr(req, res) {
  try {
    const { bookingId } = req.params;
    const family = await Family.findOne({ 'bookings.bookingId': bookingId });

    if (!family) {
      return res.status(404).json({ error: 'Booking nahi mili.' });
    }

    const actorRole = req.user?.role === 'visitor' ? 'pilgrim' : req.user?.role;
    const isPrivileged = ['staff', 'admin'].includes(actorRole);

    if (!isPrivileged) {
      const isBookingScoped = req.user?.scope === 'booking_access';
      const actorId = req.user?.id || req.user?.userId || null;
      const actorCode = (req.user?.familyCode || '').toUpperCase().trim();

      if (isBookingScoped) {
        const authorizedCodes = Array.isArray(req.user?.authorizedCodes)
          ? req.user.authorizedCodes.map(c => String(c).toUpperCase().trim())
          : [];
        const matchesScope =
          (actorCode && actorCode === family.familyCode) ||
          authorizedCodes.includes(family.familyCode);

        if (!matchesScope) {
          return res.status(403).json({
            error: 'Access denied: You do not have permission to access this pass.'
          });
        }
        if (requiresAdditionalOwnershipProof(family) && !req.user?.verifiedRecovery) {
          return res.status(403).json({
            requiresAdditionalVerification: true,
            code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
            error: 'Additional ownership verification is required to access this pass.'
          });
        }
      } else {
        const actorPhone = (req.user?.phone || req.user?.leadPhone || '').trim();
        const actorEmail = (req.user?.email || '').trim().toLowerCase();
        const notOwnedByOtherUser = !family.userId || (actorId && String(family.userId) === String(actorId));
        const userIdMatches = Boolean(actorId && family.userId && String(family.userId) === String(actorId));
        const phoneMatches = Boolean(actorId && actorPhone && family.leadPhone === actorPhone && notOwnedByOtherUser);
        const emailMatches = Boolean(actorId && actorEmail && family.ownerEmail && family.ownerEmail === actorEmail && notOwnedByOtherUser);

        if (!userIdMatches && !phoneMatches && !emailMatches) {
          return res.status(403).json({
            error: 'Access denied: You do not have permission to access this pass.'
          });
        }
        if (requiresAdditionalOwnershipProof(family) && !(await isVerifiedAccountOwner(actorId, family))) {
          return res.status(403).json({
            requiresAdditionalVerification: true,
            code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
            error: 'Additional ownership verification is required to access this pass.'
          });
        }
      }
    }

    const booking = family.bookings.find(b => b.bookingId === bookingId);
    if (!booking) {
      return res.status(404).json({ error: 'Booking nahi mili.' });
    }

    const signedPayload = generateSignedQr({
      familyCode: family.familyCode,
      bookingId: booking.bookingId,
      visitDate: booking.visitDate,
      slotId: booking.slotId,
      headcount: (family.members || []).length || 1
    });

    return res.json({
      success: true,
      familyCode: family.familyCode,
      bookingId: booking.bookingId,
      qrPayload: signedPayload.qrString,
      data: signedPayload.data,
      sig: signedPayload.sig
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/tracking/consent
 * Pilgrim records or updates consent for member location tracking.
 */
async function updateTrackingConsent(req, res) {
  try {
    const { familyCode, memberIndex = 0, consent = true } = req.body;
    if (!familyCode) {
      return res.status(400).json({ error: 'Family code zaroori hai.' });
    }

    const family = await Family.findOne({ familyCode: familyCode.toUpperCase().trim() });
    if (!family) {
      return res.status(404).json({ error: 'Family nahi mili.' });
    }

    if (!family.members[memberIndex]) {
      return res.status(404).json({ error: 'Member nahi mila.' });
    }

    family.members[memberIndex].trackingConsent = Boolean(consent);
    await family.save();

    await AuditLog.create({
      actorId: req.user?.id || req.user?.userId || 'staff',
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole: req.user?.role || 'staff',
      action: action === 'record_entry' ? 'GATE_ENTRY' : 'GATE_EXIT',
      targetType: 'FamilyBooking',
      targetId: booking.bookingId,
      details: {
        familyCode: family.familyCode,
        bookingId: booking.bookingId,
        visitDate: booking.visitDate,
        membersCount: family.members.length
      },
      timestamp: new Date()
    }).catch(err => console.warn('[AuditLog] Gate action log failed:', err.message));

    return res.json({
      success: true,
      familyCode: family.familyCode,
      memberIndex,
      memberName: family.members[memberIndex].name,
      trackingConsent: family.members[memberIndex].trackingConsent
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/tracking/location
 * Devotee mobile client updates the member's last known location.
 *
 * Privacy rule:
 * - Requires explicit pilgrim consent.
 * - Stores ONLY the last location (overwriting previous entry) to avoid storing full history.
 */
async function recordMemberLocation(req, res) {
  try {
    const { familyCode, memberIndex = 0, latitude, longitude, zone, consent } = req.body;

    if (!familyCode || latitude === undefined || longitude === undefined) {
      return res.status(400).json({ error: 'Family code, latitude, aur longitude zaroori hain.' });
    }

    const family = await Family.findOne({ familyCode: familyCode.toUpperCase().trim() });
    if (!family) {
      return res.status(404).json({ error: 'Family nahi mili.' });
    }

    const member = family.members[memberIndex];
    if (!member) {
      return res.status(404).json({ error: 'Member nahi mila.' });
    }

    // Enforce consent check
    if (!consent && !member.trackingConsent) {
      return res.status(403).json({
        error: 'Pilgrim consent required for location tracking.'
      });
    }

    // Persist only the single last location
    const now = new Date();
    family.members[memberIndex].lastLocation = {
      latitude: Number(latitude),
      longitude: Number(longitude),
      zone: zone || 'Prem Mandir Corridor',
      timestamp: now
    };
    family.members[memberIndex].lastSeen = now.toISOString();
    family.members[memberIndex].trackingConsent = true;

    await family.save();

    await AuditLog.create({
      actorId: req.user?.id || req.user?.userId || 'staff',
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole: req.user?.role || 'staff',
      action: action === 'record_entry' ? 'GATE_ENTRY' : 'GATE_EXIT',
      targetType: 'FamilyBooking',
      targetId: booking.bookingId,
      details: {
        familyCode: family.familyCode,
        bookingId: booking.bookingId,
        visitDate: booking.visitDate,
        membersCount: family.members.length
      },
      timestamp: new Date()
    }).catch(err => console.warn('[AuditLog] Gate action log failed:', err.message));

    return res.json({
      success: true,
      message: 'Last location recorded successfully.',
      member: {
        name: family.members[memberIndex].name,
        lastLocation: family.members[memberIndex].lastLocation,
        lastSeen: family.members[memberIndex].lastSeen
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/tracking/family/:code
 * Staff and Admin endpoint to view the last known location of family members.
 */
async function getFamilyTracking(req, res) {
  try {
    const { code } = req.params;
    if (!code) {
      return res.status(400).json({ error: 'Family code zaroori hai.' });
    }

    const family = await Family.findOne({ familyCode: code.toUpperCase().trim() });
    if (!family) {
      return res.status(404).json({ error: 'Family nahi mili.' });
    }

    return res.json({
      familyCode: family.familyCode,
      familyName: family.familyName,
      leadPhone: family.leadPhone,
      members: family.members.map(m => ({
        name: m.name,
        hasPhone: m.hasPhone,
        trackingConsent: !!m.trackingConsent,
        lastLocation: m.lastLocation || null,
        lastSeen: m.lastSeen || null
      }))
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * Phase 1: Lookup only — returns all bookings for the family on the target date.
 * Safe to call repeatedly during camera scanning.
 */
async function lookupFamilyPass(req, res) {
  try {
    const isStaff = req.user && ['staff', 'admin'].includes(req.user.role);
    const { rawCode, visitDateOverride } = req.body;

    const verification = verifyQr(rawCode, isStaff);
    const familyCode = verification.valid
      ? verification.familyCode
      : parseIncomingCode(rawCode);

    if (!familyCode) {
      return res.status(400).json({ error: 'Valid family code ya QR code scan karein.' });
    }

    const family = await Family.findOne({ familyCode });
    if (!family) {
      return res.status(404).json({ error: `Family code "${familyCode}" nahi mila.` });
    }

    const kolkata = getKolkataTime();
    const { todayStr } = kolkata;
    const explicitDateRequested = Boolean(visitDateOverride || verification.visitDate);
    const targetDate = visitDateOverride || verification.visitDate || todayStr;
    let resolvedTargetDate = targetDate;
    let todayBookings = family.bookings.filter(b => b.visitDate === targetDate);

    // After midnight (00:00..06:59 IST), also locate active midnight spillover passes from previous festival date
    if (todayBookings.length === 0 && !explicitDateRequested && kolkata.currentHour < 7) {
      const prevServiceDate = addDaysToDateStr(todayStr, -1);
      const spilloverBookings = family.bookings.filter(b => {
        if (b.visitDate !== prevServiceDate) return false;
        const slotDef = resolveSlotDefById(b.visitDate, b.slotId);
        if (!slotDef || slotDef.hour >= 7) return false;
        if (b.checkStatus === 'checked_in') return true;
        const lifecycle = evaluateSlotLifecycle(b.visitDate, slotDef, kolkata);
        return lifecycle.isMidnightSpillover && !lifecycle.isExpired;
      });
      if (spilloverBookings.length > 0) {
        todayBookings = spilloverBookings;
        resolvedTargetDate = prevServiceDate;
      }
    }

    if (todayBookings.length === 0) {
      return res.status(404).json({
        error: `Is family ki ${targetDate} ke liye koi booking nahi hai.`,
        family: {
          familyCode: family.familyCode,
          familyName: family.familyName,
          membersCount: family.members.length
        }
      });
    }

    const bIds = todayBookings.map(b => b.bookingId);
    const [deposits, movements] = await Promise.all([
      CloakroomDeposit.find({ bookingId: { $in: bIds } }).lean(),
      GateMovement.find({ bookingId: { $in: bIds } }).sort({ timestamp: -1 }).limit(30).lean()
    ]);

    const depByBk = new Map();
    for (const d of deposits) {
      if (!depByBk.has(d.bookingId) || d.status !== 'returned') depByBk.set(d.bookingId, d);
    }

    const now = new Date();
    return res.json({
      family: {
        familyCode: family.familyCode,
        familyName: family.familyName,
        leadPhone: family.leadPhone,
        membersCount: family.members.length,
        members: family.members
      },
      bookings: todayBookings.map(b => {
        const memberStates = resolveBookingMemberStates(family, b);
        const gateSummary = summarizeMemberGateStatus(memberStates);
        const dep = depByBk.get(b.bookingId) || null;
        return {
          bookingId: b.bookingId,
          visitDate: b.visitDate,
          slotId: b.slotId,
          channel: b.channel || 'online',
          status: b.status,
          checkStatus: b.checkStatus,
          checkInAt: b.checkInAt,
          checkOutAt: b.checkOutAt,
          depositStatus: b.depositStatus || (dep ? dep.status : 'none'),
          declaredItems: summarizeFamilyDeclaredItems(family, b),
          memberStates,
          gateSummary,
          activeDeposit: dep ? sanitizeDepositForDevotee(dep, calculateDepositCharges(dep, now)) : null,
          slotLifecycle: buildSlotLifecycleMeta(b, kolkata)
        };
      }),
      gateMovements: movements,
      targetDate: resolvedTargetDate
    });
  } catch (err) {
    console.error('[lookupFamilyPass] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

const SUPPORTED_GATE_ACTIONS = [
  'record_entry',
  'record_exit',
  'record_member_entry',
  'record_member_exit',
  'record_reentry',
  'emergency_exit',
  'manual_correction'
];

/**
 * Phase 2: Staff explicitly chooses an action for a specific booking or subset of visitors.
 */
async function recordGateAction(req, res) {
  try {
    const {
      familyCode,
      bookingId,
      action,
      memberIndices,
      reason = '',
      correctionType
    } = req.body;

    if (!familyCode || !bookingId) {
      return res.status(400).json({ error: 'Family code aur Booking ID zaroori hain.' });
    }

    if (!SUPPORTED_GATE_ACTIONS.includes(action)) {
      return res.status(400).json({ error: `Unsupported action. Allowed: ${SUPPORTED_GATE_ACTIONS.join(', ')}` });
    }

    const family = await Family.findOne({ familyCode: familyCode.toUpperCase().trim() });
    if (!family) {
      return res.status(404).json({ error: `Family code "${familyCode}" nahi mila.` });
    }

    const bookingIndex = family.bookings.findIndex(b => b.bookingId === bookingId);
    if (bookingIndex === -1) {
      return res.status(404).json({ error: 'Booking nahi mili.' });
    }

    const booking = family.bookings[bookingIndex];
    if (booking.status === 'cancelled' && action !== 'emergency_exit') {
      return res.status(400).json({ error: 'Ye booking cancel ho chuki hai. Entry allowed nahi hai.' });
    }

    const nowIso = new Date().toISOString();
    const memberStates = resolveBookingMemberStates(family, booking);
    let headcountDelta = 0;
    let movementAction = 'entry';
    let movementScope = 'family';
    let affectedIndices = [];
    let affectedNames = [];
    let sourceLabel = 'manual';
    let responseAction = action;

    const validateIndices = (rawList) => {
      if (!Array.isArray(rawList) || rawList.length === 0) return null;
      const valid = rawList.filter(i => Number.isInteger(i) && i >= 0 && i < memberStates.length);
      return valid.length === rawList.length ? Array.from(new Set(valid)) : null;
    };

    if (action === 'record_entry') {
      if (booking.checkStatus === 'checked_in' && memberStates.every(s => s.gateStatus === 'checked_in')) {
        return res.status(400).json({ error: 'Is family ki entry pehle se darj hai.' });
      }
      if (booking.checkStatus === 'checked_out') {
        return res.status(400).json({ error: 'Ye pass already use ho chuka hai (exit complete).' });
      }

      const targets = memberStates.filter(s => s.gateStatus === null);
      if (targets.length === 0) {
        return res.status(400).json({ error: 'Is family ki entry pehle se darj hai.' });
      }

      for (const t of targets) {
        t.gateStatus = 'checked_in';
        t.checkInAt = nowIso;
        t.entryCount += 1;
        affectedIndices.push(t.memberIndex);
        affectedNames.push(t.name);
      }

      booking.checkStatus = 'checked_in';
      booking.checkInAt = booking.checkInAt || nowIso;
      headcountDelta = targets.length;
      movementAction = 'entry';
      responseAction = 'entry';
    } else if (action === 'record_exit') {
      const inside = memberStates.filter(s => s.gateStatus === 'checked_in');
      if (inside.length === 0) {
        if (!booking.checkStatus || booking.checkStatus === null) {
          return res.status(400).json({ error: 'Pehle entry darj karein — exit bina entry ke darj nahi ho sakti.' });
        }
        return res.status(400).json({ error: 'Is family ki exit pehle se darj hai.' });
      }

      for (const t of inside) {
        t.gateStatus = 'checked_out';
        t.checkOutAt = nowIso;
        t.exitCount += 1;
        affectedIndices.push(t.memberIndex);
        affectedNames.push(t.name);
      }

      booking.checkStatus = 'checked_out';
      booking.checkOutAt = nowIso;
      headcountDelta = -inside.length;
      movementAction = 'exit';
      responseAction = 'exit';
    } else if (action === 'record_member_entry') {
      const indices = validateIndices(memberIndices);
      if (!indices) {
        return res.status(400).json({ error: 'Valid memberIndices array is required for individual check-in.' });
      }
      for (const idx of indices) {
        const st = memberStates[idx];
        if (st.gateStatus === 'checked_in') {
          return res.status(400).json({ error: `${st.name} is already checked in.` });
        }
        if (st.gateStatus === 'checked_out') {
          return res.status(400).json({ error: `${st.name} has already exited. Use audited re-entry if permitted.` });
        }
      }
      for (const idx of indices) {
        const st = memberStates[idx];
        st.gateStatus = 'checked_in';
        st.checkInAt = nowIso;
        st.entryCount += 1;
        affectedIndices.push(idx);
        affectedNames.push(st.name);
      }
      booking.checkStatus = 'checked_in';
      booking.checkInAt = booking.checkInAt || nowIso;
      headcountDelta = indices.length;
      movementAction = 'entry';
      movementScope = 'member';
      responseAction = 'member_entry';
    } else if (action === 'record_member_exit') {
      const indices = validateIndices(memberIndices);
      if (!indices) {
        return res.status(400).json({ error: 'Valid memberIndices array is required for individual exit.' });
      }
      for (const idx of indices) {
        const st = memberStates[idx];
        if (st.gateStatus !== 'checked_in') {
          return res.status(400).json({ error: `${st.name} has not been checked in yet and cannot record normal exit.` });
        }
      }
      for (const idx of indices) {
        const st = memberStates[idx];
        st.gateStatus = 'checked_out';
        st.checkOutAt = nowIso;
        st.exitCount += 1;
        affectedIndices.push(idx);
        affectedNames.push(st.name);
      }
      const { derivedCheckStatus } = summarizeMemberGateStatus(memberStates);
      booking.checkStatus = derivedCheckStatus || 'checked_out';
      if (booking.checkStatus === 'checked_out') {
        booking.checkOutAt = nowIso;
      }
      headcountDelta = -indices.length;
      movementAction = 'exit';
      movementScope = 'member';
      responseAction = 'member_exit';
    } else if (action === 'record_reentry') {
      if (!reason || String(reason).trim().length < 5) {
        return res.status(400).json({ error: 'Audited re-entry requires a reason (min 5 characters).' });
      }
      const indices = validateIndices(memberIndices) ||
        memberStates.filter(s => s.gateStatus === 'checked_out').map(s => s.memberIndex);
      if (!indices || indices.length === 0) {
        return res.status(400).json({ error: 'No previously exited members selected for re-entry.' });
      }
      for (const idx of indices) {
        const st = memberStates[idx];
        if (st.gateStatus !== 'checked_out') {
          return res.status(400).json({ error: `${st.name} must have exited before recording re-entry.` });
        }
      }
      for (const idx of indices) {
        const st = memberStates[idx];
        st.gateStatus = 'checked_in';
        st.checkInAt = nowIso;
        st.entryCount += 1;
        affectedIndices.push(idx);
        affectedNames.push(st.name);
      }
      booking.checkStatus = 'checked_in';
      headcountDelta = indices.length;
      movementAction = 'reentry';
      movementScope = indices.length === memberStates.length ? 'family' : 'member';
      responseAction = 'reentry';
    } else if (action === 'emergency_exit') {
      // Physical emergency egress MUST NEVER be blocked by unpaid dues, prior state, or missing QR
      const emgReason = String(reason || 'Emergency evacuation / medical exit override').trim();
      const indices = validateIndices(memberIndices) || memberStates.map(s => s.memberIndex);
      let checkedInExited = 0;

      for (const idx of indices) {
        const st = memberStates[idx];
        if (st.gateStatus === 'checked_in') {
          checkedInExited += 1;
        }
        st.gateStatus = 'checked_out';
        st.checkOutAt = nowIso;
        st.emergencyExited = true;
        if (st.exitCount === 0 && st.entryCount > 0) st.exitCount += 1;
        affectedIndices.push(idx);
        affectedNames.push(st.name);
      }

      const { derivedCheckStatus } = summarizeMemberGateStatus(memberStates);
      booking.checkStatus = derivedCheckStatus || 'checked_out';
      booking.checkOutAt = nowIso;
      headcountDelta = checkedInExited > 0 ? -checkedInExited : 0;
      movementAction = 'emergency_exit';
      sourceLabel = 'emergency';
      responseAction = 'emergency_exit';

      if (checkedInExited === 0) {
        // Record audit log for emergency exit even when entry wasn't scanned, without decrementing occupancy below 0
        await GateMovement.create({
          eventId: `GM-EMG-${Date.now()}-${crypto.randomInt(100, 999)}`,
          familyCode: family.familyCode,
          bookingId: booking.bookingId,
          visitDate: booking.visitDate,
          slotId: booking.slotId,
          action: 'emergency_exit',
          scope: indices.length === memberStates.length ? 'family' : 'member',
          memberIndices: affectedIndices,
          memberNames: affectedNames,
          headcountDelta: 0,
          absCount: indices.length,
          source: 'emergency',
          reason: emgReason,
          actorId: String(req.user?.id || req.user?.userId || 'staff'),
          actorRole: String(req.user?.role || 'staff'),
          timestamp: new Date()
        }).catch(() => {});
      }
    } else if (action === 'manual_correction') {
      if (!reason || String(reason).trim().length < 5) {
        return res.status(400).json({ error: 'Manual gate correction requires an audit reason (min 5 characters).' });
      }
      if (!['entry_correction', 'exit_correction'].includes(correctionType)) {
        return res.status(400).json({ error: 'correctionType must be "entry_correction" or "exit_correction".' });
      }
      const indices = validateIndices(memberIndices) || memberStates.map(s => s.memberIndex);
      if (correctionType === 'entry_correction') {
        for (const idx of indices) {
          const st = memberStates[idx];
          if (st.gateStatus !== 'checked_in') {
            st.gateStatus = 'checked_in';
            st.checkInAt = nowIso;
            st.entryCount += 1;
            headcountDelta += 1;
          }
          affectedIndices.push(idx);
          affectedNames.push(st.name);
        }
        booking.checkStatus = 'checked_in';
        movementAction = 'manual_entry_correction';
      } else {
        for (const idx of indices) {
          const st = memberStates[idx];
          if (st.gateStatus === 'checked_in') {
            headcountDelta -= 1;
          }
          st.gateStatus = 'checked_out';
          st.checkOutAt = nowIso;
          st.exitCount += 1;
          affectedIndices.push(idx);
          affectedNames.push(st.name);
        }
        const { derivedCheckStatus } = summarizeMemberGateStatus(memberStates);
        booking.checkStatus = derivedCheckStatus || 'checked_out';
        if (booking.checkStatus === 'checked_out') booking.checkOutAt = nowIso;
        movementAction = 'manual_exit_correction';
      }
      sourceLabel = 'lost_pass_recovery';
      movementScope = indices.length === memberStates.length ? 'family' : 'member';
      responseAction = correctionType;
    }

    booking.memberStates = memberStates;
    family.bookings[bookingIndex] = booking;
    family.markModified('bookings');
    await family.save();

    if (headcountDelta !== 0) {
      await recordMovementLedger({
        family,
        booking,
        action: movementAction,
        scope: movementScope,
        memberIndices: affectedIndices,
        memberNames: affectedNames,
        headcountDelta,
        source: sourceLabel,
        reason,
        actor: req.user
      });
    }

    await AuditLog.create({
      actorId: req.user?.id || req.user?.userId || 'staff',
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole: req.user?.role || 'staff',
      action: movementAction.toUpperCase(),
      targetType: 'FamilyBooking',
      targetId: booking.bookingId,
      details: {
        familyCode: family.familyCode,
        bookingId: booking.bookingId,
        visitDate: booking.visitDate,
        affectedIndices,
        headcountDelta,
        reason: String(reason || '').trim(),
        membersCount: family.members.length
      },
      timestamp: new Date()
    }).catch(err => console.warn('[AuditLog] Gate action log failed:', err.message));

    notifyOccupancyChange();

    const gateSummary = summarizeMemberGateStatus(memberStates);
    return res.json({
      success: true,
      action: responseAction,
      message: action === 'record_entry' || action === 'record_member_entry' || action === 'record_reentry'
        ? 'Entry safaltapoorvak darj ho gayi (Checked In)'
        : action === 'emergency_exit'
          ? 'Emergency exit recorded immediately (safety override).'
          : 'Exit / Gate correction safaltapoorvak darj ho gayi.',
      family: {
        familyCode: family.familyCode,
        familyName: family.familyName,
        leadPhone: family.leadPhone,
        membersCount: family.members.length,
        members: family.members
      },
      memberStates,
      gateSummary,
      booking: family.bookings[bookingIndex]
    });
  } catch (err) {
    console.error('[recordGateAction] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

async function searchFamiliesAtGate(req, res) {
  try {
    const q = (req.query.q || '').trim();
    if (!q) {
      return res.json({ matches: [] });
    }

    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const families = await Family.find({
      $or: [
        { familyCode: regex },
        { familyName: regex },
        { leadPhone: regex },
        { 'members.name': regex }
      ]
    }).limit(20);

    const matches = families.map(f => ({
      familyCode: f.familyCode,
      familyName: f.familyName,
      leadPhone: f.leadPhone,
      membersCount: f.members.length,
      bookings: f.bookings
    }));

    return res.json({ matches });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  checkinGate,
  verifyQrEndpoint,
  getBookingQr,
  updateTrackingConsent,
  recordMemberLocation,
  getFamilyTracking,
  lookupFamilyPass,
  recordGateAction,
  searchFamiliesAtGate,
  parseIncomingCode
};
