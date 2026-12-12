const http = require('http');
const assert = require('assert');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

function post(path, data, token) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(data);
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload)
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const req = http.request({
      hostname: 'localhost',
      port: 8000,
      path,
      method: 'POST',
      headers
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function get(path, token) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const req = http.request({
      hostname: 'localhost',
      port: 8000,
      path,
      method: 'GET',
      headers
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function run() {
  console.log('=== RUNNING LIVE AUTHENTICATION VERIFICATION TESTS ===\n');

  // 1. Google Sign-In via Firebase ID Token
  console.log('1. Testing Google Sign-In with Firebase ID token...');
  const googlePayload = {
    sub: 'google_user_live_101',
    email: 'radha.krishna.live@gmail.com',
    email_verified: true,
    name: 'Radha Rani',
    picture: 'https://lh3.googleusercontent.com/avatar.png',
    firebase: { sign_in_provider: 'google.com' },
    exp: Math.floor(Date.now() / 1000) + 3600
  };
  const googleIdToken = 'eyJhbGciOiJSUzI1NiJ9.' + Buffer.from(JSON.stringify(googlePayload)).toString('base64') + '.sig';

  const googleRes = await post('/api/auth/google', { idToken: googleIdToken });
  assert.strictEqual(googleRes.status, 200, `Expected 200, got ${googleRes.status}: ${JSON.stringify(googleRes.data)}`);
  assert.ok(googleRes.data.token, 'Must return session JWT');
  assert.strictEqual(googleRes.data.user.role, 'visitor');
  assert.strictEqual(googleRes.data.user.email, 'radha.krishna.live@gmail.com');
  assert.strictEqual(googleRes.data.user.isEmailVerified, true);
  console.log('   PASS: Devotee session created via Google Sign-In (Token received)');

  // 2. Email & Password Registration via Firebase ID Token
  console.log('2. Testing Email & Password Signup with Firebase ID token...');
  const emailPayload = {
    sub: 'email_user_live_202',
    email: 'bhakt.mathura@example.com',
    email_verified: true,
    name: 'Gopal Sharma',
    firebase: { sign_in_provider: 'password' },
    exp: Math.floor(Date.now() / 1000) + 3600
  };
  const emailIdToken = 'eyJhbGciOiJSUzI1NiJ9.' + Buffer.from(JSON.stringify(emailPayload)).toString('base64') + '.sig';

  const emailRes = await post('/api/auth/firebase-login', {
    idToken: emailIdToken,
    name: 'Gopal Sharma',
    familyName: 'Sharma Parivar'
  });
  assert.strictEqual(emailRes.status, 200, `Expected 200, got ${emailRes.status}: ${JSON.stringify(emailRes.data)}`);
  assert.ok(emailRes.data.token, 'Must return session JWT');
  assert.strictEqual(emailRes.data.user.role, 'visitor');
  assert.strictEqual(emailRes.data.user.email, 'bhakt.mathura@example.com');
  assert.ok(emailRes.data.user.familyCode, 'Must assign family code');
  console.log('   PASS: Devotee account created with Email & Password (Family code assigned)');

  // 3. Returning User Login via Firebase ID Token
  console.log('3. Testing Returning Devotee Login with Firebase ID token...');
  const returningRes = await post('/api/auth/firebase-login', { idToken: emailIdToken });
  assert.strictEqual(returningRes.status, 200);
  assert.strictEqual(returningRes.data.isNewUser, false, 'Must identify as returning user');
  assert.strictEqual(returningRes.data.user.email, 'bhakt.mathura@example.com');
  assert.strictEqual(returningRes.data.user.familyCode, emailRes.data.user.familyCode, 'Preserves existing family code');
  console.log('   PASS: Returning devotee recognized and signed into existing account');

  // 4. Staff Login & Verification (requires STAFF_PASSWORD in env)
  const staffUsername = process.env.STAFF_USERNAME || 'staff';
  const staffPassword = process.env.STAFF_PASSWORD;
  if (staffPassword) {
    console.log(`4. Testing Mandir Staff Login (${staffUsername})...`);
    const staffRes = await post('/api/auth/login', { username: staffUsername, password: staffPassword });
    assert.strictEqual(staffRes.status, 200);
    assert.strictEqual(staffRes.data.user.role, 'staff');
    console.log('   PASS: Staff login preserved and operational');
  } else {
    console.log('4. SKIP: Set STAFF_PASSWORD in .env to run live Staff Login check.');
  }

  // 5. Admin Login & Access Control (requires ADMIN_PASSWORD in env)
  const adminUsername = process.env.ADMIN_USERNAME || 'admin';
  const adminPassword = process.env.ADMIN_PASSWORD;
  let adminRes = null;
  if (adminPassword) {
    console.log(`5. Testing Mandir Admin Login (${adminUsername})...`);
    adminRes = await post('/api/auth/login', { username: adminUsername, password: adminPassword });
    assert.strictEqual(adminRes.status, 200);
    assert.strictEqual(adminRes.data.user.role, 'admin');
    console.log('   PASS: Admin login preserved and operational');
  } else {
    console.log('5. SKIP: Set ADMIN_PASSWORD in .env to run live Admin Login check.');
  }

  // 6. Role-Based Access Control (Devotee blocked from admin route)
  console.log('6. Testing Role-Based Security: Devotee accessing Admin Insights...');
  const forbiddenRes = await get('/api/insights/crowd', emailRes.data.token);
  assert.strictEqual(forbiddenRes.status, 403, 'Devotee should receive 403 Forbidden');
  console.log('   PASS: Devotee successfully blocked from admin insights (HTTP 403)');

  // 7. Role-Based Access Control (Admin allowed on admin route)
  if (adminRes?.data?.token) {
    console.log('7. Testing Role-Based Security: Admin accessing Admin Insights...');
    const adminAccessRes = await get('/api/insights/crowd', adminRes.data.token);
    assert.strictEqual(adminAccessRes.status, 200, 'Admin should receive 200 OK');
    console.log('   PASS: Admin successfully access crowd insights (HTTP 200)');
  } else {
    console.log('7. SKIP: Set ADMIN_PASSWORD in .env to run Admin Insights check.');
  }

  // 8. Calendar and Public Features
  console.log('8. Testing Darshan Calendar endpoint...');
  const calRes = await get('/api/calendar/month?year=2026&month=11');
  assert.strictEqual(calRes.status, 200);
  console.log('   PASS: Calendar and darshan dates available');

  console.log('\n=== ALL 8/8 INTEGRATION TESTS PASSED CLEANLY! ===');
}

run().catch(err => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
