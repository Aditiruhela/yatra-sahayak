const { env } = require('../config/env');

function shouldSkipLimiter() {
  const isBenchmark = (process.env.NODE_ENV === 'benchmark' || env.NODE_ENV === 'benchmark');
  const origin = process.env.CLIENT_ORIGIN || env.CLIENT_ORIGIN || '';
  const isLocalhost = origin.includes('localhost') || origin.includes('127.0.0.1');
  return Boolean(isBenchmark && isLocalhost);
}

module.exports = { shouldSkipLimiter };
