const Family = require('../models/Family');
const Slot = require('../models/Slot');
const festivalsIntegration = require('../integrations/festivals');
const weatherIntegration = require('../integrations/weather');
const { getFestivalDetailsMap, getKolkataTime } = require('../services/slotsEngine');
const { predictCrowdDetails } = require('../services/crowdEngine');
const { getFairnessReport } = require('../services/fairnessService');
const { addLaplaceNoise, getTotalBookingsForDate } = require('../services/privacyService');

function slotOrder(slotId) {
  const parts = slotId.split('slot');
  return parts.length > 1 ? parseInt(parts[1], 10) : slotId;
}

async function getCrowdInsight(req, res) {
  try {
    const { todayStr } = getKolkataTime();
    const dateStr = req.query.date_str || todayStr;
    const targetYear = Number(String(dateStr).slice(0, 4)) || getKolkataTime().currentYear;

    await festivalsIntegration.ensureFestivalsForYears([targetYear]);

    const [festSnap, weatherRes, daySlots] = await Promise.all([
      getFestivalDetailsMap(),
      weatherIntegration.fetch(),
      Slot.find({ date: dateStr }).lean()
    ]);

    const bookedSeats = daySlots.reduce((s, d) => s + (d.bookedCount || 0) + (d.counterBookedCount || 0), 0);
    const totalCapacity = daySlots.reduce((s, d) => s + (d.capacity || 0), 0);
    const weatherAssessment = weatherIntegration.getWeatherAssessment(dateStr, weatherRes.data, weatherRes);

    const prediction = predictCrowdDetails(dateStr, festSnap.dates, {
      weatherAssessment,
      bookedSeats,
      totalCapacity,
      festivalNamesByDate: festSnap.namesByDate,
      festivalDetailsByDate: festSnap.detailsByDate,
      festivalDataAvailable: festSnap.dates.some(d => d.startsWith(`${targetYear}-`))
    });

    return res.json({
      date: dateStr,
      expected_crowd: prediction.expectedCrowd,
      is_estimate: true,
      estimate_label: prediction.estimateLabel,
      level: prediction.level,
      crowd_impact: prediction.crowdImpact,
      has_extended_hours: prediction.hasExtendedHours,
      weather_multiplier: prediction.weatherMultiplier,
      weather_source: prediction.weatherSource,
      data_status: prediction.dataStatus,
      festival_name: prediction.festivalName,
      reason: prediction.reason
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function getFairnessInsight(req, res) {
  try {
    const report = await getFairnessReport();
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function getPrivacyInsight(req, res) {
  try {
    const { todayStr } = getKolkataTime();
    const dateStr = req.query.date_str || todayStr;

    const realCount = await getTotalBookingsForDate(dateStr);

    return res.json({
      date: dateStr,
      real_count: realCount,
      noisy_high_privacy: addLaplaceNoise(realCount, 1),
      noisy_low_privacy: addLaplaceNoise(realCount, 5)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function getBookingsInsight(req, res) {
  try {
    const { todayStr } = getKolkataTime();
    const dateStr = req.query.date_str || todayStr;

    const families = await Family.find({ 'bookings.visitDate': dateStr });

    const bySlot = {};
    let totalConfirmedMembers = 0;

    for (const f of families) {
      for (const b of f.bookings) {
        if (b.visitDate === dateStr) {
          if (!bySlot[b.slotId]) bySlot[b.slotId] = [];
          if (b.status === 'confirmed') {
            totalConfirmedMembers += f.members.length;
          }
          bySlot[b.slotId].push({
            code: f.familyCode,
            family_name: f.familyName,
            lead_phone: f.leadPhone,
            status: b.status,
            channel: b.channel || 'online',
            checkStatus: b.checkStatus,
            member_count: f.members.length
          });
        }
      }
    }

    const sortedSlotIds = Object.keys(bySlot).sort((a, b) => slotOrder(a) - slotOrder(b));
    const slotsOut = sortedSlotIds.map(slotId => ({
      slot_id: slotId,
      families: bySlot[slotId]
    }));

    const slotDocs = await Slot.find({ date: dateStr });
    const slotTotal = slotDocs.reduce((sum, s) => sum + (s.bookedCount || 0) + (s.counterBookedCount || 0), 0);

    return res.json({
      date: dateStr,
      slots: slotsOut,
      confirmed_members_from_families: totalConfirmedMembers,
      slots_booked_count_total: slotTotal
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getCrowdInsight,
  getFairnessInsight,
  getPrivacyInsight,
  getBookingsInsight
};

