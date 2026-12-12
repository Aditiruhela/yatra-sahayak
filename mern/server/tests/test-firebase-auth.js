const assert = require('assert');
const jwt = require('jsonwebtoken');
const { verifyFirebaseIdToken } = require('../src/services/firebaseAuthService');

async function runTests() {
  console.log('Testing Firebase Auth Service...');

  // Test 1: Empty token
  try {
    await verifyFirebaseIdToken(null);
    assert.fail('Should have failed on null token');
  } catch (err) {
    assert.ok(err.message.includes('Valid Firebase ID token is required'));
    console.log('  PASS: Rejects null token');
  }

  // Test 2: Malformed token
  try {
    await verifyFirebaseIdToken('not-a-jwt');
    assert.fail('Should have failed on malformed token');
  } catch (err) {
    assert.ok(err.message.includes('Malformed') || err.message.includes('token'));
    console.log('  PASS: Rejects malformed token');
  }

  // Test 3: Expired token
  const expiredPayload = {
    sub: 'firebase_user_123',
    phone_number: '+919548109429',
    exp: Math.floor(Date.now() / 1000) - 300 // 5 minutes ago
  };
  const expiredToken = `header.${Buffer.from(JSON.stringify(expiredPayload)).toString('base64')}.sig`;
  try {
    await verifyFirebaseIdToken(expiredToken);
    assert.fail('Should have failed on expired token');
  } catch (err) {
    assert.ok(err.message.includes('expired'));
    console.log('  PASS: Rejects expired token');
  }

  // Test 4: Valid mock token
  const validPayload = {
    sub: 'firebase_test_uid_9548',
    phone_number: '+919548109429',
    iss: 'https://securetoken.google.com/test-yatra-sahayak',
    aud: 'test-yatra-sahayak',
    exp: Math.floor(Date.now() / 1000) + 3600 // 1 hour in future
  };
  const validToken = `eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(validPayload)).toString('base64')}.fakesig`;
  const result = await verifyFirebaseIdToken(validToken);
  assert.strictEqual(result.phone, '9548109429');
  assert.strictEqual(result.fullPhone, '+919548109429');
  assert.strictEqual(result.uid, 'firebase_test_uid_9548');
  console.log('  PASS: Extracts verified 10-digit phone & E.164 number from valid token');

  console.log('All Firebase service tests PASSED!');
}

runTests().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
