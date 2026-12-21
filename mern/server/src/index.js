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

const app = express();
const PORT = parseInt(env.PORT, 10) || 8000;

// Render and reverse-proxy deployments terminate TLS upstream and set X-Forwarded-* headers.
app.set('trust proxy', 1);

// 2. Security Headers (preserve QR/canvas data & allow official Phone.Email widget domain)
app.use(helmet({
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

app.use(cors((req, callback) => {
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
app.use(pinoHttp({ logger }));

// 5. Rate Limiting (100 requests per 15 minutes per IP)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  skip: shouldSkipLimiter,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bahut zyada requests. Kripya 15 minute baad prayas karein.' }
});
app.use('/api', limiter);

// 6. Cookie Parser & JSON Body Parser
app.use(cookieParser());
app.use(express.json());

// 7. API Routes
app.use('/api', apiRoutes);

// 8. Serve static frontend in production/single-port mode
const clientDistPath = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
} else {
  // Root fallback if client is not built
  app.get('/', (req, res) => {
    res.json({
      name: 'Yatra Sahayak Backend API (MERN)',
      version: '2.0.0',
      documentation: '/api/health'
    });
  });
}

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

module.exports = { app, startServer };
