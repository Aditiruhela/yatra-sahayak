const assert = require('assert');
const { verifyFirebaseIdToken } = require('../src/services/firebaseAuthService');

async function runTests() {
  console.log('--- Testing Firebase Token Verification Service ---');

  // Test 1: Reject empty token
  try {
    await verifyFirebaseIdToken('');
    assert.fail('Should have rejected empty token');
  } catch (err) {
    assert.ok(err.message.includes('Valid Firebase ID token is required'));
    console.log('  PASS: Rejects empty token');
  }

  // Test 2: Reject malformed token
  try {
    await verifyFirebaseIdToken('malformed.token');
    assert.fail('Should have rejected malformed token');
  } catch (err) {
    assert.ok(err.message.includes('Malformed') || err.message.includes('token'));
    console.log('  PASS: Rejects malformed token');
  }

  // Test 3: Reject expired token
  const expiredPayload = {
    sub: 'google_uid_999',
    email: 'expired@example.com',
    email_verified: true,
    name: 'Expired User',
    exp: Math.floor(Date.now() / 1000) - 120
  };
  const expiredToken = `h.${Buffer.from(JSON.stringify(expiredPayload)).toString('base64')}.s`;
  try {
    await verifyFirebaseIdToken(expiredToken);
    assert.fail('Should have rejected expired token');
  } catch (err) {
    assert.ok(err.message.includes('expired'));
    console.log('  PASS: Rejects expired token');
  }

  // Test 4: Verify valid Google Sign-In Firebase ID Token
  const googlePayload = {
    sub: 'google_oauth_uid_778899',
    email: 'devotee.google@gmail.com',
    email_verified: true,
    name: 'Radhika Sharma',
    picture: 'https://lh3.googleusercontent.com/photo.jpg',
    firebase: { sign_in_provider: 'google.com' },
    exp: Math.floor(Date.now() / 1000) + 3600
  };
  const googleToken = `eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(googlePayload)).toString('base64')}.signature`;
  const googleResult = await verifyFirebaseIdToken(googleToken);
  assert.strictEqual(googleResult.uid, 'google_oauth_uid_778899');
  assert.strictEqual(googleResult.email, 'devotee.google@gmail.com');
  assert.strictEqual(googleResult.emailVerified, true);
  assert.strictEqual(googleResult.name, 'Radhika Sharma');
  assert.strictEqual(googleResult.provider, 'google.com');
  console.log('  PASS: Successfully verifies Google ID Token payload');

  // Test 5: Verify valid Email/Password Firebase ID Token
  const emailPayload = {
    sub: 'firebase_email_uid_112233',
    email: 'devotee.email@example.com',
    email_verified: false,
    name: 'Krishna Das',
    firebase: { sign_in_provider: 'password' },
    exp: Math.floor(Date.now() / 1000) + 3600
  };
  const emailToken = `eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(emailPayload)).toString('base64')}.signature`;
  const emailResult = await verifyFirebaseIdToken(emailToken);
  assert.strictEqual(emailResult.uid, 'firebase_email_uid_112233');
  assert.strictEqual(emailResult.email, 'devotee.email@example.com');
  assert.strictEqual(emailResult.emailVerified, false);
  assert.strictEqual(emailResult.name, 'Krishna Das');
  assert.strictEqual(emailResult.provider, 'password');
  console.log('  PASS: Successfully verifies Email/Password ID Token payload');

  console.log('All Firebase service tests PASSED successfully!');
}

runTests().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
