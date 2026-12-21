/**
 * integrationsController.js — Admin Integrations Dashboard & Live Data Endpoints.
 *
 * Requirements:
 * 1. GET /api/admin/integrations (staff/admin):
 *    Shows status (LIVE | FALLBACK | MISSING_KEY), granular errorType,
 *    lastSuccessAt, availableYears, totalFestivalDates, nextScheduledRefresh,
 *    and details for Weather, Festivals, Assistant, Safety, and SMS.
 * 2. GET /api/crowd/forecast (public):
 *    Mathura weather forecast (converted to Asia/Kolkata, cached 30 min in Mongo) +
 *    5-day crowd estimate with explanation and data completeness status.
 * 3. POST /api/internal/festival-sync:
 *    Protected by secret header so an external cron can trigger multi-year festival sync.
 */

const weatherIntegration = require('../integrations/weather');
const festivalsIntegration = require('../integrations/festivals');
const assistantIntegration = require('../integrations/assistant');
const safetyIntegration = require('../integrations/safety');
const { getSmsStatus, getSmsAvailability } = require('../services/smsService');
const { getEmailOtpAvailability } = require('../services/emailService');
const { getKolkataTime, getFestivalDetailsMap } = require('../services/slotsEngine');
const { predictCrowdDetails } = require('../services/crowdEngine');

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * GET /api/admin/integrations
 * Admin and Staff view of all external service integrations.
 */
async function getIntegrationsStatus(req, res) {
  try {
    const [festivalHealth, weatherHealth, smsAvailability, emailAvailability] = await Promise.all([
      festivalsIntegration.getHealthStatus(),
      weatherIntegration.getHealthStatus(),
      getSmsAvailability(),
      getEmailOtpAvailability()
    ]);

    return res.json({
      timestamp: new Date().toISOString(),
      integrations: {
        weather: {
          name: 'OpenWeather Map Mathura',
          status: weatherHealth.status,
          errorType: weatherHealth.errorType,
          errorMessage: weatherHealth.errorMessage,
          lastSuccessAt: weatherHealth.lastSuccessAt,
          lastAttemptAt: weatherHealth.lastAttemptAt,
          nextScheduledRefresh: weatherHealth.nextScheduledRefresh,
          coordinates: weatherHealth.coordinates,
          cacheTTL: weatherHealth.cacheTTL,
          cached: weatherHealth.cached,
          forecastWindowDays: weatherHealth.forecastWindowDays
        },
        festivals: {
          name: 'Mathura Temple Panchang & Festival Calendar',
          status: festivalHealth.status,
          externalSyncEnabled: festivalHealth.externalSyncEnabled,
          externalApiStatus: festivalHealth.externalApiStatus,
          errorType: festivalHealth.errorType,
          errorMessage: festivalHealth.errorMessage,
          calculationSource: festivalHealth.calculationSource,
          lastSuccessAt: festivalHealth.lastSuccessAt,
          lastAttemptAt: festivalHealth.lastAttemptAt,
          nextScheduledRefresh: festivalHealth.nextScheduledRefresh,
          availableYears: festivalHealth.availableYears,
          totalFestivalDates: festivalHealth.totalFestivalDates,
          festivalCount: festivalHealth.totalFestivalDates,
          verifiedCount: festivalHealth.verifiedCount,
          calculatedCount: festivalHealth.calculatedCount,
          reviewRequiredCount: festivalHealth.reviewRequiredCount,
          reviewRequiredEntries: festivalHealth.reviewRequiredEntries,
          yearsSummary: festivalHealth.yearsSummary,
          provider: festivalHealth.calculationSource
        },
        assistant: {
          name: 'AI Darshan Assistant',
          status: assistantIntegration.status(),
          lastSuccessAt: assistantIntegration.getLastSuccessAt(),
          model: assistantIntegration.MODEL_NAME || assistantIntegration.GEMINI_MODEL || 'gemini-3.5-flash-lite',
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
          name: 'Mobile OTP (Phone.Email India +91)',
          status: smsAvailability.status || getSmsStatus(),
          provider: smsAvailability.provider || null,
          mode: smsAvailability.mode,
          dailyUsed: smsAvailability.dailyUsed,
          dailyCap: smsAvailability.dailyCap,
          monthlyUsed: smsAvailability.monthlyUsed,
          monthlyCap: smsAvailability.monthlyCap,
          freeExpiresAt: smsAvailability.freeExpiresAt || null,
          note: smsAvailability.available
            ? 'Phone.Email verification widget active for +91 Indian numbers'
            : (smsAvailability.reason || 'Interim login & Email OTP available when SMS disabled')
        },
        email: {
          name: 'Transactional Email OTP (Brevo)',
          status: emailAvailability.status,
          provider: emailAvailability.provider || null,
          dailyUsed: emailAvailability.dailyUsed,
          dailyCap: emailAvailability.dailyCap,
          dailyRemaining: emailAvailability.dailyRemaining ?? 0,
          monthlyUsed: emailAvailability.monthlyUsed,
          monthlyCap: emailAvailability.monthlyCap,
          note: emailAvailability.available
            ? `Brevo SMTP/REST relay active (${emailAvailability.dailyRemaining} daily sends remaining before free buffer cap)`
            : emailAvailability.reason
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
 * Public endpoint: Mathura weather forecast (IST) + 5-day crowd estimate.
 */
async function getCrowdForecast(req, res) {
  try {
    const { todayStr, currentYear } = getKolkataTime();
    await festivalsIntegration.ensureFestivalsForYears([currentYear, currentYear + 1]);

    const [weatherResult, festSnap] = await Promise.all([
      weatherIntegration.fetch(),
      getFestivalDetailsMap()
    ]);

    const festivalDates = festSnap.dates || [];
    const namesByDate = festSnap.namesByDate || {};
    const detailsByDate = festSnap.detailsByDate || {};

    const forecastList = [];
    for (let i = 0; i < 5; i++) {
      const dateStr = addDaysToDateStr(todayStr, i);
      const weatherAssessment = weatherIntegration.getWeatherAssessment(dateStr, weatherResult.data, weatherResult);
      const prediction = predictCrowdDetails(dateStr, festivalDates, {
        weatherAssessment,
        festivalNamesByDate: namesByDate,
        festivalDetailsByDate: detailsByDate,
        festivalDataAvailable: festivalDates.length > 0
      });

      forecastList.push({
        date: dateStr,
        expected_crowd: prediction.expectedCrowd,
        isEstimate: true,
        estimateLabel: prediction.estimateLabel,
        level: prediction.level,
        isFestival: prediction.isFestival,
        crowdImpact: prediction.crowdImpact,
        hasExtendedHours: prediction.hasExtendedHours,
        festivalName: prediction.festivalName,
        weatherMultiplier: prediction.weatherMultiplier,
        weatherSource: prediction.weatherSource,
        dataStatus: prediction.dataStatus,
        reason: prediction.reason,
        label: 'estimate'
      });
    }

    return res.json({
      location: 'Shri Krishna Janmabhoomi, Mathura',
      timezone: 'Asia/Kolkata',
      isEstimate: true,
      estimateNote: 'Crowd projections are model estimates, not live gate visitor counts.',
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
      if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Unauthorized: Valid X-Internal-Key header required.' });
      }
    }

    const result = await festivalsIntegration.syncCurrentAndUpcomingYears({ force: true });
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
