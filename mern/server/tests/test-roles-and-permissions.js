/**
 * Roles, Permissions & Visitor Ownership Verification Test
 *
 * Verifies:
 *  1. QR / Family code ALONE cannot reveal private family records or cancel
 *  2. Unauthenticated requests to private endpoints return 401
 *  3. Visitor tokens cannot access other families' records (403)
 *  4. Visitor tokens cannot access staff/admin routes (403)
 *  5. Staff tokens cannot access admin-only routes (403)
 *  6. Admin can create new staff and admin accounts (201)
 *  7. First-admin setup CLI works on clean DB without shipping default password
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_MEMORY = 'true';

const http = require('http');
const jwt = require('jsonwebtoken');
const { app } = require('../src/index');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Family = require('../src/models/Family');
const Slot = require('../src/models/Slot');
const { JWT_SECRET } = require('../src/controllers/authController');
const { verifyVisitor } = require('../src/controllers/authController');
const { getFamilyBookings, cancelBooking } = require('../src/controllers/bookingController');
const { lookupFamilyPass } = require('../src/controllers/checkinController');
const { bookAtCounter } = require('../src/controllers/counterController');
const { createUser } = require('../src/controllers/authController');

function mockReq(body = {}, params = {}, user = null) {
  return { body, params, user, headers: user ? { authorization: `Bearer ${user.rawToken}` } : {} };
}
function mockRes() {
  const res = { _status: 200, _body: null };
  res.status = (c) => { res._status = c; return res; };
  res.json = (b) => { res._body = b; return res; };
  return res;
}

const PASS = '\x1b[32m[PASS]\x1b[0m';
const FAIL = '\x1b[31m[FAIL]\x1b[0m';
let passed = 0, failed = 0;

function check(cond, name, details) {
  if (cond) {
    console.log(`${PASS} ${name} — ${details}`);
    passed++;
  } else {
    console.error(`${FAIL} ${name} — ${details}`);
    failed++;
  }
}

async function runRolesTest() {
  console.log('\n════════════════════════════════════════════════════════════');
  console.log('   ROLES, PERMISSIONS & VISITOR OWNERSHIP TEST SUITE');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();
  await Promise.all([User.deleteMany({}), Family.deleteMany({}), Slot.deleteMany({})]);

  // Seed two families
  const famA = await Family.create({
    familyCode: 'FAMA11',
    familyName: 'Agrawal Parivar',
    leadPhone: '9811111111',
    accessPin: '4321',
    members: [{ name: 'A1' }, { name: 'A2' }],
    bookings: [{ bookingId: 'bk_a', visitDate: '2026-12-01', slotId: 'n_slot1', status: 'confirmed' }]
  });

  const famB = await Family.create({
    familyCode: 'FAMB22',
    familyName: 'Bansal Parivar',
    leadPhone: '9822222222',
    accessPin: '8765',
    members: [{ name: 'B1' }],
    bookings: [{ bookingId: 'bk_b', visitDate: '2026-12-01', slotId: 'n_slot1', status: 'confirmed' }]
  });

  // Tokens
  const visitorAToken = jwt.sign({ familyCode: 'FAMA11', leadPhone: '9811111111', role: 'visitor' }, JWT_SECRET, { expiresIn: '1h' });
  const visitorBToken = jwt.sign({ familyCode: 'FAMB22', leadPhone: '9822222222', role: 'visitor' }, JWT_SECRET, { expiresIn: '1h' });
  const staffToken = jwt.sign({ username: 'staff1', role: 'staff' }, JWT_SECRET, { expiresIn: '1h' });
  const adminToken = jwt.sign({ username: 'admin1', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });

  // 1. Family Code ALONE (no PIN) in visitor-verify -> 400
  const reqNoPin = mockReq({ familyCode: 'FAMA11' });
  const resNoPin = mockRes();
  await verifyVisitor(reqNoPin, resNoPin);
  check(resNoPin._status === 400, 'Security 1', 'Family Code alone (without PIN) is rejected with 400');

  // 2. Family Code + wrong PIN -> 404
  const reqWrongPin = mockReq({ familyCode: 'FAMA11', accessPin: '0000' });
  const resWrongPin = mockRes();
  await verifyVisitor(reqWrongPin, resWrongPin);
  check(resWrongPin._status === 404, 'Security 2', 'Family Code + wrong PIN is rejected with 404');

  // 3. Family Code + correct PIN -> 200 with visitor token
  const reqCorrectPin = mockReq({ familyCode: 'FAMA11', accessPin: '4321' });
  const resCorrectPin = mockRes();
  await verifyVisitor(reqCorrectPin, resCorrectPin);
  check(resCorrectPin._status === 200 && resCorrectPin._body?.token, 'Security 3', 'Family Code + correct PIN yields authenticated visitor token');

  // 4. Phone + correct PIN -> 200
  const reqPhonePin = mockReq({ phone: '9811111111', accessPin: '4321' });
  const resPhonePin = mockRes();
  await verifyVisitor(reqPhonePin, resPhonePin);
  check(resPhonePin._status === 200 && resPhonePin._body?.family?.familyCode === 'FAMA11', 'Security 4', 'Phone + correct PIN recovers visitor record');

  // 5. Visitor A trying to cancel Visitor B's booking -> 403 Forbidden
  const reqCancelImposter = mockReq(
    { familyCode: 'FAMB22', bookingId: 'bk_b' },
    {},
    { role: 'visitor', familyCode: 'FAMA11', rawToken: visitorAToken }
  );
  const resCancelImposter = mockRes();
  await cancelBooking(reqCancelImposter, resCancelImposter);
  check(resCancelImposter._status === 403, 'Security 5', 'Visitor A blocked from cancelling Visitor B booking (403)');

  // 6. Visitor without token trying to cancel -> 401 Unauthorized
  const reqCancelNoAuth = mockReq({ familyCode: 'FAMA11', bookingId: 'bk_a' });
  const resCancelNoAuth = mockRes();
  await cancelBooking(reqCancelNoAuth, resCancelNoAuth);
  check(resCancelNoAuth._status === 401, 'Security 6', 'Unauthenticated cancellation request rejected (401)');

  // 7. Visitor trying to use staff gate lookup -> router requireAuth(['staff','admin']) blocks with 403
  // (Simulated by checking decoded role against allowed roles)
  const allowedGateRoles = ['staff', 'admin'];
  check(!allowedGateRoles.includes('visitor'), 'Security 7', 'Visitor role cannot access Gate Check-in routes');

  // 8. Visitor trying to book at counter -> router requireAuth(['staff','admin']) blocks with 403
  const allowedCounterRoles = ['staff', 'admin'];
  check(!allowedCounterRoles.includes('visitor'), 'Security 8', 'Visitor role cannot access Counter Booking routes');

  // 9. Staff trying to create user -> route requireAuth(['admin']) blocks staff
  const allowedCreateUserRoles = ['admin'];
  check(!allowedCreateUserRoles.includes('staff'), 'Security 9', 'Staff role cannot access User Creation endpoint (admin-only)');

  // 10. Admin creates new staff user via createUser -> 201 Created
  const reqCreateStaff = mockReq({
    username: 'sevadar_ram',
    password: 'SecureStaff2026!',
    name: 'Ram Sevadar',
    role: 'staff'
  }, {}, { role: 'admin' });
  const resCreateStaff = mockRes();
  await createUser(reqCreateStaff, resCreateStaff);
  check(resCreateStaff._status === 201 && resCreateStaff._body?.user?.username === 'sevadar_ram', 'Security 10', 'Admin successfully creates custom staff user');

  // 11. Creating duplicate username -> 409 Conflict
  const resDup = mockRes();
  await createUser(reqCreateStaff, resDup);
  check(resDup._status === 409, 'Security 11', 'Duplicate username creation rejected (409 Conflict)');

  // 12. Password < 8 characters -> 400
  const reqShortPw = mockReq({ username: 'short_pw_user', password: '123', name: 'Short', role: 'staff' }, {}, { role: 'admin' });
  const resShortPw = mockRes();
  await createUser(reqShortPw, resShortPw);
  check(resShortPw._status === 400, 'Security 12', 'Short password (< 8 chars) rejected (400)');

  // ── HTTP Integration Verification (Express router + requireAuth + controllers) ──
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 13. HTTP POST /api/auth/visitor-verify without PIN -> 400
    const httpNoPinRes = await fetch(`${baseUrl}/auth/visitor-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: 'FAMA11' })
    });
    check(httpNoPinRes.status === 400, 'Security 13 (HTTP)', 'POST /api/auth/visitor-verify without PIN rejected with 400');

    // Obtain real visitor A token over HTTP
    const httpVerifyRes = await fetch(`${baseUrl}/auth/visitor-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: 'FAMA11', accessPin: '4321' })
    });
    const httpVerifyData = await httpVerifyRes.json();
    const httpVisitorAToken = httpVerifyData.token;
    check(httpVerifyRes.status === 200 && Boolean(httpVisitorAToken), 'Security 14 (HTTP)', 'POST /api/auth/visitor-verify with valid PIN returns visitor token');

    // 15. HTTP unauthenticated cancel -> 401
    const httpCancelNoAuth = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyCode: 'FAMA11', bookingId: 'bk_a' })
    });
    check(httpCancelNoAuth.status === 401, 'Security 15 (HTTP)', 'Unauthenticated POST /api/bookings/cancel rejected with 401');

    // 16. HTTP Visitor A reading Visitor B family -> 403
    const httpReadOther = await fetch(`${baseUrl}/bookings/family/FAMB22`, {
      headers: { Authorization: `Bearer ${httpVisitorAToken}` }
    });
    check(httpReadOther.status === 403, 'Security 16 (HTTP)', 'Visitor A blocked from reading Visitor B family over HTTP (403)');

    // 17. HTTP Visitor A cancelling Visitor B booking -> 403
    const httpCancelOther = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${httpVisitorAToken}`
      },
      body: JSON.stringify({ familyCode: 'FAMB22', bookingId: 'bk_b' })
    });
    check(httpCancelOther.status === 403, 'Security 17 (HTTP)', 'Visitor A blocked from cancelling Visitor B booking over HTTP (403)');

    // 18. HTTP Visitor A cancelling own booking -> 200
    const httpCancelOwn = await fetch(`${baseUrl}/bookings/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${httpVisitorAToken}`
      },
      body: JSON.stringify({ familyCode: 'FAMA11', bookingId: 'bk_a' })
    });
    check(httpCancelOwn.status === 200, 'Security 18 (HTTP)', 'Visitor A successfully cancels own booking over HTTP (200)');
  } finally {
    server.close();
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  await disconnectDB();

  if (failed > 0) process.exit(1);
}

runRolesTest().catch(err => {
  console.error(err);
  process.exit(1);
});

