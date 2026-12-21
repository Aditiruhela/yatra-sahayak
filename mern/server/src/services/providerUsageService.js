const ProviderUsage = require('../models/ProviderUsage');
const { IST_OFFSET_MS } = require('./slotsEngine');

function getKolkataPeriods(now = new Date()) {
  const ms = now instanceof Date ? now.getTime() : Number(now);
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  const dailyKey = `${year}-${month}-${day}`;
  const monthlyKey = `${year}-${month}`;

  // Retain daily counters for 48 hours and monthly counters for 45 days
  const dailyExpiresAt = new Date(ms + 48 * 3600 * 1000);
  const monthlyExpiresAt = new Date(ms + 45 * 24 * 3600 * 1000);

  return { dailyKey, monthlyKey, dailyExpiresAt, monthlyExpiresAt };
}

async function getUsageSnapshot(provider) {
  const { dailyKey, monthlyKey } = getKolkataPeriods();
  const [dailyDoc, monthlyDoc] = await Promise.all([
    ProviderUsage.findOne({ key: `${provider}:${dailyKey}` }).lean(),
    ProviderUsage.findOne({ key: `${provider}:${monthlyKey}` }).lean()
  ]);

  return {
    dailyKey,
    monthlyKey,
    dailyCount: dailyDoc?.count || 0,
    monthlyCount: monthlyDoc?.count || 0,
    dailyExhausted: Boolean(dailyDoc?.quotaExhausted),
    monthlyExhausted: Boolean(monthlyDoc?.quotaExhausted),
    exhaustedReason: dailyDoc?.exhaustedReason || monthlyDoc?.exhaustedReason || null
  };
}

async function recordUsage(provider, amount = 1) {
  const { dailyKey, monthlyKey, dailyExpiresAt, monthlyExpiresAt } = getKolkataPeriods();
  const now = new Date();

  await Promise.all([
    ProviderUsage.findOneAndUpdate(
      { key: `${provider}:${dailyKey}` },
      {
        $inc: { count: amount },
        $set: { lastDispatchedAt: now, expiresAt: dailyExpiresAt },
        $setOnInsert: { provider, periodType: 'daily', periodKey: dailyKey }
      },
      { upsert: true, new: true }
    ),
    ProviderUsage.findOneAndUpdate(
      { key: `${provider}:${monthlyKey}` },
      {
        $inc: { count: amount },
        $set: { lastDispatchedAt: now, expiresAt: monthlyExpiresAt },
        $setOnInsert: { provider, periodType: 'monthly', periodKey: monthlyKey }
      },
      { upsert: true, new: true }
    )
  ]);
}

async function markQuotaExhausted(provider, reason, scope = 'daily') {
  const { dailyKey, monthlyKey, dailyExpiresAt, monthlyExpiresAt } = getKolkataPeriods();
  const periodKey = scope === 'monthly' ? monthlyKey : dailyKey;
  const expiresAt = scope === 'monthly' ? monthlyExpiresAt : dailyExpiresAt;

  await ProviderUsage.findOneAndUpdate(
    { key: `${provider}:${periodKey}` },
    {
      $set: {
        quotaExhausted: true,
        exhaustedReason: reason || 'Free-tier quota exhausted',
        expiresAt
      },
      $setOnInsert: { provider, periodType: scope, periodKey, count: 0 }
    },
    { upsert: true }
  );
}

module.exports = {
  getKolkataPeriods,
  getUsageSnapshot,
  recordUsage,
  markQuotaExhausted
};
