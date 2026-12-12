const Slot = require('../models/Slot');
const { getFestivalDates, getSlotDefinitions, isSlotPast, getKolkataTime } = require('../services/slotsEngine');
const {
  fetchWeatherForecast,
  getWeatherMultiplier,
  predictCrowdLevel,
  crowdToColor,
  getHourlyBusyness,
  busynessToColor
} = require('../services/crowdEngine');

async function getMonthCalendar(req, res) {
  try {
    const kolkata = getKolkataTime();
    const year = parseInt(req.query.year, 10) || kolkata.kolkataDate.getFullYear();
    const month = parseInt(req.query.month, 10) || (kolkata.kolkataDate.getMonth() + 1); // 1-12

    const festivalDates = await getFestivalDates();
    const forecast = await fetchWeatherForecast();

    // Days in specified month
    const daysInMonth = new Date(year, month, 0).getDate();
    const days = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isPast = dateStr < kolkata.todayStr;
      const isFestival = festivalDates.includes(dateStr);
      const weatherMult = getWeatherMultiplier(dateStr, forecast);
      const expectedCrowd = predictCrowdLevel(dateStr, festivalDates, weatherMult);
      const level = crowdToColor(expectedCrowd);

      days.push({
        day,
        dateStr,
        isPast,
        isFestival,
        expectedCrowd,
        level, // 'green' | 'yellow' | 'red'
        weatherMult
      });
    }

    return res.json({
      year,
      month,
      today: kolkata.todayStr,
      days
    });
  } catch (err) {
    console.error('[getMonthCalendar] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

async function getDateSlots(req, res) {
  try {
    const { date } = req.query;
    if (!date) {
      return res.status(400).json({ error: 'Date query parameter is required (YYYY-MM-DD)' });
    }

    const kolkata = getKolkataTime();
    const festivalDates = await getFestivalDates();
    const isFestival = festivalDates.includes(date);
    const defs = getSlotDefinitions(date, isFestival);

    const dow = new Date(date + 'T00:00:00').getDay();
    const existingDocs = await Slot.find({ date });
    const docMap = {};
    for (const d of existingDocs) {
      docMap[d.slotId] = d;
    }

    const slots = defs.map(slotDef => {
      const doc = docMap[slotDef.slotId];
      const onlineBooked = doc ? (doc.bookedCount || 0) : 0;
      const counterBooked = doc ? (doc.counterBookedCount || 0) : 0;

      const onlineCap = slotDef.onlineCapacity;
      const counterCap = slotDef.counterCapacity;

      const closed = isSlotPast(date, slotDef, kolkata);
      const onlineRemaining = closed ? 0 : Math.max(0, onlineCap - onlineBooked);
      const counterRemaining = Math.max(0, counterCap - counterBooked);

      let status = 'green';
      if (closed) {
        status = 'closed';
      } else if (onlineRemaining <= 0) {
        status = 'full';
      } else if ((onlineRemaining / onlineCap) * 100 < 20) {
        status = 'orange';
      }

      const busynessVal = getHourlyBusyness(dow, slotDef.hour);
      const busynessColor = busynessToColor(busynessVal);

      return {
        slotId: slotDef.slotId,
        label: slotDef.label,
        hour: slotDef.hour,
        capacity: slotDef.capacity,
        onlineCapacity: onlineCap,
        counterCapacity: counterCap,
        bookedCount: onlineBooked,
        counterBookedCount: counterBooked,
        onlineRemaining,
        counterRemaining,
        status, // 'green' | 'orange' | 'full' | 'closed'
        busynessVal,
        busynessColor, // 'green' | 'yellow' | 'red'
        isClosed: closed
      };
    });

    return res.json({
      date,
      isFestival,
      slots
    });

  } catch (err) {
    console.error('[getDateSlots] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getMonthCalendar,
  getDateSlots
};

