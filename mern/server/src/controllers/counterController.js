const Slot = require('../models/Slot');
const Family = require('../models/Family');
const festivalsIntegration = require('../integrations/festivals');
const {
  getSlotDefinitions,
  getFestivalDetailsMap,
  evaluateSlotLifecycle,
  isDateFullyPast,
  getKolkataTime
} = require('../services/slotsEngine');
const { ensureSlotDocument, resolveEffectiveSlotLimits } = require('./bookingController');
const { hashAccessPin, validatePinFormat } = require('../services/pinSecurityService');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRandomCode() {
  let res = 'C'; // Prefix 'C' for Counter bookings to easily identify
  for (let i = 0; i < 5; i++) {
    res += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
  }
  return res;
}

async function bookAtCounter(req, res) {
  try {
    const { familyName, leadPhone, visitDate, slotId, memberCount, memberNames, idempotencyKey } = req.body;
    const cleanIdempotencyKey = String(idempotencyKey || req.headers['x-idempotency-key'] || '').trim() || null;

    if (!familyName || !visitDate || !slotId) {
      return res.status(400).json({ error: 'Family name, date aur slot zaroori hain.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) {
      return res.status(400).json({ error: 'Valid visitDate (YYYY-MM-DD) zaroori hai.' });
    }

    const n = parseInt(memberCount, 10) || (Array.isArray(memberNames) ? memberNames.length : 1);
    if (n < 1 || n > 15) {
      return res.status(400).json({ error: 'Group size 1 se 15 ke beech hona chahiye.' });
    }

    if (cleanIdempotencyKey) {
      const existingFamily = await Family.findOne({ idempotencyKey: cleanIdempotencyKey }).lean();
      if (existingFamily && existingFamily.bookings?.[0]) {
        const existingBk = existingFamily.bookings[0];
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          familyCode: existingFamily.familyCode,
          bookingId: existingBk.bookingId,
          visitDate: existingBk.visitDate,
          slotId: existingBk.slotId,
          headcount: (existingFamily.members || []).length || n,
          channel: 'counter'
        });
      }
    }

    const kolkata = getKolkataTime();
    await festivalsIntegration.ensureFestivalsForYears([Number(visitDate.slice(0, 4))]);
    const { extendedDates, detailsByDate } = await getFestivalDetailsMap();
    const hasExtendedHours = extendedDates.includes(visitDate);
    const customCapacity = detailsByDate[visitDate]?.slotCapacity || null;

    if (isDateFullyPast(visitDate, hasExtendedHours, kolkata)) {
      return res.status(400).json({ error: 'Beeti hui date ke liye counter pass jaari nahi kiya ja sakta.' });
    }

    const defs = getSlotDefinitions(visitDate, hasExtendedHours, customCapacity);
    const slotDef = defs.find(d => d.slotId === slotId);

    if (!slotDef) {
      return res.status(404).json({ error: 'Invalid slot ID.' });
    }

    // Counter passes remain open through active visit duration until endMs
    const lifecycle = evaluateSlotLifecycle(visitDate, slotDef, kolkata);
    if (lifecycle.isExpired) {
      return res.status(400).json({ error: `Slot "${slotDef.label}" samapt ho chuka hai.` });
    }

    const slotDoc = await ensureSlotDocument(visitDate, slotDef);
    const slotKey = slotDoc.slotKey;
    const { effectiveCounterLimit } = resolveEffectiveSlotLimits(slotDef, slotDoc);

    // Concurrency-safe atomic reservation against COUNTER quota
    const updatedSlot = await Slot.findOneAndUpdate(
      {
        slotKey,
        counterBookedCount: { $lte: effectiveCounterLimit - n }
      },
      {
        $inc: { counterBookedCount: n },
        $set: { updatedAt: new Date() }
      },
      { new: true }
    );

    if (!updatedSlot) {
      const current = await Slot.findOne({ slotKey });
      const currentCounter = current ? current.counterBookedCount : effectiveCounterLimit;
      const counterLeft = Math.max(0, effectiveCounterLimit - currentCounter);
      return res.status(409).json({
        error: `Counter quota mein ${n} seats uplabdh nahi hain (sirf ${counterLeft} counter seats bachi hain).`
      });
    }

    const familyCode = generateRandomCode();
    const bookingId = 'cnt_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

    const members = (memberNames && memberNames.length)
      ? memberNames.map(name => ({ name: String(name).trim(), hasPhone: false }))
      : Array.from({ length: n }, (_, i) => ({ name: `${familyName} Sadasya ${i + 1}`, hasPhone: false }));

    const rawCounterPin = req.body.accessPin != null ? String(req.body.accessPin).trim() : '';
    let counterPinHash = null;
    if (rawCounterPin) {
      const checkPin = validatePinFormat(rawCounterPin, { disallowWeak: true });
      if (!checkPin.valid) {
        return res.status(400).json({ error: checkPin.error });
      }
      counterPinHash = await hashAccessPin(checkPin.clean);
    }

    try {
      await Family.create({
        familyCode,
        familyName: familyName.trim(),
        leadPhone: (leadPhone || 'Counter-WalkIn').trim(),
        accessPin: null,
        accessPinHash: counterPinHash,
        ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
        members,
        bookings: [{
          bookingId,
          visitDate,
          slotId,
          channel: 'counter',
          status: 'confirmed',
          checkStatus: null,
          bookedAt: new Date().toISOString()
        }],
        source: 'counter'
      });
    } catch (createErr) {
      const isIdemDup = createErr?.code === 11000 && String(createErr.message).includes('idempotencyKey') && cleanIdempotencyKey;
      if (isIdemDup) {
        await Slot.updateOne({ slotKey, counterBookedCount: { $gte: n } }, { $inc: { counterBookedCount: -n } }).catch(() => {});
        const replay = await Family.findOne({ idempotencyKey: cleanIdempotencyKey }).lean();
        if (replay && replay.bookings?.[0]) {
          return res.status(200).json({
            success: true,
            idempotentReplay: true,
            familyCode: replay.familyCode,
            bookingId: replay.bookings[0].bookingId,
            visitDate: replay.bookings[0].visitDate,
            slotId: replay.bookings[0].slotId,
            headcount: (replay.members || []).length || n,
            channel: 'counter'
          });
        }
      }
      throw createErr;
    }

    return res.status(201).json({
      success: true,
      familyCode,
      bookingId,
      visitDate,
      slotId,
      headcount: n,
      channel: 'counter',
      counterSeatsRemaining: Math.max(0, effectiveCounterLimit - updatedSlot.counterBookedCount)
    });

  } catch (err) {
    console.error('[bookAtCounter] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  bookAtCounter
};
