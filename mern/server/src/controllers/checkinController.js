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

const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const Family = require('../models/Family');
const AuditLog = require('../models/AuditLog');
const { requiresAdditionalOwnershipProof, isVerifiedAccountOwner } = require('../services/pinSecurityService');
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
            'bookings.$.checkInAt': nowIso
          }
        },
        { new: true }
      );

      if (!updatedFamily) {
        return res.status(409).json({ error: 'Check-in state conflict. Please retry scan.' });
      }

      const updatedBooking = updatedFamily.bookings.find(b => b.bookingId === booking.bookingId);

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
            'bookings.$.checkOutAt': nowIso
          }
        },
        { new: true }
      );

      if (!updatedFamily) {
        return res.status(409).json({ error: 'Check-out state conflict. Please retry scan.' });
      }

      const updatedBooking = updatedFamily.bookings.find(b => b.bookingId === booking.bookingId);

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

    return res.json({
      family: {
        familyCode: family.familyCode,
        familyName: family.familyName,
        leadPhone: family.leadPhone,
        membersCount: family.members.length,
        members: family.members
      },
      bookings: todayBookings.map(b => ({
        bookingId: b.bookingId,
        visitDate: b.visitDate,
        slotId: b.slotId,
        channel: b.channel || 'online',
        status: b.status,
        checkStatus: b.checkStatus,
        checkInAt: b.checkInAt,
        checkOutAt: b.checkOutAt,
        slotLifecycle: buildSlotLifecycleMeta(b, kolkata)
      })),
      targetDate: resolvedTargetDate
    });
  } catch (err) {
    console.error('[lookupFamilyPass] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * Phase 2: Staff explicitly chooses an action for a specific booking.
 */
async function recordGateAction(req, res) {
  try {
    const { familyCode, bookingId, action } = req.body;

    if (!familyCode || !bookingId) {
      return res.status(400).json({ error: 'Family code aur Booking ID zaroori hain.' });
    }

    if (action !== 'record_entry' && action !== 'record_exit') {
      return res.status(400).json({ error: 'Action must be "record_entry" or "record_exit".' });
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
    if (booking.status === 'cancelled') {
      return res.status(400).json({ error: 'Ye booking cancel ho chuki hai. Entry allowed nahi hai.' });
    }

    const nowIso = new Date().toISOString();

    if (action === 'record_entry') {
      if (booking.checkStatus === 'checked_in') {
        return res.status(400).json({ error: 'Is family ki entry pehle se darj hai.' });
      }
      if (booking.checkStatus === 'checked_out') {
        return res.status(400).json({ error: 'Ye pass already use ho chuka hai (exit complete).' });
      }

      family.bookings[bookingIndex].checkStatus = 'checked_in';
      family.bookings[bookingIndex].checkInAt = nowIso;
    } else if (action === 'record_exit') {
      if (!booking.checkStatus || booking.checkStatus === null) {
        return res.status(400).json({ error: 'Pehle entry darj karein — exit bina entry ke darj nahi ho sakti.' });
      }
      if (booking.checkStatus === 'checked_out') {
        return res.status(400).json({ error: 'Is family ki exit pehle se darj hai.' });
      }

      family.bookings[bookingIndex].checkStatus = 'checked_out';
      family.bookings[bookingIndex].checkOutAt = nowIso;
    }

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
      action: action === 'record_entry' ? 'entry' : 'exit',
      message: action === 'record_entry'
        ? 'Entry safaltapoorvak darj ho gayi (Checked In)'
        : 'Exit safaltapoorvak darj ho gayi (Checked Out)',
      family: {
        familyCode: family.familyCode,
        familyName: family.familyName,
        leadPhone: family.leadPhone,
        membersCount: family.members.length,
        members: family.members
      },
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
