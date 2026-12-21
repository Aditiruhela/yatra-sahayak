/**
 * index.js — Yatra Sahayak MERN Backend Server Entry Point.
 *
 * WHY middleware order:
 * 1. env validation (Zod) runs first so missing configuration fails fast.
 * 2. helmet() adds secure HTTP response headers.
 * 3. strict cors restricts requests to CLIENT_ORIGIN with credentials allowed.
 * 4. pinoHttp logs incoming requests with redacted credentials.
 * 5. rateLimiter protects endpoints against DDoS and scraping.
 * 6. express.json() parses request payloads.
 */

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const pinoHttp = require('pino-http');

// 1. Zod Environment Validation
const { env } = require('./config/env');
const { logger } = require('./config/logger');
const { connectDB } = require('./config/db');
const { ensureUserIndexes } = require('./utils/migrateIndexes');
const { seedDefaultUsers } = require('./controllers/authController');
const { syncCurrentAndUpcomingYears } = require('./integrations/festivals');
const { shouldSkipLimiter } = require('./middleware/rateLimits');
const apiRoutes = require('./routes/api');

function createApp(options = {}) {
  const instance = express();

  // Render and reverse-proxy deployments terminate TLS upstream and set X-Forwarded-* headers.
  instance.set('trust proxy', 1);

  // 2. Security Headers (preserve QR/canvas data & allow official Phone.Email widget domain)
  instance.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://www.phone.email', 'https://auth.phone.email'],
        frameSrc: ["'self'", 'https://www.phone.email', 'https://auth.phone.email', 'https://user.phone.email'],
        connectSrc: ["'self'", 'https://www.phone.email', 'https://auth.phone.email', 'https://user.phone.email'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.phone.email'],
        styleSrc: ["'self'", 'https:', "'unsafe-inline'"]
      }
    }
  }));

  // 3. Origin-aware CORS (supports comma-separated CLIENT_ORIGIN, RENDER_EXTERNAL_URL, and same-origin requests)
  function parseAllowedOrigins() {
    const raw = [env.CLIENT_ORIGIN, process.env.RENDER_EXTERNAL_URL]
      .filter(Boolean)
      .join(',');
    return new Set(
      raw
        .split(',')
        .map(s => s.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    );
  }

  instance.use(cors((req, callback) => {
    const origin = req.header('Origin');
    if (!origin) {
      return callback(null, { origin: true, credentials: true });
    }

    const normalizedOrigin = origin.trim().replace(/\/+$/, '');
    const allowedSet = parseAllowedOrigins();
    const reqHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();

    let originHost = '';
    try {
      originHost = new URL(normalizedOrigin).host;
    } catch {
      originHost = '';
    }

    const isSameHost = Boolean(reqHost && originHost && originHost === reqHost);
    const isDevLocal = env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalizedOrigin);

    if (allowedSet.has(normalizedOrigin) || isSameHost || isDevLocal) {
      return callback(null, {
        origin: true,
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Admin-Token', 'X-Internal-Key', 'X-Booking-Token', 'X-Idempotency-Key']
      });
    }

    return callback(null, { origin: false });
  }));

  // 4. Structured Request Logging with Sensitive Field Redaction
  instance.use(pinoHttp({ logger }));

  // 5. General API Rate Limiting (300 requests / 15 min per resolved client IP to support
  //    multi-desk temple Wi-Fi NAT behind Render; auth/OTP/PIN/chat keep stricter limits)
  const rateLimitMax = Number(options.rateLimitMax) || parseInt(process.env.API_RATE_LIMIT_MAX || '', 10) || 300;
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: rateLimitMax,
    skip: (req) => shouldSkipLimiter(req) || req.path === '/health' || req.path === '/occupancy/stream',
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, _next, opts) => {
      const resetTime = req.rateLimit?.resetTime;
      const retrySec = resetTime
        ? Math.max(1, Math.ceil((new Date(resetTime).getTime() - Date.now()) / 1000))
        : Math.ceil((opts?.windowMs || 900000) / 1000);
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        error: 'Bahut zyada requests. Kripya kuch samay baad prayas karein.',
        retryAfterSeconds: retrySec
      });
    }
  });
  instance.use('/api', limiter);

  // 6. Cookie Parser & JSON Body Parser
  instance.use(cookieParser());
  instance.use(express.json());

  // 7. API Routes
  instance.use('/api', apiRoutes);

  // 8. Serve static frontend in production/single-port mode
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistPath)) {
    instance.use(express.static(clientDistPath));
    instance.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  } else {
    instance.get('/', (req, res) => {
      res.json({
        name: 'Yatra Sahayak Backend API (MERN)',
        version: '2.0.0',
        documentation: '/api/health'
      });
    });
  }

  return instance;
}

const app = createApp();
const PORT = parseInt(env.PORT, 10) || 8000;

// 9. Server Initialization
async function startServer() {
  try {
    await connectDB();
    await ensureUserIndexes();
    await seedDefaultUsers();

    // Sync current and upcoming year festival calendars in background so Render cold starts bind $PORT immediately
    syncCurrentAndUpcomingYears().catch(syncErr => {
      logger.warn({ err: syncErr.message }, '[Yatra Sahayak] Background festival sync skipped/fallback');
    });

    const server = app.listen(PORT, '0.0.0.0', () => {
      logger.info(`[Yatra Sahayak] Server listening on 0.0.0.0:${PORT} (NODE_ENV=${env.NODE_ENV})`);
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        logger.error(`[Yatra Sahayak] Port ${PORT} already in use.`);
      } else {
        logger.error({ err }, '[Yatra Sahayak] Server error');
      }
      process.exit(1);
    });

    return server;
  } catch (err) {
    logger.error({ err }, '[Yatra Sahayak] Server initialization failed');
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { app, createApp, startServer };
