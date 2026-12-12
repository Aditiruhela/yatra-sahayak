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
const { syncFestivals } = require('./services/panchangService');
const { ensureSeedRoadmaps } = require('./controllers/roadmapController');
const { shouldSkipLimiter } = require('./middleware/rateLimits');
const apiRoutes = require('./routes/api');

const app = express();
const PORT = parseInt(env.PORT, 10) || 8000;

// 2. Security Headers
app.use(helmet());

// 3. Strict CORS (origin locked to CLIENT_ORIGIN)
app.use(cors({
  origin: env.CLIENT_ORIGIN,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Admin-Token', 'X-Internal-Key']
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

    // Ensure baseline festival configuration exists
    await syncFestivals();

    // Ensure baseline learning roadmaps and project rubrics exist
    await ensureSeedRoadmaps();

    const server = app.listen(PORT, () => {
      logger.info(`[Yatra Sahayak] Backend server is running on http://localhost:${PORT}`);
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
