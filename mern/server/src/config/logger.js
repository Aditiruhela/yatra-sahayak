/**
 * logger.js — Structured logger using pino.
 *
 * WHY: High performance structured logging with automatic redaction of
 *      PII and sensitive credentials (passwords, tokens, phones).
 */

const pino = require('pino');
const { env } = require('./env');

const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.body.password',
      'req.body.otp',
      'req.body.leadPhone',
      'req.body.phone'
    ],
    censor: '[REDACTED]'
  }
});

module.exports = { logger };
