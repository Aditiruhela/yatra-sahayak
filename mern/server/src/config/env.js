/**
 * env.js — Zod-based environment variable validation.
 *
 * WHY: Missing secrets fail loudly on server boot instead of failing silently
 *      at runtime during a devotee booking. Prints variable NAMES only (never values).
 */

const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

// Load environment solely from primary mern/server/.env (Render injects process.env in prod)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  // Required variables
  MONGODB_URI: z.string({ required_error: 'MONGODB_URI' }).min(1, 'MONGODB_URI'),
  JWT_ACCESS_SECRET: z.string({ required_error: 'JWT_ACCESS_SECRET' }).min(1, 'JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: z.string({ required_error: 'JWT_REFRESH_SECRET' }).min(1, 'JWT_REFRESH_SECRET'),
  CLIENT_ORIGIN: z.string().default(process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  PORT: z.string().default('8000'),
  QR_HMAC_SECRET: z.string({ required_error: 'QR_HMAC_SECRET' }).min(1, 'QR_HMAC_SECRET'),

  // Optional variables (app must boot without them)
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('openai/gpt-oss-20b'),
  GROQ_SAFETY_MODEL: z.string().default('openai/gpt-oss-safeguard-20b'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  OPENWEATHER_API_KEY: z.string().optional(),
  FESTIVAL_API_KEY: z.string().optional(),
  FESTIVAL_EXTERNAL_SYNC: z.string().default('false'),
  FIREBASE_API_KEY: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_AUTH_DOMAIN: z.string().optional(),
  FIREBASE_STORAGE_BUCKET: z.string().optional(),
  FIREBASE_MESSAGING_SENDER_ID: z.string().optional(),
  FIREBASE_APP_ID: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  STAFF_PASSWORD: z.string().optional(),
  STAFF_ENROLLMENT_CODE: z.string().optional(),
  INTERNAL_SYNC_KEY: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  BREVO_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  BREVO_SENDER_EMAIL: z.string().optional(),
  BREVO_SENDER_NAME: z.string().default('Yatra Sahayak'),
  BREVO_DAILY_CAP: z.string().default('290'),
  BREVO_MONTHLY_CAP: z.string().default('8700'),
  SMS_PROVIDER: z.string().optional(),
  PHONE_EMAIL_CLIENT_ID: z.string().optional(),
  PHONE_EMAIL_API_KEY: z.string().optional(),
  PHONE_EMAIL_DAILY_CAP: z.string().default('40'),
  PHONE_EMAIL_MONTHLY_CAP: z.string().default('1000'),
  PHONE_EMAIL_FREE_EXPIRES_AT: z.string().optional(),
  OTP_HMAC_SECRET: z.string().optional(),
  PRIVACY_RELEASE_WINDOW_MS: z.string().optional(),
  NODE_ENV: z.string().default('development'),
});

function validateEnv(rawEnv = process.env) {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const missingKeys = Array.from(
      new Set(result.error.issues.map(issue => issue.path[0]))
    );
    // Print variable NAMES only — never values or stack traces
    console.error(`Missing or invalid environment variables: ${missingKeys.join(', ')}`);
    process.exit(1);
  }
  return result.data;
}

const env = validateEnv();

module.exports = {
  env,
  validateEnv
};
