/**
 * integrationsController.js — Admin Integrations Dashboard & Live Data Endpoints.
 *
 * Requirements:
 * 1. GET /api/admin/integrations (staff/admin):
 *    Shows status (LIVE | FALLBACK | MISSING_KEY | OTP_NOT_CONFIGURED), lastSuccessAt,
 *    and details for Weather, Festivals, Assistant, Safety, and SMS.
 * 2. GET /api/crowd/forecast (public):
 *    Mathura weather forecast (cached 30 min in Mongo) + crowd busyness estimate.
 *    Frontend never calls OpenWeather directly!
 * 3. POST /api/internal/festival-sync:
 *    Protected by a secret header so an external cron (GitHub Actions / cron-job.org)
 *    can trigger festival sync while free-tier Render server sleeps.
 */

const weatherIntegration = require('../integrations/weather');
const festivalsIntegration = require('../integrations/festivals');
const assistantIntegration = require('../integrations/assistant');
const safetyIntegration = require('../integrations/safety');
const { getSmsStatus } = require('../services/smsService');
const { getKolkataTime, getFestivalDates } = require('../services/slotsEngine');
const { predictCrowdLevel, crowdToColor } = require('../services/crowdEngine');

/**
 * GET /api/admin/integrations
 * Admin and Staff view of all external service integrations.
 */
async function getIntegrationsStatus(req, res) {
  try {
    const festivalData = await festivalsIntegration.fetch();
    const weatherData = await weatherIntegration.fetch();

    return res.json({
      timestamp: new Date().toISOString(),
      integrations: {
        weather: {
          name: 'OpenWeather Map Mathura',
          status: weatherIntegration.status(),
          lastSuccessAt: weatherIntegration.getLastSuccessAt(),
          coordinates: { lat: 27.4924, lon: 77.6737 },
          cacheTTL: '30 minutes (MongoDB TTL index)',
          cached: weatherData.source === 'cache'
        },
        festivals: {
          name: 'ShubhAI Panchang Festival Calendar',
          status: festivalsIntegration.status(),
          lastSuccessAt: festivalsIntegration.getLastSuccessAt(),
          festivalCount: festivalData.count || 0,
          provider: 'ShubhAI / Cached Mongo Baseline'
        },
        assistant: {
          name: 'AI Darshan Assistant',
          status: assistantIntegration.status(),
          lastSuccessAt: assistantIntegration.getLastSuccessAt(),
          model: assistantIntegration.MODEL_NAME || assistantIntegration.GEMINI_MODEL || 'gemini-2.5-flash',
          provider: 'Google Gemini (Google AI Studio) / Grounded Tools'
        },
        safety: {
          name: 'Groq Safety Guardrail Classifier',
          status: safetyIntegration.status(),
          lastSuccessAt: safetyIntegration.getLastSuccessAt(),
          model: safetyIntegration.GROQ_SAFETY_MODEL,
          policy: 'Fails CLOSED on error or timeout'
        },
        sms: {
          name: 'Transactional SMS Provider',
          status: getSmsStatus(),
          provider: process.env.SMS_PROVIDER || null,
          note: 'Interim login (familyCode + phone) active when OTP_NOT_CONFIGURED'
        }
      }
    });
  } catch (err) {
    console.error('[getIntegrationsStatus] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/crowd/forecast
 * Public endpoint: Mathura weather forecast + 5-day crowd estimate.
 */
async function getCrowdForecast(req, res) {
  try {
    const { todayStr } = getKolkataTime();
    const weatherResult = await weatherIntegration.fetch();
    const festivalDates = await getFestivalDates();

    const forecastList = [];
    // Compute 5-day daily forecast summaries
    for (let i = 0; i < 5; i++) {
      const dt = new Date();
      dt.setDate(dt.getDate() + i);
      const dateStr = dt.toISOString().split('T')[0];

      const mult = weatherIntegration.getWeatherMultiplier(dateStr, weatherResult.data);
      const expectedCrowd = predictCrowdLevel(dateStr, festivalDates, mult);
      const level = crowdToColor(expectedCrowd);

      forecastList.push({
        date: dateStr,
        expected_crowd: expectedCrowd,
        level,
        weatherMultiplier: mult,
        label: 'estimate'
      });
    }

    return res.json({
      location: 'Shri Krishna Janmabhoomi, Mathura',
      status: weatherIntegration.status(),
      weatherSource: weatherResult.source,
      today: todayStr,
      forecast: forecastList
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/internal/festival-sync
 * Pinger endpoint protected by secret header (X-Internal-Key or Authorization).
 */
async function internalFestivalSync(req, res) {
  try {
    const secretKey = process.env.INTERNAL_SYNC_KEY || process.env.JWT_ACCESS_SECRET;
    const providedKey = req.headers['x-internal-key'] || req.headers['x-sync-key'] || req.query.key;

    if (!providedKey || providedKey !== secretKey) {
      // Check if authenticated as admin via standard JWT
      if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Unauthorized: Valid X-Internal-Key header required.' });
      }
    }

    const result = await festivalsIntegration.syncFestivals({ force: true });
    return res.json({
      success: true,
      message: 'Festival sync triggered successfully via internal pinger.',
      result
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getIntegrationsStatus,
  getCrowdForecast,
  internalFestivalSync
};
