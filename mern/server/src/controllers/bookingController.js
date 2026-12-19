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

const Slot = require('../models/Slot');
const Family = require('../models/Family');
const AuditLog = require('../models/AuditLog');
const {
  getSlotDefinitions,
  getFestivalDates,
  isSlotPast,
  getKolkataTime
} = require('../services/slotsEngine');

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
  return await Slot.findOne({ date: dateStr, slotCode });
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
    const festDates = await getFestivalDates();
    const isFestival = festDates.includes(date);
    const defs = getSlotDefinitions(date, isFestival);

    const existingSlots = await Slot.find({ date });
    const slotMap = new Map();
    for (const s of existingSlots) {
      slotMap.set(s.slotCode || s.slotId, s);
    }

    const isPastDate = date < kolkata.todayStr;

    const slots = defs.map(slotDef => {
      const doc = slotMap.get(slotDef.slotCode);
      const bookedCount = doc ? doc.bookedCount : 0;
      const onlineLimit = slotDef.onlineLimit;
      const isPast = isPastDate || isSlotPast(date, slotDef, kolkata);
      const availableOnline = isPast ? 0 : Math.max(0, onlineLimit - bookedCount);

      return {
        slotCode: slotDef.slotCode,
        slotId: slotDef.slotCode,
        label: slotDef.label,
        hour: slotDef.hour,
        capacity: slotDef.capacity,
        onlineLimit,
        bookedCount,
        availableOnline,
        isPast,
        isFestival: slotDef.isFestival,
        status: isPast ? 'closed' : availableOnline <= 0 ? 'full' : 'available'
      };
    });

    return res.json({
      date,
      isFestival,
      isPastDate,
      slots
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
    if (!Array.isArray(members) || members.length === 0) {
      return res.status(400).json({ error: 'Kam se kam 1 member zaroori hai.' });
    }
    if (members.length > 15) {
      return res.status(400).json({ error: 'Ek family me maximum 15 members allowed hain.' });
    }
    if (members.some(m => !m.name || !m.name.trim())) {
      return res.status(400).json({ error: 'Sabhi members ke naam zaroori hain.' });
    }

    const headcount = members.length;
    const kolkata = getKolkataTime();

    // Reject past date
    if (visitDate < kolkata.todayStr) {
      return res.status(400).json({ error: 'Beeti hui date book nahi ho sakti.' });
    }

    // Determine slot configuration
    const festDates = await getFestivalDates();
    const isFestival = festDates.includes(visitDate);
    const defs = getSlotDefinitions(visitDate, isFestival);
    const slotDef = defs.find(d => d.slotCode === slotCode || d.slotId === slotCode);

    if (!slotDef) {
      return res.status(404).json({ error: 'Chuna gaya slot valid nahi hai.' });
    }

    // Reject past slot start time in Asia/Kolkata
    if (isSlotPast(visitDate, slotDef, kolkata)) {
      return res.status(400).json({ error: 'Is slot ka samay nikal chuka hai, kripya doosra slot chunein.' });
    }

    const onlineLimit = slotDef.onlineLimit;

    // ── TASK B.1: Pre-reservation Idempotency Check ────────────────────────────
    // If request includes an idempotencyKey and a Family already exists with that key,
    // return original booking response (HTTP 200, idempotentReplay: true) without touching slot.
    if (idempotencyKey) {
      const existingFamily = await Family.findOne({ idempotencyKey: String(idempotencyKey).trim() });
      if (existingFamily) {
        const b = (existingFamily.bookings && existingFamily.bookings.find(
          bk => bk.visitDate === visitDate && (bk.slotId === slotCode || bk.slotCode === slotCode)
        )) || (existingFamily.bookings && existingFamily.bookings[0]) || {};

        return res.status(200).json({
          success: true,
          familyCode: existingFamily.familyCode,
          bookingId: b.bookingId || null,
          visitDate: b.visitDate || visitDate,
          slotCode: b.slotId || slotCode,
          slotLabel: slotDef.label,
          headcount: existingFamily.members ? existingFamily.members.length : headcount,
          idempotentReplay: true,
          message: 'Booking safaltapoorvak darj ho gayi.'
        });
      }
    }

    // ── STEP 1: Ensure the slot document exists with zero initial bookedCount ──
    await ensureSlotDocument(visitDate, slotDef);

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
    try {
      // Step 3a: Generate unique family code and bookingId (guarded in try-block)
      const familyCode = await getUniqueFamilyCode();
      bookingId = 'bk_' + Date.now() + '_' + Math.floor(100 + Math.random() * 900);
      const pin = (accessPin || '1234').trim();

      // Step 3b: Persist family document with confirmed booking subdocument
      familyDoc = await Family.create({
        familyCode,
        familyName: familyName.trim(),
        leadPhone: trimmedLeadPhone,
        accessPin: pin,
        idempotencyKey: idempotencyKey ? String(idempotencyKey).trim() : undefined,
        members: members.map(m => ({
          name: m.name.trim(),
          hasPhone: !!m.hasPhone
        })),
        bookings: [
          {
            bookingId,
            visitDate,
            slotId: slotCode,
            channel: 'online',
            status: 'confirmed',
            checkStatus: null,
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

    return res.status(201).json({
      success: true,
      familyCode: familyDoc.familyCode,
      bookingId,
      visitDate,
      slotCode,
      slotLabel: slotDef.label,
      headcount,
      seatsRemaining: Math.max(0, onlineLimit - reservedSlot.bookedCount),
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
      if (!userFamilyCode || userFamilyCode !== familyCode) {
        const actorPhone = (req.user.phone || req.user.leadPhone || '').trim();
        const actorId = req.user.id || req.user.userId || null;
        const targetFamily = actorId ? await Family.findOne({ familyCode }) : null;
        const phoneMatches = Boolean(actorPhone && targetFamily?.leadPhone && targetFamily.leadPhone === actorPhone);
        const userIdMatches = Boolean(actorId && targetFamily?.userId && String(targetFamily.userId) === String(actorId));
        if (!targetFamily || (!phoneMatches && !userIdMatches)) {
          return res.status(403).json({
            error: 'Forbidden: Aap sirf apne parivar ki booking hi cancel kar sakte hain.'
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
            status: 'confirmed'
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
      // Either family not found, or bookingId not found, or already cancelled!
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
    const phone = req.query.phone || req.params.phone || req.user?.phone;
    if (!phone) {
      return res.status(400).json({ error: 'Phone number parameter zaroori hai.' });
    }

    const cleanPhone = phone.trim();
    // Non-unique leadPhone query returns ALL families for that phone
    const families = await Family.find({ leadPhone: cleanPhone }).sort({ createdAt: -1 });

    return res.json({
      phone: cleanPhone,
      familyCount: families.length,
      families: families.map(f => ({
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
      return res.status(404).json({ error: 'Family nahi mili.' });
    }

    return res.json({
      familyCode: family.familyCode,
      familyName: family.familyName,
      leadPhone: family.leadPhone,
      members: family.members,
      bookings: family.bookings
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getSlots,
  createBooking,
  cancelBooking,
  getMyBookings,
  getFamilyBookings,
  ensureSlotDocument
};
