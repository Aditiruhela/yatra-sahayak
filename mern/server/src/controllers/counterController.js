const Slot = require('../models/Slot');
const Family = require('../models/Family');
const { getSlotDefinitions, getFestivalDates, getKolkataTime } = require('../services/slotsEngine');
const { ensureSlotDocument } = require('./bookingController');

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
    const { familyName, leadPhone, visitDate, slotId, memberCount, memberNames } = req.body;

    if (!familyName || !visitDate || !slotId) {
      return res.status(400).json({ error: 'Family name, date aur slot zaroori hain.' });
    }

    const n = parseInt(memberCount, 10) || (Array.isArray(memberNames) ? memberNames.length : 1);
    if (n < 1 || n > 15) {
      return res.status(400).json({ error: 'Group size 1 se 15 ke beech hona chahiye.' });
    }

    const festDates = await getFestivalDates();
    const isFestival = festDates.includes(visitDate);
    const defs = getSlotDefinitions(visitDate, isFestival);
    const slotDef = defs.find(d => d.slotId === slotId);

    if (!slotDef) {
      return res.status(404).json({ error: 'Invalid slot ID.' });
    }

    const slotDoc = await ensureSlotDocument(visitDate, slotDef);
    const slotKey = slotDoc.slotKey;

    // Concurrency-safe atomic reservation against COUNTER quota
    const updatedSlot = await Slot.findOneAndUpdate(
      {
        slotKey,
        counterBookedCount: { $lte: slotDef.counterCapacity - n }
      },
      {
        $inc: { counterBookedCount: n }
      },
      { new: true }
    );

    if (!updatedSlot) {
      const current = await Slot.findOne({ slotKey });
      const currentCounter = current ? current.counterBookedCount : slotDef.counterCapacity;
      const counterLeft = Math.max(0, slotDef.counterCapacity - currentCounter);
      return res.status(409).json({
        error: `Counter quota mein ${n} seats uplabdh nahi hain (sirf ${counterLeft} counter seats bachi hain).`
      });
    }

    const familyCode = generateRandomCode();
    const bookingId = 'cnt_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

    const members = (memberNames && memberNames.length)
      ? memberNames.map(name => ({ name: String(name).trim(), hasPhone: false }))
      : Array.from({ length: n }, (_, i) => ({ name: `${familyName} Sadasya ${i + 1}`, hasPhone: false }));

    const newFamily = await Family.create({
      familyCode,
      familyName: familyName.trim(),
      leadPhone: (leadPhone || 'Counter-WalkIn').trim(),
      accessPin: '0000',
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

    return res.status(201).json({
      success: true,
      familyCode,
      bookingId,
      visitDate,
      slotId,
      headcount: n,
      channel: 'counter',
      counterSeatsRemaining: Math.max(0, slotDef.counterCapacity - updatedSlot.counterBookedCount)
    });

  } catch (err) {
    console.error('[bookAtCounter] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  bookAtCounter
};

