/**
 * fairnessService.js — Audits temple slot capacity allocation.
 *
 * Rule: Online booking capacity is strictly 65% of slot capacity:
 * onlineLimit = Math.floor(capacity * 0.65).
 * Remaining 35% is reserved for walk-in counter pilgrims.
 * Flags any slot where bookedCount > onlineLimit.
 */

const Slot = require('../models/Slot');

async function getFairnessReport() {
  const slots = await Slot.find({});

  let totalCapacity = 0;
  let totalOnline = 0;
  let totalBooked = 0;
  let totalCounterBooked = 0;
  const violations = [];

  for (const s of slots) {
    const cap = s.capacity || 0;
    const onlineLimit = Math.floor(cap * 0.65);
    const booked = s.bookedCount || 0;
    const counterBooked = s.counterBookedCount || 0;

    totalCapacity += cap;
    totalOnline += onlineLimit;
    totalBooked += booked;
    totalCounterBooked += counterBooked;

    if (booked > onlineLimit) {
      violations.push({
        slot_id: s.slotKey || `${s.date}_${s.slotCode || s.slotId}`,
        date: s.date,
        slotCode: s.slotCode || s.slotId,
        booked,
        online_capacity: onlineLimit,
        type: 'online_quota_exceeded'
      });
    }

    const counterCap = cap - onlineLimit;
    if (counterBooked > counterCap) {
      violations.push({
        slot_id: s.slotKey || `${s.date}_${s.slotCode || s.slotId}`,
        date: s.date,
        slotCode: s.slotCode || s.slotId,
        counter_booked: counterBooked,
        counter_capacity: counterCap,
        type: 'counter_quota_exceeded'
      });
    }
  }

  const reserved = totalCapacity - totalOnline;
  const reservedPct = totalCapacity > 0 ? (reserved / totalCapacity * 100) : 0;

  return {
    total_capacity: totalCapacity,
    total_online_capacity: totalOnline,
    total_booked: totalBooked + totalCounterBooked,
    online_booked: totalBooked,
    counter_booked: totalCounterBooked,
    reserved_for_counter: reserved,
    reserved_pct: Number(reservedPct.toFixed(1)),
    violations
  };
}

module.exports = {
  getFairnessReport
};

