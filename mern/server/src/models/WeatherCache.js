/**
 * WeatherCache.js — Mongoose Model for OpenWeather 30-min cached forecast.
 *
 * WHY:
 * 1. OpenWeather free-tier rate limits: avoid calling external weather API on every
 *    devotee crowd check by caching Mathura weather in MongoDB.
 * 2. MongoDB TTL Index: documents automatically expire after 1800 seconds (30 mins).
 * 3. Security: Frontend never calls OpenWeather; server proxies and caches forecast.
 */

const mongoose = require('mongoose');

const WeatherCacheSchema = new mongoose.Schema({
  cacheKey: { type: String, default: 'mathura_forecast', unique: true, index: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  createdAt: { type: Date, default: Date.now, expires: 1800 } // 30-min TTL
});

module.exports = mongoose.model('WeatherCache', WeatherCacheSchema);
