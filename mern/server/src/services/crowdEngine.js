// DAY_MULTIPLIERS (JS Sunday=0 ... Saturday=6)
const DAY_MULTIPLIERS = { 0: 1.04, 1: 1.00, 2: 0.95, 3: 0.98, 4: 0.99, 5: 0.96, 6: 1.08 };

const HOURLY_BUSYNESS = {
  0: [10, 20, 34, 47, 59, 67, 72, 71, 66, 61, 68, 76, 84, 88, 86, 71],
  1: [8, 17, 27, 40, 51, 57, 61, 58, 54, 58, 66, 76, 84, 88, 87, 80],
  2: [8, 18, 28, 38, 47, 53, 55, 53, 48, 51, 60, 70, 79, 83, 84, 80],
  3: [10, 18, 28, 40, 48, 55, 57, 54, 50, 50, 60, 72, 82, 88, 87, 80],
  4: [8, 18, 27, 39, 47, 54, 58, 55, 52, 56, 65, 74, 82, 88, 87, 81],
  5: [5, 15, 25, 37, 44, 50, 53, 50, 47, 51, 65, 77, 84, 86, 84, 77],
  6: [5, 15, 28, 43, 57, 68, 74, 71, 64, 60, 64, 79, 91, 100, 96, 85]
};

const MATHURA_LAT = 27.4924;
const MATHURA_LON = 77.6737;

let weatherCache = { data: null, fetchedAt: 0 };
const WEATHER_CACHE_TTL = 15 * 60 * 1000; // 15 mins

async function fetchWeatherForecast(apiKey) {
  const key = apiKey || process.env.OPENWEATHER_API_KEY;
  if (!key) return null;

  const now = Date.now();
  if (weatherCache.data && (now - weatherCache.fetchedAt < WEATHER_CACHE_TTL)) {
    return weatherCache.data;
  }

  try {
    const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${MATHURA_LAT}&lon=${MATHURA_LON}&appid=${key}&units=metric`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      console.warn(`[crowdEngine] Weather API responded with ${res.status}`);
      return null;
    }
    const data = await res.json();
    weatherCache = { data, fetchedAt: now };
    return data;
  } catch (err) {
    console.warn('[crowdEngine] Weather API request failed, using neutral fallback (1.0):', err.message);
    return null;
  }
}

function getWeatherMultiplier(dateStr, forecastData) {
  if (!forecastData || !Array.isArray(forecastData.list)) {
    return 1.0;
  }

  const rows = forecastData.list.filter(e => {
    if (!e.dt_txt) return false;
    const [d, t] = e.dt_txt.split(' ');
    const h = parseInt(t.split(':')[0], 10);
    return d === dateStr && ((h >= 6 && h <= 11) || (h >= 15 && h <= 21));
  });

  if (!rows.length) return 1.0;

  const avgPop = rows.reduce((sum, e) => sum + (e.pop || 0), 0) / rows.length;
  const avgTemp = rows.reduce((sum, e) => sum + (e.main?.temp || 25), 0) / rows.length;

  let rainMult = 1.0;
  if (avgPop > 0.7) {
    rainMult = 0.65;
  } else if (avgPop > 0.3) {
    rainMult = 0.85;
  }

  const heatMult = avgTemp > 36 ? 0.9 : 1.0;
  return Number((rainMult * heatMult).toFixed(2));
}

function festivalMultiplier(dateStr, festivalDates = []) {
  if (festivalDates.includes(dateStr)) {
    return 5.0; // Festival day itself
  }

  if (!festivalDates.length) {
    return 1.0;
  }

  const targetDate = new Date(dateStr + 'T00:00:00');
  let minDaysAway = Infinity;

  for (const fest of festivalDates) {
    const fDate = new Date(fest + 'T00:00:00');
    const diffDays = Math.round(Math.abs(targetDate - fDate) / (1000 * 60 * 60 * 24));
    if (diffDays < minDaysAway) {
      minDaysAway = diffDays;
    }
  }

  const decay = { 1: 2.5, 2: 1.8, 3: 1.3 };
  return decay[minDaysAway] || 1.0;
}

function predictCrowdLevel(dateStr, festivalDates = [], weatherMult = 1.0, baseNormal = 50000) {
  const d = new Date(dateStr + 'T00:00:00');
  const dow = d.getDay();
  const dayMult = DAY_MULTIPLIERS[dow] || 1.0;
  const festMult = festivalMultiplier(dateStr, festivalDates);
  const expected = baseNormal * dayMult * festMult * (weatherMult || 1.0);
  return Math.round(expected);
}

function crowdToColor(expectedCrowd, normalBaseline = 50000) {
  const ratio = expectedCrowd / normalBaseline;
  if (ratio < 1.3) return 'green';
  if (ratio < 2.5) return 'yellow';
  return 'red';
}

function getHourlyBusyness(dow, hour) {
  const d = HOURLY_BUSYNESS[dow] || HOURLY_BUSYNESS[1];
  if (hour >= 6 && hour <= 21) {
    return d[hour - 6] || 50;
  }
  if (hour === 5) {
    return Math.round((d[0] || 10) * 0.5);
  }
  const nightDecay = { 22: 0.6, 23: 0.4, 0: 0.3, 1: 0.2 };
  return Math.round((d[15] || 70) * (nightDecay[hour] || 0.5));
}

function busynessToColor(val) {
  if (val < 40) return 'green';
  if (val < 70) return 'yellow';
  return 'red';
}

module.exports = {
  DAY_MULTIPLIERS,
  HOURLY_BUSYNESS,
  fetchWeatherForecast,
  getWeatherMultiplier,
  festivalMultiplier,
  predictCrowdLevel,
  crowdToColor,
  getHourlyBusyness,
  busynessToColor
};

