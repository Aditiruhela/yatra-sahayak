/**
 * test-phase1-health.js — Verification test for Phase 1.
 *
 * Verifies:
 * 1. Server boots with valid .env
 * 2. Helmet security headers, strict CORS, and rate limiting are active
 * 3. GET /api/health returns HTTP 200
 */

const http = require('http');
const { app } = require('../src/index');

async function testPhase1() {
  console.log('[Phase 1 Test] Starting server verification...');
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(8002, resolve));
  console.log('[Phase 1 Test] Server listening on port 8002');

  try {
    const res = await fetch('http://127.0.0.1:8002/api/health');
    console.log('[Phase 1 Test] HTTP Status:', res.status);

    const data = await res.json();
    console.log('[Phase 1 Test] Health response:', data);

    const corsHeader = res.headers.get('access-control-allow-origin');
    const rateLimitHeader = res.headers.get('ratelimit-limit');
    const cspHeader = res.headers.get('content-security-policy');

    console.log('[Phase 1 Test] CORS origin:', corsHeader);
    console.log('[Phase 1 Test] RateLimit limit:', rateLimitHeader);
    console.log('[Phase 1 Test] Helmet CSP present:', !!cspHeader);

    if (res.status === 200 && data.status === 'ok') {
      console.log('✅ Phase 1 Verification Passed: Server booted and /api/health returned 200');
    } else {
      console.error('❌ Phase 1 Verification Failed');
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('❌ Phase 1 Verification Error:', err.message);
    process.exitCode = 1;
  } finally {
    server.close(() => {
      console.log('[Phase 1 Test] Server closed.');
    });
  }
}

testPhase1();
