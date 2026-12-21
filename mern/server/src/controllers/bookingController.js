/**
 * bookingController.js — Core darshan booking, cancellation, and slot availability.
 *
 * Concurrency and Correctness Design:
 *   1. Step 1 (Ensure Slot): Upsert slot with $setOnInsert so concurrent upserts don't overwrite counts.
 *   2. Step 2 (Atomic Reserve): findOneAndUpdate with condition { bookedCount: { $lte: onlineLimit - n } }
 *      and atomic increment { $inc: { bookedCount: n } }. This avoids the Time-of-Check to Time-of-Use
 *      (TOCTOU) race condition inherent in read-then-write patterns where two concurrent requests read the
 *      same available seats and both reserve them, causing overselling.
 *      Alternative: Multi-document ACID transactions (session.startTransaction()) require a MongoDB replica set;
 *      single-document atomic conditional updates work reliably across standalone and clustered instances.
 *   3. Step 3 (Compensating write): If Family document creation fails after seat reservation, an immediate
 *      compensating write decrements bookedCount by -n to prevent seat leakage.
 *   4. Cancellation: Uses atomic conditional update on { 'bookings.status': 'confirmed' } to flip to 'cancelled'.
 *      If called twice, the second call matches zero records, ensuring seats are released exactly once.
 *   5. Each registration creates its own unique Family code (matching original system behavior).
 *   6. "My Bookings" queries all families for the phone number, fixing Known Bug 'g'.
 */

const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const Slot = require('../models/Slot');
const Family = require('../models/Family');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const festivalsIntegration = require('../integrations/festivals');
const {
  getSlotDefinitions,
  getFestivalDetailsMap,
  evaluateSlotLifecycle,
  isDateFullyPast,
  getKolkataTime,
  resolveSlotDefById
} = require('../services/slotsEngine');
const { generateSignedQr } = require('../services/qrService');
const {
  normalizeAndValidateBookingMembers,
  summarizeFamilyDeclaredItems
} = require('../services/itemValidationService');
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
  clearPinAttemptLock,
  extractOptionalPilgrimUser
} = require('../services/pinSecurityService');
const { verifyPhoneEmailCredential } = require('../services/smsService');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRandomCode() {
  let res = '';
  for (let i = 0; i < 6; i++) {
    res += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
  }
  return res;
}

async function getUniqueFamilyCode() {
  for (let attempts = 0; attempts < 20; attempts++) {
    const code = generateRandomCode();
    const exists = await Family.findOne({ familyCode: code });
    if (!exists) return code;
  }
  return 'FAM' + Math.floor(100 + Math.random() * 900);
}

/**
 * Ensures a Slot document exists in MongoDB with initialized quotas.
 * Uses $setOnInsert with upsert: true so concurrent calls never overwrite booked counts.
 */
async function ensureSlotDocument(dateStr, slotDef) {
  const slotCode = slotDef.slotCode || slotDef.slotId;
  const slotKey = `${dateStr}_${slotCode}`;
  try {
    await Slot.updateOne(
      { date: dateStr, slotCode },
      {
        $setOnInsert: {
          date: dateStr,
          slotCode,
          slotId: slotCode,
          slotKey,
          capacity: slotDef.capacity,
          onlineCapacity: slotDef.onlineCapacity || slotDef.onlineLimit,
          counterCapacity: slotDef.counterCapacity,
          bookedCount: 0,
          counterBookedCount: 0,
          isFestival: slotDef.isFestival,
          hour: slotDef.hour,
          label: slotDef.label
        }
      },
      { upsert: true }
    );
  } catch (err) {
    if (err.code !== 11000) throw err;
  }

  const doc = await Slot.findOne({ date: dateStr, slotCode });
  if (doc && doc.capacity !== slotDef.capacity) {
    const newOnlineCap = slotDef.onlineCapacity || slotDef.onlineLimit;
    const newCounterCap = slotDef.counterCapacity;
    const booked = doc.bookedCount || 0;
    const counterBooked = doc.counterBookedCount || 0;

    // Only adjust configured capacity if existing confirmed bookings remain safely within quota
    if (booked <= newOnlineCap && counterBooked <= newCounterCap) {
      await Slot.updateOne(
        { _id: doc._id },
        {
          $set: {
            capacity: slotDef.capacity,
            onlineCapacity: newOnlineCap,
            counterCapacity: newCounterCap,
            isFestival: slotDef.isFestival,
            updatedAt: new Date()
          }
        }
      );
      return Slot.findById(doc._id);
    }
  }
  return doc;
}

/**
 * Resolve effective capacities for a slot without under-cutting already confirmed bookings.
 */
