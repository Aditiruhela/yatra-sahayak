/**
 * genSecrets.js — Cryptographically secure secret generator.
 *
 * WHY: Generates random 64-byte hex strings for JWT and HMAC secrets.
 *      Prints to stdout for pasting into .env — never writes directly to disk.
 *
 * Usage:
 *   node scripts/genSecrets.js
 */

const crypto = require('crypto');

function generateSecrets() {
  const secrets = {
    JWT_ACCESS_SECRET: crypto.randomBytes(64).toString('hex'),
    JWT_REFRESH_SECRET: crypto.randomBytes(64).toString('hex'),
    QR_HMAC_SECRET: crypto.randomBytes(64).toString('hex')
  };

  console.log('# Generated 64-byte Secrets for .env (Paste manually into .env)');
  console.log('# Never commit these values to source control!\n');
  for (const [key, val] of Object.entries(secrets)) {
    console.log(`${key}=${val}`);
  }
}

if (require.main === module) {
  generateSecrets();
}

module.exports = { generateSecrets };