function resolveEffectiveSlotLimits(slotDef, existingDoc = null) {
  const targetCap = slotDef.capacity;
  const existingCap = existingDoc?.capacity || 0;
  const existingBooked = existingDoc?.bookedCount || 0;
  const existingCounterBooked = existingDoc?.counterBookedCount || 0;

  const targetOnline = Math.floor(targetCap * 0.65);
  const targetCounter = targetCap - targetOnline;

  const preserveLegacyCap =
    existingCap > targetCap &&
    (existingBooked > targetOnline || existingCounterBooked > targetCounter);

  const effectiveCapacity = preserveLegacyCap ? existingCap : targetCap;
  const effectiveOnlineLimit = Math.floor(effectiveCapacity * 0.65);
  const effectiveCounterLimit = effectiveCapacity - effectiveOnlineLimit;

  return { effectiveCapacity, effectiveOnlineLimit, effectiveCounterLimit };
}

/**
 * GET /api/slots?date=YYYY-MM-DD
 * Single source of truth for slot availability.
 */
async function getSlots(req, res) {
  try {
    const { date } = req.query;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Valid date query parameter required (YYYY-MM-DD)' });
    }

    const kolkata = getKolkataTime();
    await festivalsIntegration.ensureFestivalsForYears([Number(date.slice(0, 4))]);
    const { dates: festDates, extendedDates, namesByDate, detailsByDate } = await getFestivalDetailsMap();
    const isFestival = festDates.includes(date);
    const hasExtendedHours = extendedDates.includes(date);
    const customCapacity = detailsByDate[date]?.slotCapacity || null;
    const defs = getSlotDefinitions(date, hasExtendedHours, customCapacity);

    const existingSlots = await Slot.find({ date });
    const slotMap = new Map();
    for (const s of existingSlots) {
      slotMap.set(s.slotCode || s.slotId, s);
    }

    const isPastDate = isDateFullyPast(date, hasExtendedHours, kolkata);
    const activeCodeSet = new Set();

    const slots = defs.map(slotDef => {
      activeCodeSet.add(slotDef.slotCode);
      const doc = slotMap.get(slotDef.slotCode);
      const bookedCount = doc ? doc.bookedCount : 0;
      const { effectiveCapacity, effectiveOnlineLimit } = resolveEffectiveSlotLimits(slotDef, doc);
      const lifecycle = evaluateSlotLifecycle(date, slotDef, kolkata);

      const isPast = isPastDate || lifecycle.isExpired;
      const isBookingClosed = isPastDate || lifecycle.isOnlineBookingClosed;
      const availableOnline = isBookingClosed ? 0 : Math.max(0, effectiveOnlineLimit - bookedCount);

      return {
        slotCode: slotDef.slotCode,
        slotId: slotDef.slotCode,
        label: slotDef.label,
        hour: slotDef.hour,
        capacity: effectiveCapacity,
        onlineLimit: effectiveOnlineLimit,
        bookedCount,
        availableOnline,
        isPast,
        isExpired: lifecycle.isExpired,
        isActiveVisit: lifecycle.isActiveVisit,
        isBookingClosed,
        phase: lifecycle.phase,
        civilDate: lifecycle.civilDateStr,
        isMidnightSpillover: lifecycle.isMidnightSpillover,
        isFestival: slotDef.isFestival,
        status: isBookingClosed ? (lifecycle.isActiveVisit ? 'active' : 'closed') : availableOnline <= 0 ? 'full' : 'available'
      };
    });

    // Surface any confirmed legacy bookings from before a normal<->festival transition
    const preservedLegacySlots = existingSlots
      .filter(s => !activeCodeSet.has(s.slotCode || s.slotId) && ((s.bookedCount || 0) > 0 || (s.counterBookedCount || 0) > 0))
      .map(s => ({
        slotCode: s.slotCode || s.slotId,
        label: s.label || s.slotCode,
        bookedCount: s.bookedCount || 0,
        counterBookedCount: s.counterBookedCount || 0,
        capacity: s.capacity
      }));

    return res.json({
      date,
      isFestival,
      festivalName: isFestival ? (namesByDate[date] || 'Mandir Parv / Festival') : null,
      hasExtendedHours,
      configuredCapacity: customCapacity || (hasExtendedHours ? 784 : 370),
      isPastDate,
      slots,
      preservedLegacySlots
    });
  } catch (err) {
    console.error('[getSlots] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/bookings
 * 3-step atomic reservation and family booking.
 */
async function createBooking(req, res) {
  try {
    const {
      familyName,
      leadPhone,
      accessPin,
      visitDate,
      slotCode: rawSlotCode,
      slotId: rawSlotId,
      members,
      storageTermsAccepted = false,
      idempotencyKey
    } = req.body;

    const slotCode = rawSlotCode || rawSlotId;

    // Validation checks
    if (!familyName || !familyName.trim()) {
      return res.status(400).json({ error: 'Family name zaroori hai.' });
    }
    const trimmedLeadPhone = typeof leadPhone === 'string' ? leadPhone.trim() : (leadPhone ? String(leadPhone).trim() : '');
    if (!trimmedLeadPhone || !/^\d{10}$/.test(trimmedLeadPhone)) {
      return res.status(400).json({ error: 'Kripya maanya 10-digit mobile number darj karein.' });
    }
    if (!visitDate || !slotCode) {
      return res.status(400).json({ error: 'Visit date aur slot zaroori hain.' });
    }
    const memberCheck = normalizeAndValidateBookingMembers(members);
    if (!memberCheck.valid) {
      return res.status(400).json({ error: memberCheck.error });
    }

    const headcount = memberCheck.members.length;
    const kolkata = getKolkataTime();
    const optionalUser = extractOptionalPilgrimUser(req);

    // Require explicit 4-6 digit PIN creation for guest PIN-based bookings;
    // verified OTP/account users may create bookings without setting a fallback PIN.
    const rawPin = accessPin != null ? String(accessPin).trim() : '';
    const pinValidation = validatePinFormat(rawPin, { required: !optionalUser, disallowWeak: true });
    if (!pinValidation.valid) {
      return res.status(400).json({
        error: optionalUser
          ? pinValidation.error
          : 'Please create a 4 to 6 digit Access PIN to protect your guest booking, or sign in via OTP.'
      });
    }

    await festivalsIntegration.ensureFestivalsForYears([Number(visitDate.slice(0, 4))]);
    const { extendedDates, detailsByDate } = await getFestivalDetailsMap();
    const hasExtendedHours = extendedDates.includes(visitDate);
    const customCapacity = detailsByDate[visitDate]?.slotCapacity || null;

    // Reject completely past date (while keeping yesterday's festival date open until 2 AM IST)
    if (isDateFullyPast(visitDate, hasExtendedHours, kolkata)) {
      return res.status(400).json({ error: 'Beeti hui date book nahi ho sakti.' });
    }

    const defs = getSlotDefinitions(visitDate, hasExtendedHours, customCapacity);
    const slotDef = defs.find(d => d.slotCode === slotCode || d.slotId === slotCode);

    if (!slotDef) {
      return res.status(404).json({ error: 'Chuna gaya slot valid nahi hai.' });
    }

    // Distinguish advance online booking cutoff (slot startMs) vs active visit vs expired (endMs)
    const lifecycle = evaluateSlotLifecycle(visitDate, slotDef, kolkata);
    if (lifecycle.isExpired) {
      return res.status(400).json({ error: 'Is slot ka samay samapt ho chuka hai, kripya doosra slot chunein.' });
    }
    if (lifecycle.isOnlineBookingClosed) {
      return res.status(400).json({
        error: `Online booking cutoff samapt: "${slotDef.label}" ka samay shuru ho chuka hai, kripya agla slot chunein.`
      });
    }

    // ── TASK B.1: Pre-reservation Idempotency Check ────────────────────────────
    // If request includes an idempotencyKey and a Family already exists with that key,
    // return original booking response (HTTP 200, idempotentReplay: true) without touching slot.
    if (idempotencyKey) {
      const existingFamily = await Family.findOne({ idempotencyKey: String(idempotencyKey).trim() });
      if (existingFamily) {
        const b = (existingFamily.bookings && existingFamily.bookings.find(
          bk => bk.visitDate === visitDate && (bk.slotId === slotCode || bk.slotCode === slotCode)
        )) || (existingFamily.bookings && existingFamily.bookings[0]) || {};
        const replayBookingId = b.bookingId || null;
        const replayHeadcount = existingFamily.members ? existingFamily.members.length : headcount;
        const replayQr = replayBookingId
          ? generateSignedQr({
              familyCode: existingFamily.familyCode,
              bookingId: replayBookingId,
              visitDate: b.visitDate || visitDate,
              slotId: b.slotId || slotCode,
              headcount: replayHeadcount
            })
          : null;

        return res.status(200).json({
          success: true,
          familyCode: existingFamily.familyCode,
          bookingId: replayBookingId,
          visitDate: b.visitDate || visitDate,
          slotCode: b.slotId || slotCode,
          slotLabel: slotDef.label,
          headcount: replayHeadcount,
          qrPayload: replayQr ? replayQr.qrString : undefined,
          idempotentReplay: true,
          message: 'Booking safaltapoorvak darj ho gayi.'
        });
      }
    }

    // ── STEP 1: Ensure the slot document exists without clobbering existing quotas ──
    const slotDoc = await ensureSlotDocument(visitDate, slotDef);
    const { effectiveOnlineLimit } = resolveEffectiveSlotLimits(slotDef, slotDoc);
    const onlineLimit = effectiveOnlineLimit;

    // ── STEP 2: Atomic reserve via conditional increment ───────────────────────
    // Fails with null if bookedCount + headcount would exceed onlineLimit.
    const reservedSlot = await Slot.findOneAndUpdate(
      {
        date: visitDate,
        slotCode,
        bookedCount: { $lte: onlineLimit - headcount }
      },
      {
        $inc: { bookedCount: headcount },
        $set: { updatedAt: new Date() }
      },
      { new: true }
    );

    if (!reservedSlot) {
      return res.status(409).json({
        error: `Slot full. Is slot mein ${headcount} seats uplabdh nahi hain.`
      });
    }

    // ── STEP 3: Create Family document with booking subdoc ─────────────────────
    let familyDoc;
    let bookingId;
    const hashedPin = pinValidation.clean ? await hashAccessPin(pinValidation.clean) : null;
    try {
      // Step 3a: Generate unique family code and bookingId (guarded in try-block)
      const familyCode = await getUniqueFamilyCode();
      bookingId = 'bk_' + Date.now() + '_' + Math.floor(100 + Math.random() * 900);

      // Step 3b: Persist family document with confirmed booking subdocument
      familyDoc = await Family.create({
        familyCode,
        familyName: familyName.trim(),
        leadPhone: trimmedLeadPhone,
        ownerEmail: optionalUser?.email || null,
        userId: optionalUser ? optionalUser.id : null,
        accessPin: null,
        accessPinHash: hashedPin,
        idempotencyKey: idempotencyKey ? String(idempotencyKey).trim() : undefined,
        members: memberCheck.members,
        bookings: [
          {
            bookingId,
            visitDate,
            slotId: slotCode,
            channel: 'online',
            status: 'confirmed',
            checkStatus: null,
            declaredItems: memberCheck.declaredItems,
            storageTermsAccepted: Boolean(storageTermsAccepted),
            depositStatus: 'none',
            bookedAt: new Date().toISOString(),
            cancelledAt: null
          }
        ],
        source: 'web'
      });
    } catch (createErr) {
      // Compensating release: rollback reserved headcount if post-reservation step fails
      console.error('[createBooking] Family create failed, compensating slot decrement:', createErr.message);
      await Slot.findOneAndUpdate(
        { date: visitDate, slotCode, bookedCount: { $gte: headcount } },
        { $inc: { bookedCount: -headcount } }
      );

      // TASK B.2: If error is E11000 on idempotencyKey, look up Family and return HTTP 200 with idempotentReplay: true
      const isIdempotencyKeyCollision =
        createErr.code === 11000 &&
        (createErr.keyPattern?.idempotencyKey ||
         (createErr.keyValue && createErr.keyValue.idempotencyKey) ||
         String(createErr.message).includes('idempotencyKey'));

      if (isIdempotencyKeyCollision && idempotencyKey) {
        const replayedFamily = await Family.findOne({ idempotencyKey: String(idempotencyKey).trim() });
        if (replayedFamily) {
          const b = (replayedFamily.bookings && replayedFamily.bookings.find(
            bk => bk.visitDate === visitDate && (bk.slotId === slotCode || bk.slotCode === slotCode)
          )) || (replayedFamily.bookings && replayedFamily.bookings[0]) || {};

          return res.status(200).json({
            success: true,
            familyCode: replayedFamily.familyCode,
            bookingId: b.bookingId || null,
            visitDate: b.visitDate || visitDate,
            slotCode: b.slotId || slotCode,
            slotLabel: slotDef.label,
            headcount: replayedFamily.members ? replayedFamily.members.length : headcount,
            idempotentReplay: true,
            message: 'Booking safaltapoorvak darj ho gayi.'
          });
        }
        // If lookup returns nothing, return HTTP 409
        return res.status(409).json({ error: 'Concurrent booking conflict' });
      }

      // TASK B.3: All other post-reservation errors keep current behavior (rethrow)
      throw createErr;
    }

    const signedQr = generateSignedQr({
      familyCode: familyDoc.familyCode,
      bookingId,
      visitDate,
      slotId: slotCode,
      headcount
    });

    return res.status(201).json({
      success: true,
      familyCode: familyDoc.familyCode,
      bookingId,
      visitDate,
      slotCode,
      slotLabel: slotDef.label,
      headcount,
      declaredItems: memberCheck.declaredItems,
      seatsRemaining: Math.max(0, onlineLimit - reservedSlot.bookedCount),
      qrPayload: signedQr.qrString,
      message: 'Booking safaltapoorvak darj ho gayi.'
    });
  } catch (err) {
    console.error('[createBooking] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/bookings/cancel
 * Two-phase atomic cancellation:
 *   1) Conditional update on status: "confirmed" ensures cancellation happens only once.
 *   2) Slot bookedCount decremented by headcount where bookedCount >= headcount.
 */
async function cancelBooking(req, res) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized: Sign-in required to cancel a booking.' });
    }

    const { familyCode: rawCode, bookingId } = req.body;

    if (!rawCode || !bookingId) {
      return res.status(400).json({ error: 'Family code aur Booking ID dono zaroori hain.' });
    }

    const familyCode = rawCode.toUpperCase().trim();
    const actorRole = req.user.role === 'visitor' ? 'pilgrim' : req.user.role;

    if (!['admin', 'staff', 'pilgrim'].includes(actorRole)) {
      return res.status(403).json({ error: 'Forbidden: Insufficient privileges to cancel booking.' });
    }

    if (actorRole === 'pilgrim') {
      const userFamilyCode = (req.user.familyCode || '').toUpperCase().trim();
      const isBookingScoped = req.user.scope === 'booking_access';
      const targetFamily = await Family.findOne({ familyCode });
      if (!userFamilyCode || userFamilyCode !== familyCode) {
        if (isBookingScoped) {
          return res.status(403).json({
            error: 'Access denied: You can only cancel bookings belonging to your verified pass.'
          });
        }
        const actorPhone = (req.user.phone || req.user.leadPhone || '').trim();
        const actorEmail = (req.user.email || '').trim().toLowerCase();
        const actorId = req.user.id || req.user.userId || null;
        const notOwnedByOtherUser = !targetFamily?.userId || (actorId && String(targetFamily.userId) === String(actorId));
        const userIdMatches = Boolean(actorId && targetFamily?.userId && String(targetFamily.userId) === String(actorId));
        const phoneMatches = Boolean(actorPhone && targetFamily?.leadPhone && targetFamily.leadPhone === actorPhone && notOwnedByOtherUser);
        const emailMatches = Boolean(actorEmail && targetFamily?.ownerEmail && targetFamily.ownerEmail === actorEmail && notOwnedByOtherUser);
        if (!targetFamily || (!userIdMatches && !phoneMatches && !emailMatches)) {
          return res.status(403).json({
            error: 'Access denied: You can only cancel bookings belonging to your verified account or pass.'
          });
        }
      }

      if (targetFamily && requiresAdditionalOwnershipProof(targetFamily)) {
        const actorId = req.user.id || req.user.userId || null;
        const allowed = isBookingScoped
          ? Boolean(req.user.verifiedRecovery)
          : await isVerifiedAccountOwner(actorId, targetFamily);
        if (!allowed) {
          return res.status(403).json({
            requiresAdditionalVerification: true,
            code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
            error: 'Additional ownership verification is required before cancelling this legacy booking.'
          });
        }
      }
    }

    // ── STEP 1: Atomically flip confirmed -> cancelled using elemMatch on status ──
    const updatedFamily = await Family.findOneAndUpdate(
      {
        familyCode,
        bookings: {
          $elemMatch: {
            bookingId,
            status: 'confirmed',
            checkStatus: { $ne: 'checked_in' }
          }
        }
      },
      {
        $set: {
          'bookings.$.status': 'cancelled',
          'bookings.$.cancelledAt': new Date().toISOString()
        }
      },
      { new: true }
    );

    if (!updatedFamily) {
      const existingFam = await Family.findOne(
        { familyCode, 'bookings.bookingId': bookingId },
        { 'bookings.$': 1 }
      ).lean();
      const existingBk = existingFam?.bookings?.[0];
      if (existingBk && existingBk.checkStatus === 'checked_in') {
        return res.status(400).json({
          error: 'This booking pass is already used (checked in at gate) and cannot be cancelled.'
        });
      }
      return res.status(400).json({
        error: 'Booking nahi mili ya pehle se hi cancelled hai. Seats dobara release nahi hogi.'
      });
    }

    const cancelledBooking = updatedFamily.bookings.find(b => b.bookingId === bookingId);
    const headcount = (updatedFamily.members || []).length;
    const date = cancelledBooking.visitDate;
    const slotCode = cancelledBooking.slotId;

    // ── STEP 2: Atomically release the seats ───────────────────────────────────
    // Counter bookings release counter quota; online bookings release online quota.
    const isCounter = cancelledBooking.channel === 'counter';
    const quotaField = isCounter ? 'counterBookedCount' : 'bookedCount';
    await Slot.findOneAndUpdate(
      {
        date,
        slotCode,
        [quotaField]: { $gte: headcount }
      },
      {
        $inc: { [quotaField]: -headcount },
        $set: { updatedAt: new Date() }
      }
    );

    // AuditLog entry for staff/admin cancellation per Phase 8 specification
    if (req.user?.role === 'staff' || req.user?.role === 'admin') {
      await AuditLog.create({
        actorId: req.user.id || req.user.userId || 'staff',
        actorEmail: req.user.email || req.user.username || 'staff@yatrasahayak.in',
        actorRole: req.user.role,
        action: 'BOOKING_CANCEL_STAFF',
        targetType: 'FamilyBooking',
        targetId: bookingId,
        details: {
          familyCode,
          bookingId,
          visitDate: date,
          slotCode,
          releasedSeats: headcount
        },
        timestamp: new Date()
      }).catch(err => console.warn('[AuditLog] Staff cancel log failed:', err.message));
    }

    return res.json({
      success: true,
      message: 'Booking safaltapoorvak cancel ho gayi aur seats release kar di gayi hain.',
      familyCode,
      bookingId,
      releasedSeats: headcount
    });
  } catch (err) {
    console.error('[cancelBooking] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/bookings/my?phone=...
 * Returns ALL families and bookings for a phone number (fixes bug g).
 */
async function getMyBookings(req, res) {
  try {
    const phone = req.query.phone || req.params.phone || req.user?.phone || req.user?.leadPhone;
    if (!phone) {
      return res.status(400).json({ error: 'Phone number parameter zaroori hai.' });
    }

    const cleanPhone = String(phone).trim();
    const actorRole = req.user?.role;
    const isPrivileged = ['staff', 'admin'].includes(actorRole);
    const isBookingScoped = req.user?.scope === 'booking_access';
    const actorId = req.user?.id || req.user?.userId || null;

    let queryFilter = { leadPhone: cleanPhone };
    if (!isPrivileged) {
      if (isBookingScoped) {
        const scopedPhone = (req.user?.leadPhone || '').trim();
        const scopedCode = (req.user?.familyCode || '').toUpperCase().trim();
        const authorizedCodes = Array.isArray(req.user?.authorizedCodes)
          ? req.user.authorizedCodes.map(c => String(c).toUpperCase().trim()).filter(Boolean)
          : (scopedCode ? [scopedCode] : []);

        if ((scopedPhone && scopedPhone !== cleanPhone) || authorizedCodes.length === 0) {
          return res.status(403).json({ error: 'Access denied: Verification does not cover this phone number.' });
        }
        queryFilter = { leadPhone: cleanPhone, familyCode: { $in: authorizedCodes } };
      } else {
        const actorUser = actorId ? await User.findById(actorId).lean() : null;
        const verifiedPhone = actorUser?.isPhoneVerified && actorUser?.phone ? actorUser.phone.trim() : null;
        if (!verifiedPhone || verifiedPhone !== cleanPhone) {
          queryFilter = { leadPhone: cleanPhone, userId: actorId };
        }
      }
    }

    // Non-unique leadPhone query returns authorized families for that phone
    const families = await Family.find(queryFilter).sort({ createdAt: -1 });
    const accessible = [];
    for (const f of families) {
      if (isPrivileged) {
        accessible.push(f);
        continue;
      }
      if (!isBookingScoped && f.userId && (!actorId || String(f.userId) !== String(actorId))) {
        continue;
      }
      if (requiresAdditionalOwnershipProof(f)) {
        const allowed = isBookingScoped
          ? Boolean(req.user?.verifiedRecovery)
          : await isVerifiedAccountOwner(actorId, f);
        if (!allowed) continue;
      }
      accessible.push(f);
    }

    return res.json({
      phone: cleanPhone,
      familyCount: accessible.length,
      families: accessible.map(f => ({
        familyCode: f.familyCode,
        familyName: f.familyName,
        membersCount: (f.members || []).length,
        members: f.members,
        bookings: f.bookings
      }))
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

function enrichFamilyBookingsPayload(family, todayStr) {
  const headcount = (family.members || []).length || 1;
  const bookings = (family.bookings || []).map(bk => {
    const raw = typeof bk.toObject === 'function' ? bk.toObject() : bk;
    const slotDef = raw.visitDate && raw.slotId ? resolveSlotDefById(raw.visitDate, raw.slotId) : null;
    const isCancelled = raw.status === 'cancelled';
    const isCheckedIn = raw.checkStatus === 'checked_in';
    const isCheckedOut = raw.checkStatus === 'checked_out';
    const isCompleted = !isCancelled && (isCheckedOut || (raw.visitDate && raw.visitDate < todayStr));
    const category = isCancelled ? 'cancelled' : isCompleted ? 'completed' : 'upcoming';
    const canViewQr = !isCancelled;
    const canCancel = !isCancelled && !isCheckedIn && !isCheckedOut && (!raw.visitDate || raw.visitDate >= todayStr);

    const qr = canViewQr
      ? generateSignedQr({
          familyCode: family.familyCode,
          bookingId: raw.bookingId,
          visitDate: raw.visitDate,
          slotId: raw.slotId,
          headcount
        })
      : null;

    return {
      ...raw,
      familyCode: family.familyCode,
      familyName: family.familyName,
      leadPhone: family.leadPhone,
      membersCount: headcount,
      slotLabel: slotDef?.label || raw.slotId,
      declaredItems: summarizeFamilyDeclaredItems(family, raw),
      depositStatus: raw.depositStatus || 'none',
      category,
      canViewQr,
      canCancel,
      qrPayload: qr ? qr.qrString : null
    };
  });

  return {
    familyCode: family.familyCode,
    familyName: family.familyName,
    leadPhone: family.leadPhone,
    membersCount: headcount,
    members: family.members || [],
    isLinkedToAccount: Boolean(family.userId),
    bookings
  };
}

/**
 * GET /api/bookings/account
 * Authenticated pilgrim bookings endpoint across all owned/linked families.
 * Relies solely on verified server session credentials (never client-supplied phone/userId).
 */
async function getAccountBookings(req, res) {
  try {
    const actorId = req.user?.id || req.user?.userId;
    if (!actorId) {
      return res.status(401).json({ error: 'Sign-in required to load account bookings.' });
    }

    const user = await User.findById(actorId).lean();
    if (!user) {
      return res.status(401).json({ error: 'Authenticated account not found.' });
    }

    const ownershipClauses = [{ userId: user._id }];
    if (user.familyCode) {
      ownershipClauses.push({
        familyCode: user.familyCode.toUpperCase().trim(),
        $or: [{ userId: null }, { userId: { $exists: false } }, { userId: user._id }]
      });
    }
    if (user.isPhoneVerified && user.phone && /^\d{10}$/.test(user.phone)) {
      ownershipClauses.push({
        leadPhone: user.phone.trim(),
        $or: [{ userId: null }, { userId: { $exists: false } }, { userId: user._id }]
      });
    }
    if (user.isEmailVerified && user.email) {
      ownershipClauses.push({
        ownerEmail: user.email.toLowerCase().trim(),
        $or: [{ userId: null }, { userId: { $exists: false } }, { userId: user._id }]
      });
    }

    const rawFamilies = await Family.find({ $or: ownershipClauses }).sort({ createdAt: -1 }).lean();
    const seenCodes = new Set();
    const families = [];
    const { todayStr } = getKolkataTime();

    const upcoming = [];
    const completed = [];
    const cancelled = [];

    for (const fam of rawFamilies) {
      if (!fam?.familyCode || seenCodes.has(fam.familyCode)) continue;
      if (requiresAdditionalOwnershipProof(fam) && !(await isVerifiedAccountOwner(user._id, fam))) {
        continue;
      }
      seenCodes.add(fam.familyCode);
      const enriched = enrichFamilyBookingsPayload(fam, todayStr);
      families.push(enriched);

      for (const bk of enriched.bookings) {
        if (bk.category === 'upcoming') upcoming.push(bk);
        else if (bk.category === 'completed') completed.push(bk);
        else cancelled.push(bk);
      }
    }

    upcoming.sort((a, b) => String(a.visitDate || '').localeCompare(String(b.visitDate || '')));
    completed.sort((a, b) => String(b.visitDate || '').localeCompare(String(a.visitDate || '')));
    cancelled.sort((a, b) => String(b.bookedAt || b.visitDate || '').localeCompare(String(a.bookedAt || a.visitDate || '')));

    return res.json({
      success: true,
      familyCount: families.length,
      totalBookings: upcoming.length + completed.length + cancelled.length,
      families,
      upcoming,
      completed,
      cancelled
    });
  } catch (err) {
    console.error('[getAccountBookings Error]', err.message);
    return res.status(500).json({ error: 'Unable to load your bookings right now.' });
  }
}

/**
 * POST /api/bookings/link-legacy
 * Links a verified unlinked legacy booking Family to the currently authenticated user account.
 * Requires explicit proof via scoped `X-Booking-Token` / `bookingAccessToken` OR verified Access PIN.
 */
async function linkLegacyBookingToAccount(req, res) {
  try {
    const actorId = req.user?.id || req.user?.userId;
    if (!actorId) {
      return res.status(401).json({ error: 'Please sign in before linking an existing booking.' });
    }

    const rawCode = (req.body?.familyCode || '').toUpperCase().trim();
    const bookingToken =
      (req.headers['x-booking-token'] && String(req.headers['x-booking-token']).trim()) ||
      (req.body?.bookingAccessToken && String(req.body.bookingAccessToken).trim()) ||
      null;
    const rawPin = req.body?.accessPin != null ? String(req.body.accessPin).trim() : '';
    const { phoneVerification, recoveryProof, newAccessPin } = req.body || {};

    let verifiedCode = rawCode;
    let verifiedByToken = false;
    let tokenVerifiedRecovery = false;

    if (bookingToken) {
      const secret = env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
      let decoded = null;
      try {
        decoded = jwt.verify(bookingToken, secret);
      } catch {
        try {
          decoded = jwt.verify(bookingToken, process.env.JWT_SECRET || secret);
        } catch {
          return res.status(401).json({ error: 'Verification token expired. Please verify your booking PIN again.' });
        }
      }
      if (!decoded || decoded.scope !== 'booking_access' || !decoded.familyCode) {
        return res.status(401).json({ error: 'Invalid booking verification token.' });
      }
      if (verifiedCode && verifiedCode !== decoded.familyCode.toUpperCase()) {
        return res.status(403).json({ error: 'Verification token does not match the selected booking.' });
      }
      verifiedCode = decoded.familyCode.toUpperCase();
      verifiedByToken = true;
      tokenVerifiedRecovery = Boolean(decoded.verifiedRecovery);
    }

    if (!verifiedCode) {
      return res.status(400).json({ error: 'Family code and verified PIN or token are required.' });
    }

    const family = await Family.findOne({ familyCode: verifiedCode });
    if (!family) {
      return res.status(404).json({ error: 'No matching booking could be verified with those details.' });
    }

    if (verifiedByToken) {
      if (requiresAdditionalOwnershipProof(family) && !tokenVerifiedRecovery) {
        return res.status(403).json({
          requiresAdditionalVerification: true,
          code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
          error: 'Additional ownership verification is required before linking this legacy booking.'
        });
      }
    } else {
      const pinCheck = validatePinFormat(rawPin, { required: true });
      if (!pinCheck.valid) {
        return res.status(400).json({ error: pinCheck.error });
      }
      const lockKey = buildPinLockKey(req, `link:${verifiedCode}`);
      const lockState = await checkPinAttemptLock(lockKey);
      if (lockState.blocked) {
        return res.status(429).json({
          error: `Too many incorrect PIN attempts. Please wait ${Math.ceil(lockState.retryAfterSeconds / 60)} minute(s).`
        });
      }
      const pinValid = await verifyFamilyPin(family, pinCheck.clean);
      if (!pinValid) {
        const outcome = await recordFailedPinAttempt(lockKey);
        if (outcome.locked) {
          return res.status(429).json({ error: 'Too many incorrect PIN attempts. Verification paused for 15 minutes.' });
        }
        return res.status(403).json({ error: 'Verification failed. Please check the Access PIN for this booking.' });
      }
      if (requiresAdditionalOwnershipProof(family)) {
        const proofResult = await verifyLegacyOwnershipProof({
          req,
          family,
          phoneVerification,
          recoveryProof,
          verifyPhoneEmailCredentialFn: verifyPhoneEmailCredential
        });
        if (!proofResult.verified) {
          const outcome = await recordFailedPinAttempt(lockKey);
          if (outcome.locked) {
            return res.status(429).json({ error: 'Too many verification attempts. Verification paused for 15 minutes.' });
          }
          return res.status(403).json({
            requiresAdditionalVerification: true,
            code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
            error: 'This booking uses an older default PIN and requires additional ownership proof before linking.'
          });
        }
      }
      await clearPinAttemptLock(lockKey);
    }

    if (newAccessPin != null && String(newAccessPin).trim() !== '') {
      const newPinValidation = validatePinFormat(newAccessPin, { required: true, disallowWeak: true });
      if (!newPinValidation.valid) {
        return res.status(400).json({ error: newPinValidation.error });
      }
      family.accessPinHash = await hashAccessPin(newPinValidation.clean);
      family.accessPin = null;
    }

    if (family.userId && String(family.userId) !== String(actorId)) {
      return res.status(409).json({
        error: 'This booking belongs to a different verified account and cannot be transferred automatically.'
      });
    }

    // Do not implicitly merge phone ownership if that leadPhone already belongs to a different user account
    if (family.leadPhone && /^\d{10}$/.test(family.leadPhone)) {
      const otherPhoneOwner = await User.findOne({
        phone: family.leadPhone,
        _id: { $ne: actorId }
      }).lean();
      if (otherPhoneOwner) {
        return res.status(409).json({
          error: 'This booking mobile number is linked to another account. Automatic account merging is disabled.'
        });
      }
    }

    family.userId = actorId;
    await family.save();

    return res.json({
      success: true,
      familyCode: family.familyCode,
      message: 'Verified booking linked to your account successfully.'
    });
  } catch (err) {
    console.error('[linkLegacyBookingToAccount Error]', err.message);
    return res.status(500).json({ error: 'Unable to link booking right now.' });
  }
}

/**
 * GET /api/bookings/family/:code
 * Returns family details by unique familyCode.
 */
async function getFamilyBookings(req, res) {
  try {
    const { code } = req.params;
    if (!code) {
      return res.status(400).json({ error: 'Family code zaroori hai.' });
    }

    const family = await Family.findOne({ familyCode: code.toUpperCase().trim() });
    if (!family) {
      return res.status(404).json({ error: 'Booking nahi mili.' });
    }

    const actorRole = req.user?.role;
    if (!['staff', 'admin'].includes(actorRole) && requiresAdditionalOwnershipProof(family)) {
      const isScoped = req.user?.scope === 'booking_access';
      const actorId = req.user?.id || req.user?.userId || null;
      const authorized = isScoped
        ? Boolean(req.user?.verifiedRecovery)
        : await isVerifiedAccountOwner(actorId, family);
      if (!authorized) {
        return res.status(403).json({
          requiresAdditionalVerification: true,
          code: 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION',
          error: 'Additional ownership verification is required to view this booking.'
        });
      }
    }

    const { todayStr } = getKolkataTime();
    const enriched = enrichFamilyBookingsPayload(family, todayStr);

    return res.json({
      ...enriched,
      canLinkToAccount: !family.userId
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getSlots,
  createBooking,
  cancelBooking,
  getAccountBookings,
  linkLegacyBookingToAccount,
  getMyBookings,
  getFamilyBookings,
  ensureSlotDocument,
  resolveEffectiveSlotLimits
};
